/**
 * Durable operations client requests router (proposal 20270101150000).
 * Separate from document-vault upload requests (20261012310000).
 * Fails closed (503) when unconfigured or outside an owner-approved cutover.
 */
import { Router, type RequestHandler } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { getSupabaseAdmin } from '../supabase';
import { practiceStoreConfigured } from '../taxguard/practice/practiceStoreConfig';
import type { PracticeRpcClient } from '../taxguard/practice/practiceStore';

export interface OperationsRequestsRouterDeps { client?: () => PracticeRpcClient; authenticate?: RequestHandler }
const STATUS: Record<string, number> = {
  OPS_REQUEST_ACCESS_DENIED: 403, OPS_REQUEST_CLIENT_ONLY: 403, PRACTICE_ACCESS_DENIED: 403,
  OPS_REQUEST_NOT_FOUND: 404, OPS_REQUEST_IDEMPOTENCY_CONFLICT: 409, OPS_REQUEST_VERSION_CONFLICT: 409, OPS_REQUEST_CLOSED: 409,
};
const KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function createOperationsRequestsDurableRouter(deps: OperationsRequestsRouterDeps = {}) {
  const router = Router();
  const rpc = () => deps.client?.() ?? (getSupabaseAdmin() as unknown as PracticeRpcClient);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!deps.client && !practiceStoreConfigured()) return res.status(503).json({ code: 'OPS_REQUESTS_STORE_UNAVAILABLE' });
    next();
  });
  router.use(deps.authenticate || authenticateToken);
  router.use((req: AuthenticatedRequest, res, next) => {
    if (!req.user?.tenantId || req.user.status !== 'active' || req.user.role === 'recruiter') {
      return res.status(403).json({ code: 'OPS_REQUEST_ACCESS_DENIED' });
    }
    next();
  });
  const invoke = async (res: Parameters<RequestHandler>[1], name: string, args: Record<string, unknown>, ok = 200) => {
    let response;
    try { response = await rpc().rpc(name, args); } catch { return res.status(503).json({ code: 'OPS_REQUESTS_STORE_UNAVAILABLE' }); }
    if (response?.error) {
      const m = response.error.message;
      if (response.error.code === 'P0001' && typeof m === 'string' && /^[A-Z_]{3,64}$/.test(m)) {
        return res.status(STATUS[m] ?? 400).json({ code: m });
      }
      return res.status(503).json({ code: 'OPS_REQUESTS_STORE_UNAVAILABLE' });
    }
    return res.status(ok).json(response?.data);
  };
  const clientOf = (req: AuthenticatedRequest, candidate: unknown): string | null => {
    if (req.user?.role === 'client' || req.user?.role === 'prospective_client') {
      return typeof req.user.clientId === 'string' && req.user.clientId ? req.user.clientId : null;
    }
    return typeof candidate === 'string' && candidate.trim() ? candidate.trim() : null;
  };
  router.get('/requests', (req: AuthenticatedRequest, res) => {
    const clientId = clientOf(req, req.query.clientId);
    if (!clientId) return res.status(400).json({ code: 'OPS_REQUEST_INPUT_INVALID' });
    return invoke(res, 'taxguard_ops_request_list', { p_tenant: req.user!.tenantId, p_client: clientId, p_actor: req.user!.id });
  });
  router.post('/requests', (req: AuthenticatedRequest, res) => {
    const k = req.get('idempotency-key') || (typeof req.body?.requestKey === 'string' ? req.body.requestKey : '');
    const clientId = clientOf(req, req.body?.clientId);
    const due = req.body?.dueDate ?? null;
    if (!clientId || !KEY_RE.test(k) || typeof req.body?.requestType !== 'string' || typeof req.body?.title !== 'string' || (due !== null && (typeof due !== 'string' || !DATE_RE.test(due)))) {
      return res.status(400).json({ code: 'OPS_REQUEST_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_ops_request_create', {
      p_tenant: req.user!.tenantId, p_client: clientId, p_actor: req.user!.id, p_request_type: req.body.requestType,
      p_title: req.body.title, p_description: typeof req.body?.description === 'string' ? req.body.description : '',
      p_priority: typeof req.body?.priority === 'string' ? req.body.priority : 'MEDIUM', p_due_date: due, p_request_key: k,
    }, 201);
  });
  router.patch('/requests/:id/respond', (req: AuthenticatedRequest, res) => {
    if (!UUID_RE.test(req.params.id) || typeof req.body?.responseText !== 'string' || !Number.isInteger(req.body?.version)) {
      return res.status(400).json({ code: 'OPS_REQUEST_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_ops_request_respond', {
      p_tenant: req.user!.tenantId, p_request_id: req.params.id, p_actor: req.user!.id,
      p_response_text: req.body.responseText, p_expected_version: req.body.version,
    });
  });
  router.patch('/requests/:id/resolve', (req: AuthenticatedRequest, res) => {
    if (!UUID_RE.test(req.params.id) || typeof req.body?.status !== 'string' || !Number.isInteger(req.body?.version)) {
      return res.status(400).json({ code: 'OPS_REQUEST_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_ops_request_resolve', {
      p_tenant: req.user!.tenantId, p_request_id: req.params.id, p_actor: req.user!.id,
      p_status: req.body.status, p_expected_version: req.body.version,
    });
  });
  return router;
}
