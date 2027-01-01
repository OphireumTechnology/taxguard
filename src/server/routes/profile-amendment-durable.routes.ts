/**
 * Durable versioned profile amendments router (proposal 20270101090000).
 * Replaces process-local profile-amendment storage once reviewed, approved, and applied.
 * Original certified Stage 01 submission is never mutated. Maker-checker approval,
 * immutability, sequential versions, idempotency, and audit rows are enforced in SQL.
 * Fails closed (503) when unconfigured or outside an approved cutover.
 */
import { Router, type RequestHandler } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { getSupabaseAdmin } from '../supabase';
import { practiceStoreConfigured } from '../taxguard/practice/practiceStoreConfig';
import type { PracticeRpcClient } from '../taxguard/practice/practiceStore';

export interface ProfileAmendmentDurableDeps {
  client?: () => PracticeRpcClient;
  authenticate?: RequestHandler;
}

const ALLOWED_FIELDS = new Set([
  'legalName', 'tin', 'taxpayerType', 'entityClassification', 'dateOfBirth',
  'residentialAddress', 'mailingAddress', 'authorizedRep', 'dbaName', 'phone', 'communicationPreferences',
]);
const STATUS_MAP: Record<string, number> = {
  PROFILE_ACCESS_DENIED: 403,
  PROFILE_REVIEWER_REQUIRED: 403,
  PRACTICE_ACCESS_DENIED: 403,
  PROFILE_AMENDMENT_NOT_FOUND: 404,
  PROFILE_AMENDMENT_IDEMPOTENCY_CONFLICT: 409,
  PROFILE_AMENDMENT_ALREADY_DECIDED: 409,
  PROFILE_MAKER_CHECKER_VIOLATION: 409,
  PROFILE_AMENDMENT_IMMUTABLE: 409,
};
const KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function createProfileAmendmentDurableRouter(deps: ProfileAmendmentDurableDeps = {}) {
  const router = Router();
  const rpc = () => deps.client?.() ?? (getSupabaseAdmin() as unknown as PracticeRpcClient);

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate, private');
    if (!deps.client && !practiceStoreConfigured()) {
      return res.status(503).json({ code: 'PROFILE_AMENDMENT_STORE_UNAVAILABLE' });
    }
    next();
  });
  router.use(deps.authenticate || authenticateToken);
  router.use((req: AuthenticatedRequest, res, next) => {
    if (!req.user?.tenantId || req.user.status !== 'active' || req.user.role === 'recruiter') {
      return res.status(403).json({ code: 'PROFILE_ACCESS_DENIED' });
    }
    next();
  });

  const invoke = async (res: Parameters<RequestHandler>[1], name: string, args: Record<string, unknown>, okStatus = 200) => {
    let response;
    try {
      response = await rpc().rpc(name, args);
    } catch {
      return res.status(503).json({ code: 'PROFILE_AMENDMENT_STORE_UNAVAILABLE' });
    }
    if (response?.error) {
      const m = response.error.message;
      if (response.error.code === 'P0001' && typeof m === 'string' && /^[A-Z_]{3,64}$/.test(m)) {
        return res.status(STATUS_MAP[m] ?? 400).json({ code: m });
      }
      return res.status(503).json({ code: 'PROFILE_AMENDMENT_STORE_UNAVAILABLE' });
    }
    return res.status(okStatus).json(response?.data);
  };

  const resolveClientId = (req: AuthenticatedRequest, candidate: unknown): string | null => {
    if (req.user?.role === 'client' || req.user?.role === 'prospective_client') {
      return typeof req.user.clientId === 'string' && req.user.clientId ? req.user.clientId : null;
    }
    return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : null;
  };

  router.get('/authoritative', (req: AuthenticatedRequest, res) => {
    const clientId = resolveClientId(req, req.query.clientId);
    if (!clientId) return res.status(400).json({ code: 'PROFILE_AMENDMENT_INPUT_INVALID' });
    return invoke(res, 'taxguard_profile_amendment_effective', {
      p_tenant: req.user!.tenantId,
      p_client: clientId,
      p_actor: req.user!.id,
    });
  });

  router.get('/amendments', (req: AuthenticatedRequest, res) => {
    const clientId = resolveClientId(req, req.query.clientId);
    if (!clientId) return res.status(400).json({ code: 'PROFILE_AMENDMENT_INPUT_INVALID' });
    return invoke(res, 'taxguard_profile_amendment_list', {
      p_tenant: req.user!.tenantId,
      p_client: clientId,
      p_actor: req.user!.id,
    });
  });

  router.post('/amendments', (req: AuthenticatedRequest, res) => {
    const reqKey = req.get('idempotency-key') || (typeof req.body?.requestKey === 'string' ? req.body.requestKey : '');
    const clientId = resolveClientId(req, req.body?.clientId);
    const fieldName = typeof req.body?.fieldName === 'string' ? req.body.fieldName : '';
    const reason = typeof req.body?.reason === 'string' ? req.body.reason : '';
    const docs = req.body?.supportingDocIds ?? [];
    if (
      !clientId ||
      !KEY_RE.test(reqKey) ||
      !ALLOWED_FIELDS.has(fieldName) ||
      req.body?.proposedValue === undefined ||
      req.body?.proposedValue === null ||
      reason.trim().length < 5 ||
      reason.length > 2000 ||
      !Array.isArray(docs) ||
      docs.length > 20
    ) {
      return res.status(400).json({ code: 'PROFILE_AMENDMENT_INPUT_INVALID' });
    }
    return invoke(
      res,
      'taxguard_profile_amendment_create',
      {
        p_tenant: req.user!.tenantId,
        p_client: clientId,
        p_actor: req.user!.id,
        p_field_name: fieldName,
        p_proposed_value: { value: req.body.proposedValue },
        p_previous_value: req.body.previousValue === undefined ? null : { value: req.body.previousValue },
        p_reason: reason,
        p_supporting_doc_ids: { items: docs },
        p_request_key: reqKey,
      },
      201,
    );
  });

  router.post('/amendments/:id/review', (req: AuthenticatedRequest, res) => {
    const id = req.params.id;
    const disposition = typeof req.body?.disposition === 'string' ? req.body.disposition : '';
    const notes = req.body?.notes === undefined ? null : req.body.notes;
    if (
      !UUID_RE.test(id) ||
      !['APPROVED', 'REJECTED', 'INFO_REQUESTED'].includes(disposition) ||
      (notes !== null && (typeof notes !== 'string' || notes.length > 2000))
    ) {
      return res.status(400).json({ code: 'PROFILE_AMENDMENT_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_profile_amendment_review', {
      p_tenant: req.user!.tenantId,
      p_amendment_id: id,
      p_actor: req.user!.id,
      p_disposition: disposition,
      p_review_notes: notes,
    });
  });

  return router;
}
