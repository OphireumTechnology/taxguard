import { listStaffRecoveries } from '../staffRecoveryDirectory';
import { listOwnSessions, revokeOwnSession, revokeOtherOwnSessions, revokeMemberSessions, listOwnSecurityEvents } from '../staffSessionManagement';
import { requestMfaRecovery, approveMfaRecovery } from '../mfaRecoveryRequests';
import { listStaffMembers, listStaffInvitations } from '../staffAccessDirectory';
import { changeStaffMembershipStatus } from '../staffMembershipLifecycle';
import { Router, type RequestHandler } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { getSupabaseAdmin, verifySupabaseAccessToken, type VerifiedSupabaseUser } from '../supabase';
import type { SupabaseClient } from '@supabase/supabase-js';
import { AuthorityError } from '../taxguard/authority.repository';
import { createStaffInvitation, lookupStaffInvitation, revokeStaffInvitation } from '../staffInvitationManagement';
import { acceptStaffInvitation } from '../staffInvitationAcceptance';
import { approveStaffActivation } from '../staffActivation';
import { cancelMfaRecovery, completeMfaRecovery, recoveryHistory, recoveryStep, requirePrivilegedSession, retryMfaResetJob, submitRecoveryEnrollment } from '../mfaRecoveryCompletion';
import { configuredMfaResetProvider, type MfaFactorProvider } from '../mfaResetProvider';
import { StaffAccessRateLimit } from '../staffAccessRateLimit';
import { defaultSharedRateLimiter, sharedAllows } from '../security/sharedRateLimitDefault';
import type { SharedRateLimiter } from '../security/sharedRateLimit';
import { staffOnboardingStatus } from '../staffOnboardingStatus';
import { practiceStoreConfigured } from '../taxguard/practice/practiceStoreConfig';
import { isDevelopmentSafeDestination } from '../../supabase/protectedDestination';

export interface StaffAccessDependencies {
  client?: () => SupabaseClient;
  authenticate?: RequestHandler;
  verifyIdentity?: (token: string) => Promise<VerifiedSupabaseUser>;
  tenantId?: () => string;
  limiter?: StaffAccessRateLimit;
  /** null turns the shared limit off; omitted uses the process default. */
  sharedLimiter?: SharedRateLimiter | null;
  /** Provider factor adapter for MFA reset / re-enrolment; null means unavailable. */
  mfaProvider?: () => MfaFactorProvider | null;
}

/**
 * Development: only with an explicit switch and a non-production project. Production: the router is not mounted unless
 * the owner approves its cutover (routeCutover.ts, key staff-access), and then needs the verified practice store as well.
 */
