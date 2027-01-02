/**
 * Durable Stage 15 case monitoring router (proposal 20270101140000).
 * Fails closed (503) when unconfigured or outside an owner-approved cutover.
 */
import { Router, type RequestHandler } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { getSupabaseAdmin } from '../supabase';
import { practiceStoreConfigured } from '../taxguard/practice/practiceStoreConfig';
import type { PracticeRpcClient } from '../taxguard/practice/practiceStore';

export interface CaseMonitoringRouterDeps { client?: () => PracticeRpcClient; authenticate?: RequestHandler }
const STATUS: Record<string, number> = {
  CASE_NOT_ACTIVE: 409,
  CASE_NOT_FOUND: 404, MONITORING_ITEM_NOT_FOUND: 404, PRACTICE_ACCESS_DENIED: 403,
  MONITORING_IDEMPOTENCY_CONFLICT: 409, MONITORING_VERSION_CONFLICT: 409, MONITORING_ITEM_CLOSED: 409,
};
const KEY_RE = /^[A-Za-z0-9_.:-]{8,128}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function createCaseMonitoringDurableRouter(deps: CaseMonitoringRouterDeps = {}) {
  const router = Router();
  const rpc = () => deps.client?.() ?? (getSupabaseAdmin() as unknown as PracticeRpcClient);
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!deps.client && !practiceStoreConfigured()) return res.status(503).json({ code: 'CASE_MONITORING_STORE_UNAVAILABLE' });
    next();
  });
  router.use(deps.authenticate || authenticateToken);
  router.use((req: AuthenticatedRequest, res, next) => {
    if (!req.user?.tenantId || req.user.status !== 'active' || ['client', 'prospective_client', 'recruiter'].includes(req.user.role)) {
      return res.status(403).json({ code: 'CASE_ACCESS_DENIED' });
    }
    next();
  });
  const invoke = async (res: Parameters<RequestHandler>[1], name: string, args: Record<string, unknown>, ok = 200) => {
    let response;
    try { response = await rpc().rpc(name, args); } catch { return res.status(503).json({ code: 'CASE_MONITORING_STORE_UNAVAILABLE' }); }
    if (response?.error) {
      const m = response.error.message;
      if (response.error.code === 'P0001' && typeof m === 'string' && /^[A-Z_]{3,64}$/.test(m)) {
        return res.status(STATUS[m] ?? 400).json({ code: m });
      }
      return res.status(503).json({ code: 'CASE_MONITORING_STORE_UNAVAILABLE' });
    }
    return res.status(ok).json(response?.data);
  };
  router.get('/cases/:caseId/monitoring', (req: AuthenticatedRequest, res) =>
    invoke(res, 'taxguard_case_monitoring_list', { p_tenant: req.user!.tenantId, p_case: req.params.caseId, p_actor: req.user!.id }));
  router.post('/cases/:caseId/monitoring', (req: AuthenticatedRequest, res) => {
    const k = req.get('idempotency-key') || (typeof req.body?.requestKey === 'string' ? req.body.requestKey : '');
    const due = req.body?.dueDate ?? null;
    if (!KEY_RE.test(k) || typeof req.body?.kind !== 'string' || typeof req.body?.title !== 'string' || (due !== null && (typeof due !== 'string' || !DATE_RE.test(due)))) {
      return res.status(400).json({ code: 'MONITORING_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_case_monitoring_create', {
      p_tenant: req.user!.tenantId, p_case: req.params.caseId, p_actor: req.user!.id,
      p_kind: req.body.kind, p_title: req.body.title, p_due_date: due, p_request_key: k,
    }, 201);
  });
  router.patch('/cases/:caseId/monitoring/:id', (req: AuthenticatedRequest, res) => {
    if (!UUID_RE.test(req.params.id) || typeof req.body?.status !== 'string' || !Number.isInteger(req.body?.version)) {
      return res.status(400).json({ code: 'MONITORING_INPUT_INVALID' });
    }
    return invoke(res, 'taxguard_case_monitoring_update_status', {
      p_tenant: req.user!.tenantId, p_case: req.params.caseId, p_item_id: req.params.id, p_actor: req.user!.id,
      p_status: req.body.status, p_expected_version: req.body.version,
    });
  });
  return router;
}
