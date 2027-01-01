/**
 * Durable retention policies, legal holds & archive verification router (proposal 20270101110000).
 * Replaces process-local operations-retention-archive routes once owner-approved and applied.
 * Fails closed (503) when unconfigured or outside an approved cutover.
 */
import { Router, type RequestHandler } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { getSupabaseAdmin } from '../supabase';
import { practiceStoreConfigured } from '../taxguard/practice/practiceStoreConfig';
import type { PracticeRpcClient } from '../taxguard/practice/practiceStore';

export interface RetentionArchiveRouterDeps {
  client?: () => PracticeRpcClient;
  authenticate?: RequestHandler;
}

const STATUS_MAP: Record<string, number> = {
  RETENTION_MANAGER_REQUIRED: 403,
  CASE_NOT_FOUND: 404,
  LEGAL_HOLD_CLIENT_NOT_FOUND: 404,
  LEGAL_HOLD_NOT_FOUND: 404,
  LEGAL_HOLD_IDEMPOTENCY_CONFLICT: 409,
  LEGAL_HOLD_MAKER_CHECKER_VIOLATION: 409,
  LEGAL_HOLD_ALREADY_RELEASED: 409,
  LEGAL_HOLD_IMMUTABLE: 409,
  ARCHIVE_VERIFICATION_IMMUTABLE: 409,
};
const KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const SHA_RE = /^[0-9a-f]{64}$/;

export function createRetentionArchiveDurableRouter(deps: RetentionArchiveRouterDeps = {}) {
  const router = Router();
  const rpc = () => deps.client?.() ?? (getSupabaseAdmin() as unknown as PracticeRpcClient);

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!deps.client && !practiceStoreConfigured()) {
      return res.status(503).json({ code: 'RETENTION_STORE_UNAVAILABLE' });
    }
    next();
  });
  router.use(deps.authenticate || authenticateToken);
  router.use((req: AuthenticatedRequest, res, next) => {
    if (!req.user?.tenantId || req.user.status !== 'active' || ['client', 'prospective_client', 'recruiter'].includes(req.user.role)) {
      return res.status(403).json({ code: 'RETENTION_MANAGER_REQUIRED' });
    }
    next();
  });

  const invoke = async (res: Parameters<RequestHandler>[1], name: string, args: Record<string, unknown>, okStatus = 200) => {
    let response;
    try {
      response = await rpc().rpc(name, args);
    } catch {
      return res.status(503).json({ code: 'RETENTION_STORE_UNAVAILABLE' });
    }
    if (response?.error) {
      const m = response.error.message;
      if (response.error.code === 'P0001' && typeof m === 'string' && /^[A-Z_]{3,64}$/.test(m)) {
        return res.status(STATUS_MAP[m] ?? 400).json({ code: m });
      }
      return res.status(503).json({ code: 'RETENTION_STORE_UNAVAILABLE' });
    }
    return res.status(okStatus).json(response?.data);
  };

  router.get('/policies', (req: AuthenticatedRequest, res) =>
    invoke(res, 'taxguard_retention_policy_list', { p_tenant: req.user!.tenantId, p_actor: req.user!.id }));

  router.post('/legal-hold', (req: AuthenticatedRequest, res) => {
    const k = req.get('idempotency-key') || (typeof req.body?.requestKey === 'string' ? req.body.requestKey : '');
    if (
      !KEY_RE.test(k) ||
      typeof req.body?.clientId !== 'string' ||
      typeof req.body?.scopeKind !== 'string' ||
      typeof req.body?.scopeRef !== 'string' ||
      typeof req.body?.reason !== 'string'
    ) {
      return res.status(400).json({ code: 'LEGAL_HOLD_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_legal_hold_place', {
      p_tenant: req.user!.tenantId,
      p_client: req.body.clientId,
      p_actor: req.user!.id,
      p_scope_kind: req.body.scopeKind,
      p_scope_ref: req.body.scopeRef,
      p_reason: req.body.reason,
      p_request_key: k,
    }, 201);
  });

  router.post('/legal-hold/:id/release', (req: AuthenticatedRequest, res) => {
    if (!UUID_RE.test(req.params.id) || typeof req.body?.reason !== 'string') {
      return res.status(400).json({ code: 'LEGAL_HOLD_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_legal_hold_release', {
      p_tenant: req.user!.tenantId,
      p_hold_id: req.params.id,
      p_actor: req.user!.id,
      p_release_reason: req.body.reason,
    });
  });

  router.post('/archive/verify', (req: AuthenticatedRequest, res) => {
    if (
      typeof req.body?.caseId !== 'string' ||
      !SHA_RE.test(req.body?.manifestSha256 ?? '') ||
      !Number.isInteger(req.body?.artifactCount) ||
      req.body.artifactCount < 0 ||
      !['VERIFIED', 'MISMATCH'].includes(req.body?.result)
    ) {
      return res.status(400).json({ code: 'ARCHIVE_VERIFY_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_archive_verify_record', {
      p_tenant: req.user!.tenantId,
      p_case: req.body.caseId,
      p_actor: req.user!.id,
      p_manifest_sha256: req.body.manifestSha256,
      p_artifact_count: req.body.artifactCount,
      p_result: req.body.result,
    }, 201);
  });

  return router;
}