export function staffAccessConfigured(): boolean {
  return process.env.NODE_ENV === 'production' ? practiceStoreConfigured() && Boolean(process.env.TAXGUARD_TENANT_ID?.trim()) : staffAccessDevelopmentConfigured();
}
export function staffAccessDevelopmentConfigured(): boolean {
  if (process.env.NODE_ENV === 'production' || process.env.TAXGUARD_STAFF_ACCESS_DEVELOPMENT_ENABLED !== 'true') return false;
  try {
    const url = new URL(process.env.SUPABASE_URL || '');
    return isDevelopmentSafeDestination(process.env.SUPABASE_URL) &&
      (url.protocol === 'https:' || (url.protocol === 'http:' && ['localhost','127.0.0.1','[::1]'].includes(url.hostname))) &&
      Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY?.trim()) && Boolean(process.env.TAXGUARD_TENANT_ID?.trim());
  } catch { return false; }
}
export function createStaffAccessRouter(deps: StaffAccessDependencies = {}) {
  const router = Router();
  const limiter = deps.limiter || new StaffAccessRateLimit();
  const shared = deps.sharedLimiter !== undefined ? deps.sharedLimiter : defaultSharedRateLimiter();
  router.use(async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!deps.client && !staffAccessConfigured()) return res.status(503).json({ code: 'STAFF_ACCESS_DEVELOPMENT_UNAVAILABLE' });
    if (!limiter.allow(req.ip || 'unknown')) { res.setHeader('Retry-After', '60'); return res.status(429).json({ code: 'STAFF_ACCESS_RATE_LIMITED' }); }
    try { if (!(await sharedAllows(shared, 'staff.access.ip', req.ip || 'unknown', res, 'STAFF_ACCESS_RATE_LIMITED'))) return; }
    catch { return res.status(503).json({ code: 'RATE_LIMIT_UNAVAILABLE' }); }
    next();
  });
  const client = () => deps.client?.() || getSupabaseAdmin();
  const tenant = () => deps.tenantId?.() || process.env.TAXGUARD_TENANT_ID || '';
  const run = (handler: (req: AuthenticatedRequest) => Promise<unknown>, status = 200): RequestHandler => async (req, res) => {
    try { return res.status(status).json(await handler(req)); }
    catch (error) { return res.status(error instanceof AuthorityError ? error.status : 503).json({ code: error instanceof AuthorityError ? error.code : 'STAFF_ACCESS_UNAVAILABLE' }); }
  };
  const identity = async (req: AuthenticatedRequest) => {
    const token = req.body?.providerAccessToken;
    if (typeof token !== 'string' || !token || token.length > 16_384) throw new AuthorityError('PROVIDER_TOKEN_REQUIRED', 401);
    try { return await (deps.verifyIdentity?.(token) || verifySupabaseAccessToken(token)); }
    catch { throw new AuthorityError('PROVIDER_IDENTITY_DENIED', 401); }
  };
  // Provider-authenticated endpoints do not require a TaxGuard session: membership is pending or absent.
  router.post('/invitation/lookup', run(async req => lookupStaffInvitation(client(), tenant(), req.body?.token, await identity(req))));
  router.post('/invitation/accept', run(async req => acceptStaffInvitation(client(), tenant(), req.body?.token, await identity(req))));
  // A member under MFA recovery is suspended and has no TaxGuard session: re-enrolment is proven
  // with a provider access token (fresh primary sign-in, AAL2, newly enrolled factor).
  const mfaProvider = () => deps.mfaProvider ? deps.mfaProvider() : configuredMfaResetProvider();
  router.post('/mfa-recovery/enrollment', run(async req => submitRecoveryEnrollment(client(), tenant(), mfaProvider(), await identity(req))));
  router.post('/mfa-recovery/status', run(async req => recoveryStep(client(), tenant(), await identity(req))));
  // Contract C4: the verified identity's own onboarding status (works before activation).
  router.post('/onboarding/status', run(async req => staffOnboardingStatus(client(), tenant(), await identity(req))));
  router.use(deps.authenticate || authenticateToken);
  const recoveryToken = (req: AuthenticatedRequest) => {
    if (!req.token || !/^tg_live_[a-f0-9]{64}$/.test(req.token)) throw new AuthorityError('AUTH_REQUIRED', 401);
    return req.token;
  };
  router.get('/mfa-recoveries', run(async req => listStaffRecoveries(client(), tenant(), req.user!, recoveryToken(req), req.query)));
  router.post('/mfa-recoveries', run(async req => requestMfaRecovery(client(), tenant(), req.user!, recoveryToken(req), req.body), 201));
  router.post('/mfa-recoveries/:id/approve', run(async req => {
    if (req.body && (typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length)) throw new AuthorityError('MFA_RECOVERY_INPUT_INVALID', 400);
    return approveMfaRecovery(client(), tenant(), req.user!, recoveryToken(req), req.params.id);
  }));
  const noBody = (req: AuthenticatedRequest) => {
    if (req.body && (typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length)) throw new AuthorityError('MFA_RECOVERY_INPUT_INVALID', 400);
  };
  router.get('/mfa-recoveries/:id/history', run(async req => recoveryHistory(client(), tenant(), req.user!, recoveryToken(req), req.params.id)));
  router.post('/mfa-recoveries/:id/complete', run(async req => { noBody(req); return completeMfaRecovery(client(), tenant(), req.user!, recoveryToken(req), req.params.id); }));
  router.post('/mfa-recoveries/:id/retry', run(async req => { noBody(req); return retryMfaResetJob(client(), tenant(), req.user!, recoveryToken(req), req.params.id); }));
  router.post('/mfa-recoveries/:id/cancel', run(async req => cancelMfaRecovery(client(), tenant(), req.user!, recoveryToken(req), req.params.id, req.body?.reason)));
  // Privileged administrative changes require a recent AAL2 sign-in (proposal 034).
  const recent = (req: AuthenticatedRequest) => requirePrivilegedSession(client(), tenant(), req.user!, recoveryToken(req));
  const emptyBody = (req: AuthenticatedRequest) => {
    if (req.body && (typeof req.body !== 'object' || Array.isArray(req.body) || Object.keys(req.body).length)) throw new AuthorityError('SESSION_INPUT_INVALID', 400);
  };
  router.get('/sessions', run(async req => listOwnSessions(client(), tenant(), req.user!, recoveryToken(req))));
  router.get('/sessions/events', run(async req => listOwnSecurityEvents(client(), tenant(), req.user!, recoveryToken(req), req.query.limit ?? 50)));
  router.post('/sessions/revoke-others', run(async req => { emptyBody(req); return revokeOtherOwnSessions(client(), tenant(), req.user!, recoveryToken(req)); }));
  router.post('/sessions/:id/revoke', run(async req => { emptyBody(req); return revokeOwnSession(client(), tenant(), req.user!, recoveryToken(req), req.params.id); }));
  router.post('/members/:uid/sessions/revoke', run(async req => revokeMemberSessions(client(), tenant(), req.user!, recoveryToken(req), { ...req.body, targetUid: req.params.uid })));
  router.get('/members', run(async req => listStaffMembers(client(), tenant(), req.user!, req.query)));
  router.get('/invitations', run(async req => listStaffInvitations(client(), tenant(), req.user!, req.query)));
  router.post('/invitations', run(async req => { await recent(req); return createStaffInvitation(client(), tenant(), req.user!, recoveryToken(req), req.body); }, 201));
  router.post('/invitations/:id/revoke', run(async req => { await recent(req); return revokeStaffInvitation(client(), tenant(), req.user!, recoveryToken(req), req.params.id); }));
  router.post('/members/:uid/approve', run(async req => { await recent(req); return approveStaffActivation(client(), tenant(), req.user!, recoveryToken(req), req.params.uid); }));
  router.post('/members/:uid/status', run(async req => { await recent(req); return changeStaffMembershipStatus(client(), tenant(), req.user!, recoveryToken(req), { ...req.body, targetUid: req.params.uid }); }));
  return router;
}
