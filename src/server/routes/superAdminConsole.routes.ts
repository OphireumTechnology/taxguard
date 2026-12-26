/**
 * Super administrator console on durable sessions and a durable audit log (gap R8, proposal 20261224110000).
 * The development server keeps its in-memory version (superAdmin.routes.ts). In production this router stays closed until
 * the owner approves the cutover. It shows no taxpayer record and grants no permission.
 */
import { createHash } from 'node:crypto';
import { Router, type RequestHandler } from 'express';
import type { SupabaseClient } from '@supabase/supabase-js';
import { DASHBOARD_DIRECTORY, findDashboard } from '../../config/superAdminDashboards';
import { authenticateToken, isSuperAdministratorRole, type AuthenticatedRequest } from '../auth';
import { listOwnSessions } from '../staffSessionManagement';
import { getSupabaseAdmin } from '../supabase';
import { AuthorityError } from '../taxguard/authority.repository';
import { practiceStoreConfigured } from './practice.routes';

const REFUSALS: Record<string, number> = { SUPER_ADMIN_REQUIRED: 403, SESSION_AUTHORITY_DENIED: 403, STAFF_MFA_REENROLLMENT_REQUIRED: 403, STAFF_FRESH_SIGN_IN_REQUIRED: 403 };

export function createSuperAdminConsoleRouter(deps: { client?: () => SupabaseClient; authenticate?: RequestHandler } = {}) {
  const router = Router();
  const client = () => deps.client?.() ?? getSupabaseAdmin();
  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!deps.client && !practiceStoreConfigured()) return res.status(503).json({ code: 'SUPER_ADMIN_CONSOLE_UNAVAILABLE' });
    next();
  });
  router.use(deps.authenticate ?? authenticateToken);
  router.use((req: AuthenticatedRequest, res, next) => {
    if (!req.user || req.user.status !== 'active' || !isSuperAdministratorRole(req.user.role)) return res.status(403).json({ code: 'SUPER_ADMIN_REQUIRED' });
    if (!req.user.tenantId) return res.status(403).json({ code: 'TENANT_REQUIRED' });
    if (!req.token || !/^tg_live_[a-f0-9]{64}$/.test(req.token)) return res.status(403).json({ code: 'STORED_SESSION_REQUIRED' });
    next();
  });
  const run = (handler: (req: AuthenticatedRequest) => Promise<unknown>, status = 200): RequestHandler => async (req, res) => {
    try { return res.status(status).json(await handler(req)); }
    catch (error) { return error instanceof AuthorityError ? res.status(error.status).json({ code: error.code }) : res.status(503).json({ code: 'SUPER_ADMIN_CONSOLE_UNAVAILABLE' }); }
  };
  router.get('/session', run(async req => {
    const user = req.user!, current = (await listOwnSessions(client(), user.tenantId!, user, req.token!)).items.find(s => s.current)!;
    return { user: { id: user.id, email: user.email, name: user.name, role: user.role, tenantId: user.tenantId },
      session: { createdAt: current.createdAt, expiresAt: current.expiresAt, assuranceLevel: current.assuranceLevel }, secondFactor: 'identity_provider',
      policy: 'Dashboard inspection renders layouts only. It does not change your role, load other roles\' data or grant API permissions.' };
  }));
  router.get('/dashboards', run(async () => ({ dashboards: DASHBOARD_DIRECTORY })));
  // The entry is written before the console opens the dashboard; when it cannot be written, the answer is an error.
  router.post('/dashboard-views', run(async req => {
    const entry = typeof req.body?.dashboard === 'string' ? findDashboard(req.body.dashboard) : undefined;
    if (!entry) throw new AuthorityError('UNKNOWN_DASHBOARD', 400);
    const { data, error } = await client().rpc('taxguard_super_admin_record_view', { p_tenant: req.user!.tenantId, p_actor: req.user!.id,
      p_hash: createHash('sha256').update(req.token!).digest('hex'), p_dashboard: entry.id, p_mode: entry.mode });
    if (error) {
      if (error.code === 'P0001' && Object.hasOwn(REFUSALS, error.message)) throw new AuthorityError(error.message, REFUSALS[error.message]);
      throw new AuthorityError('SUPER_ADMIN_AUDIT_UNAVAILABLE', 503);
    }
    if (typeof (data as { auditId?: unknown } | null)?.auditId !== 'string') throw new AuthorityError('SUPER_ADMIN_AUDIT_UNAVAILABLE', 503);
    return { recorded: true, dashboard: entry.id, mode: entry.mode };
  }, 201));
  return router;
}
