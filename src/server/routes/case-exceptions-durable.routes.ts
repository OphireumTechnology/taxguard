/**
 * Durable case exceptions & resolution cases router (proposal 20270101100000).
 * Replaces process-local case-authority-exceptions endpoints once owner-approved and applied.
 * Fails closed (503) when unconfigured or outside an approved cutover.
 */
import { Router, type RequestHandler } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { getSupabaseAdmin } from '../supabase';
import { practiceStoreConfigured } from '../taxguard/practice/practiceStoreConfig';
import type { PracticeRpcClient } from '../taxguard/practice/practiceStore';

export interface CaseExceptionsRouterDeps {
  client?: () => PracticeRpcClient;
  authenticate?: RequestHandler;
}

const STATUS_MAP: Record<string, number> = {
  CASE_NOT_FOUND: 404,
  CASE_EXCEPTION_NOT_FOUND: 404,
  CASE_RESOLUTION_NOT_FOUND: 404,
  CASE_EXCEPTION_IDEMPOTENCY_CONFLICT: 409,
  CASE_EXCEPTION_ALREADY_RESOLVED: 409,
  CASE_EXCEPTION_IMMUTABLE: 409,
  CASE_RESOLUTION_IDEMPOTENCY_CONFLICT: 409,
  CASE_RESOLUTION_MAKER_CHECKER_VIOLATION: 409,
  CASE_RESOLUTION_ALREADY_DECIDED: 409,
  PRACTICE_ACCESS_DENIED: 403,
};
const KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createCaseExceptionsDurableRouter(deps: CaseExceptionsRouterDeps = {}) {
  const router = Router();
  const rpc = () => deps.client?.() ?? (getSupabaseAdmin() as unknown as PracticeRpcClient);

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!deps.client && !practiceStoreConfigured()) {
      return res.status(503).json({ code: 'CASE_EXCEPTIONS_STORE_UNAVAILABLE' });
    }
    next();
  });
  router.use(deps.authenticate || authenticateToken);
  router.use((req: AuthenticatedRequest, res, next) => {
    if (!req.user?.tenantId || req.user.status !== 'active' || ['client', 'prospective_client', 'recruiter'].includes(req.user.role)) {
      return res.status(403).json({ code: 'CASE_ACCESS_DENIED' });
    }
    next();
  });

  const invoke = async (res: Parameters<RequestHandler>[1], name: string, args: Record<string, unknown>, okStatus = 200) => {
    let response;
    try {
      response = await rpc().rpc(name, args);
    } catch {
      return res.status(503).json({ code: 'CASE_EXCEPTIONS_STORE_UNAVAILABLE' });
    }
    if (response?.error) {
      const m = response.error.message;
      if (response.error.code === 'P0001' && typeof m === 'string' && /^[A-Z_]{3,64}$/.test(m)) {
        return res.status(STATUS_MAP[m] ?? 400).json({ code: m });
      }
      return res.status(503).json({ code: 'CASE_EXCEPTIONS_STORE_UNAVAILABLE' });
    }
    return res.status(okStatus).json(response?.data);
  };

  router.get('/cases/:caseId/exceptions', (req: AuthenticatedRequest, res) =>
    invoke(res, 'taxguard_case_exception_list', { p_tenant: req.user!.tenantId, p_case: req.params.caseId, p_actor: req.user!.id }));

  router.post('/cases/:caseId/exceptions', (req: AuthenticatedRequest, res) => {
    const k = req.get('idempotency-key') || (typeof req.body?.requestKey === 'string' ? req.body.requestKey : '');
    if (!KEY_RE.test(k) || typeof req.body?.code !== 'string') {
      return res.status(400).json({ code: 'CASE_EXCEPTION_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_case_exception_record', {
      p_tenant: req.user!.tenantId,
      p_case: req.params.caseId,
      p_actor: req.user!.id,
      p_code: req.body.code,
      p_note: typeof req.body?.note === 'string' ? req.body.note : '',
      p_request_key: k,
    }, 201);
  });

  router.post('/cases/:caseId/exceptions/:id/resolve', (req: AuthenticatedRequest, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ code: 'CASE_EXCEPTION_INPUT_INVALID' });
    return invoke(res, 'taxguard_case_exception_resolve', {
      p_tenant: req.user!.tenantId,
      p_case: req.params.caseId,
      p_exception_id: req.params.id,
      p_actor: req.user!.id,
      p_note: typeof req.body?.note === 'string' ? req.body.note : null,
    });
  });

  router.post('/cases/:caseId/resolutions', (req: AuthenticatedRequest, res) => {
    const k = req.get('idempotency-key') || (typeof req.body?.requestKey === 'string' ? req.body.requestKey : '');
    const evidence = Array.isArray(req.body?.evidenceIds) ? req.body.evidenceIds : [];
    if (!KEY_RE.test(k) || typeof req.body?.kind !== 'string' || typeof req.body?.summary !== 'string' || evidence.length > 30) {
      return res.status(400).json({ code: 'CASE_RESOLUTION_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_case_resolution_create', {
      p_tenant: req.user!.tenantId,
      p_case: req.params.caseId,
      p_actor: req.user!.id,
      p_kind: req.body.kind,
      p_summary: req.body.summary,
      p_evidence_ids: { items: evidence },
      p_request_key: k,
    }, 201);
  });

  router.get('/cases/:caseId/resolutions/:id', (req: AuthenticatedRequest, res) => {
    if (!UUID_RE.test(req.params.id)) return res.status(400).json({ code: 'CASE_RESOLUTION_INPUT_INVALID' });
    return invoke(res, 'taxguard_case_resolution_get', {
      p_tenant: req.user!.tenantId,
      p_case: req.params.caseId,
      p_resolution_id: req.params.id,
      p_actor: req.user!.id,
    });
  });

  router.post('/cases/:caseId/resolutions/:id/resolve', (req: AuthenticatedRequest, res) => {
    if (!UUID_RE.test(req.params.id) || typeof req.body?.disposition !== 'string') {
      return res.status(400).json({ code: 'CASE_RESOLUTION_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_case_resolution_resolve', {
      p_tenant: req.user!.tenantId,
      p_case: req.params.caseId,
      p_resolution_id: req.params.id,
      p_actor: req.user!.id,
      p_disposition: req.body.disposition,
      p_note: typeof req.body?.note === 'string' ? req.body.note : null,
    });
  });

  return router;
}
