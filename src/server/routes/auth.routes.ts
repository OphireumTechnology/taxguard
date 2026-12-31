/**
 * Authentication & Identity Routes
 * Supabase-backed LIVE identity, demonstration login, password management,
 * brute-force lockout, session validation, and MFA.
 */

import { MAX_PASSWORD_LENGTH } from '../security/authSecurity';
import { getEffectiveMinPasswordLength } from '../security/passwordPolicy';
import { MAX_PROVIDER_ACCESS_TOKEN_LENGTH, sessionVerificationFailures } from '../authFailureLimiter';
import { Request, Response } from 'express';
import { createForwardingRouter } from '../middleware/routeSafety';
import { randomBytes } from 'crypto';
import { db } from '../db';
import {
  hashPassword,
  verifyPassword,
  createSession,
  revokeSession,
  checkBruteForceLockout,
  recordLoginFailure,
  clearLoginFailures,
  authenticateToken,
  AuthenticatedRequest,
  MAX_FAILED_ATTEMPTS_PER_ACCOUNT,
  isSuperAdministratorRole
} from '../auth';
import { hasTotpSecret, verifyTotp } from '../totp';
import { diagnoseRefusedLogin, localAuthDiagnosticsEnabled, logLocalAuthDiagnostic } from '../localAuthDiagnostics';
import { User, OnboardingState } from '../../types';
import { AuthorityError } from '../taxguard/authority.repository';
import {
  verifySupabaseAccessToken,
  isSupabaseServerConfigured,
  VerifiedSupabaseUser
} from '../supabase';
import { SupabaseDurableSessions } from '../supabase-db';
import { provisionOrResolveClientOnboarding } from '../taxguard/clientOnboardingProvisioner';
import {
  adminRecoveryLimiter,
  processAdminRecoveryRequest,
  type AdminRecoveryHandlerDeps
} from '../adminRecoveryLimiter';
import { getSupabaseAdmin } from '../supabase';
import { requireOperationalAdministrator } from '../operationalDiagnostics';
import {
  previewAccountReconciliation,
  executeAccountReconciliation
} from '../accountReconciliation';
import {
  classifyRegistrationFailure,
  createRegistrationAttempt,
  hashSensitiveIdentifier,
  normalizeCorrelationId,
  recordRegistrationDiagnostic,
  transitionRegistrationState
} from '../registrationLifecycle';

export const authRouter = createForwardingRouter();

// Password-reset request throttle (per e-mail address and per IP, in-memory like the legacy session store).
const resetRequestLog = new Map<string, number[]>();
const resetIpRequestLog = new Map<string, number[]>();
const RESET_WINDOW_MS = 60 * 60 * 1000;
const MAX_RESET_REQUESTS_PER_WINDOW = 3;
const MAX_RESET_REQUESTS_PER_IP_WINDOW = 10;

let adminRecoveryDispatcherOverride: AdminRecoveryHandlerDeps['dispatchRecovery'] | null = null;
let accountReconciliationClientOverride: any = null;

/** Test hook: clears reset throttling state between isolated tests. */
export function clearPasswordResetThrottle(): void {
  resetRequestLog.clear();
  resetIpRequestLog.clear();
  adminRecoveryLimiter.reset();
}

/** Test hook: injects a synthetic recovery dispatcher for isolated server tests. */
export function setAdminRecoveryDispatcherForTest(
  dispatcher: AdminRecoveryHandlerDeps['dispatchRecovery'] | null
): void {
  adminRecoveryDispatcherOverride = dispatcher;
}

/** Test hook: injects a synthetic Supabase admin client for account reconciliation tests (NODE_ENV=test only). */
export function setAccountReconciliationClientForTest(client: any): void {
  accountReconciliationClientOverride = client;
}

authRouter.use((req, res, next) => {
  if (
    process.env.NODE_ENV === 'production' &&
    ![
      '/supabase-session',
      '/me',
      '/logout',
      '/admin-recovery-request',
      '/admin/reconcile-accounts/preview',
      '/admin/reconcile-accounts/execute'
    ].includes(req.path)
  ) {
    return res.status(410).json({ error: 'Use Supabase Authentication for live account operations.', code: 'SUPABASE_AUTH_REQUIRED' });
  }
  next();
});

/**
 * Supabase -> TaxGuard LIVE session bridge.
 * Supabase proves external identity. TaxGuard restores or provisions the
 * permanent application identity and tenant membership and creates the server-authoritative session.
 * Engagement/year/case/Stage 01 initialization remains a demonstration adapter;
 * durable sessions must report it unavailable until a durable provider exists.
 *
 * Security Invariant: Never trust role, tenantId, clientId, engagementId, or caseId
 * supplied by the browser.
 */
authRouter.post('/supabase-session', async (req: Request, res: Response) => {
  const requestId = randomBytes(16).toString('hex');
  const correlationId = normalizeCorrelationId(
    req.header('x-correlation-id') || req.body?.correlationId || requestId
  );
  const idempotencyKey =
    typeof req.header('idempotency-key') === 'string' ? req.header('idempotency-key') : null;
  const tenantScope = (process.env.TAXGUARD_TENANT_ID || '').trim() || 'tenantA';
  res.setHeader('X-TaxGuard-Request-Id', requestId);
  res.setHeader('X-Correlation-Id', correlationId);
  res.setHeader('Cache-Control', 'no-store');
  const { accessToken, portal } = req.body || {};

  let attempt = createRegistrationAttempt({
    correlationId,
    tenantScope,
    idempotencyKey,
    stage: 'SESSION_BRIDGE'
  });

  // The sign-in page that sent the request. It can only restrict: a staff sign-in never creates a client.
  if (portal !== undefined && portal !== 'staff' && portal !== 'client') {
    attempt = transitionRegistrationState(attempt, 'FAILED_TERMINAL', {
      stage: 'VALIDATION',
      providerErrorCode: 'PORTAL_INVALID',
      httpStatus: 400,
      publicErrorCode: 'PORTAL_INVALID',
      retryEligible: false,
      provisioningOutcome: 'NOT_APPLICABLE'
    });
    recordRegistrationDiagnostic(attempt);
    return res.status(400).json({ error: 'Unknown sign-in portal.', code: 'PORTAL_INVALID', correlationId });
  }

  const source = req.ip || 'unknown';
  const retryAfter = sessionVerificationFailures.blockedFor(source);
  if (retryAfter > 0) {
    res.setHeader('Retry-After', String(retryAfter));
    attempt = transitionRegistrationState(attempt, 'FAILED_RETRYABLE', {
      stage: 'SESSION_BRIDGE',
      providerErrorCode: 'SESSION_VERIFICATION_RATE_LIMITED',
      httpStatus: 429,
      publicErrorCode: 'SESSION_VERIFICATION_RATE_LIMITED',
      retryEligible: true,
      provisioningOutcome: 'NOT_APPLICABLE'
    });
    recordRegistrationDiagnostic(attempt);
    return res.status(429).json({
      error: 'Too many failed sign-in attempts. Try again later.',
      code: 'SESSION_VERIFICATION_RATE_LIMITED',
      correlationId
    });
  }
  if (!accessToken || typeof accessToken !== 'string' || accessToken.length > MAX_PROVIDER_ACCESS_TOKEN_LENGTH) {
    sessionVerificationFailures.recordFailure(source);
    attempt = transitionRegistrationState(attempt, 'FAILED_TERMINAL', {
      stage: 'VALIDATION',
      providerErrorCode: 'TOKEN_REQUIRED',
      httpStatus: 400,
      publicErrorCode: 'TOKEN_REQUIRED',
      retryEligible: false,
      provisioningOutcome: 'NOT_APPLICABLE'
    });
    recordRegistrationDiagnostic(attempt);
    return res.status(400).json({ error: 'Supabase access token is required.', code: 'TOKEN_REQUIRED', correlationId });
  }

  attempt = transitionRegistrationState(attempt, 'VALIDATED', { stage: 'SESSION_BRIDGE' });

  let verifiedUser: VerifiedSupabaseUser;

  try {
    verifiedUser = await verifySupabaseAccessToken(accessToken);
  } catch {
    sessionVerificationFailures.recordFailure(source);
    attempt = transitionRegistrationState(attempt, 'FAILED_TERMINAL', {
      stage: 'SUPABASE_AUTH',
      providerErrorCode: 'INVALID_TOKEN',
      httpStatus: 401,
      publicErrorCode: 'INVALID_TOKEN',
      retryEligible: false,
      provisioningOutcome: 'NOT_APPLICABLE'
    });
    recordRegistrationDiagnostic(attempt);
    console.warn('[Supabase Session]', { requestId, correlationId, phase: 'provider_verification', code: 'INVALID_TOKEN' });
    return res.status(401).json({
      error: 'Supabase authentication could not be verified.',
      code: 'INVALID_TOKEN',
      requestId,
      correlationId
    });
  }

  const uid = verifiedUser.uid;
  const tokenEmail = verifiedUser.email;

  if (!uid || !tokenEmail) {
    attempt = transitionRegistrationState(attempt, 'FAILED_TERMINAL', {
      stage: 'SUPABASE_AUTH',
      providerErrorCode: 'INVALID_IDENTITY',
      httpStatus: 401,
      publicErrorCode: 'INVALID_IDENTITY',
      retryEligible: false,
      provisioningOutcome: 'NOT_APPLICABLE'
    });
    recordRegistrationDiagnostic(attempt);
    return res.status(401).json({
      error: 'Verified Supabase identity does not contain a valid email.',
      code: 'INVALID_IDENTITY',
      correlationId
    });
  }

  attempt = transitionRegistrationState(attempt, 'IDENTITY_PROVISIONING_PENDING', {
    stage: 'IDENTITY_PROVISIONING',
    emailHash: hashSensitiveIdentifier(tokenEmail),
    uidHash: hashSensitiveIdentifier(uid),
    emailDispatchOutcome: 'SENT'
  });

  const durableClient = isSupabaseServerConfigured() ? getSupabaseAdmin() : null;

  try {
    const sessions = new SupabaseDurableSessions();
    const session = await sessions.create(verifiedUser, { allowClientProvisioning: portal !== 'staff' });

    attempt = transitionRegistrationState(attempt, 'IDENTITY_PROVISIONED', {
      stage: 'ONBOARDING_CREATION',
      transactionOutcome: 'COMMITTED',
      provisioningOutcome: 'PROVISIONED'
    });

    let onboardingBundle = null;
    if (!sessions.usesDurableAuthority && session.user.role === 'client' && session.clientId) {
      onboardingBundle = await provisionOrResolveClientOnboarding({
        tenantId: session.tenantId,
        user: session.user
      });
      if (
        onboardingBundle.workflow?.stage1?.status === 'COMPLETED' ||
        onboardingBundle.taxCase.activeStage >= 2 ||
        (session.user.onboardingStatus || '').toUpperCase() === 'COMPLETED'
      ) {
        session.user.onboardingStatus = 'COMPLETED';
        session.user.onboardingCompletedAt =
          session.user.onboardingCompletedAt ||
          onboardingBundle.workflow.stage1.completedAt ||
          new Date().toISOString();
        db.users.set(session.user.id, session.user);
        sessions.updateUser(session.user.id, {
          onboardingStatus: 'COMPLETED',
          onboardingCompletedAt: session.user.onboardingCompletedAt
        }).catch(() => {});
      }
      attempt = transitionRegistrationState(attempt, 'ONBOARDING_CREATED', {
        stage: 'ONBOARDING_CREATION',
        provisioningOutcome: onboardingBundle.resumed ? 'RESUMED' : 'PROVISIONED'
      });
    }

    attempt = transitionRegistrationState(attempt, 'COMPLETED', {
      stage: 'SESSION_CREATION',
      transactionOutcome: 'COMMITTED',
      httpStatus: 200,
      publicErrorCode: null,
      retryEligible: false
    });
    recordRegistrationDiagnostic(attempt, { client: durableClient });

    return res.status(200).json({
      ...session,
      correlationId,
      user: session.user,
      ...(onboardingBundle
        ? {
            tenantId: onboardingBundle.tenant.tenantId,
            clientId: onboardingBundle.client.clientId,
            engagementId: onboardingBundle.engagement.engagementId,
            taxYear: onboardingBundle.taxYearRecord.taxYear,
            caseId: onboardingBundle.taxCase.caseId,
            activeStage: onboardingBundle.taxCase.activeStage,
            stageStates: onboardingBundle.stageStates,
            resumed: onboardingBundle.resumed,
            workflow: onboardingBundle.workflow,
            eligibility: onboardingBundle.eligibility
          }
        : {}),
      ...(sessions.usesDurableAuthority && session.user.role === 'client'
        ? { onboardingAvailability: { status: 'unavailable', code: 'DURABLE_ONBOARDING_PROVIDER_REQUIRED' } }
        : {}),
      message: 'Live TaxGuard session established.'
    });
  } catch (error: any) {
    const classified = classifyRegistrationFailure(error, 'IDENTITY_PROVISIONING');
    attempt = transitionRegistrationState(attempt, classified.nextState, {
      stage: 'IDENTITY_PROVISIONING',
      providerErrorCode: classified.providerErrorCode,
      sqlState: classified.sqlState,
      failedDbOperation: classified.failedDbOperation,
      transactionOutcome: classified.transactionOutcome,
      retryEligible: classified.retryEligible,
      provisioningOutcome: classified.provisioningOutcome,
      httpStatus: classified.httpStatus,
      publicErrorCode: classified.publicCode
    });
    recordRegistrationDiagnostic(attempt, { client: durableClient });
    console.warn('[Supabase Session]', {
      requestId,
      correlationId,
      phase: 'session_establishment',
      code: classified.publicCode,
      sqlState: classified.sqlState,
      operation: classified.failedDbOperation,
      status: classified.httpStatus,
      retryable: classified.retryEligible
    });
    return res.status(classified.httpStatus).json({
      error: classified.publicMessage,
      code: classified.publicCode,
      requestId,
      correlationId,
      retryable: classified.retryEligible
    });
  }
});

/**
 * Authoritative Server-Side Administrator Password Recovery Request Endpoint.
 * Enforces dual-key (per-IP + per-account) rate limiting, strict redirect allowlist validation,
 * neutral anti-enumeration responses, and sanitized security/audit logging.
 * Security Invariant: Unauthenticated; NEVER assigns or modifies roles, memberships, or sessions,
 * and NEVER returns recovery links or tokens to the caller.
 */
authRouter.post('/admin-recovery-request', async (req: Request, res: Response) => {
  res.setHeader('Cache-Control', 'no-store');
  const { email, redirectTo } = req.body || {};
  const ip = req.ip || 'unknown';
  const tenantId = (process.env.TAXGUARD_TENANT_ID || '').trim() || 'tenantA';

  const outcome = await processAdminRecoveryRequest(
    { email, redirectTo, ip },
    {
      limiter: adminRecoveryLimiter,
      isProduction: process.env.NODE_ENV === 'production',
      dispatchRecovery: async (normalizedEmail, authorizedRedirectTo) => {
        if (adminRecoveryDispatcherOverride) {
          return adminRecoveryDispatcherOverride(normalizedEmail, authorizedRedirectTo);
        }
        if (!isSupabaseServerConfigured()) {
          return { error: { message: 'SUPABASE_NOT_CONFIGURED' } };
        }
        const admin = getSupabaseAdmin();
        return admin.auth.resetPasswordForEmail(normalizedEmail, {
          redirectTo: authorizedRedirectTo
        });
      },
      onSecurityEvent: (event) => {
        db.logSecurityEvent({
          eventType: event.eventType,
          ipAddress: 'withheld',
          details: event.details,
          severity: event.severity
        });
      },
      onAuditEvent: (event) => {
        db.logAudit({
          userId: 'anonymous_recovery_request',
          userName: 'Administrator Recovery Request',
          userRole: 'anonymous',
          action: event.action,
          resource: 'Admin Password Recovery',
          details: event.details,
          ipAddress: 'withheld',
          severity: event.severity
        });
        if (isSupabaseServerConfigured()) {
          void Promise.resolve(
            getSupabaseAdmin()
              .from('taxguard_audit_log')
              .insert({
                tenant_id: tenantId,
                action: event.action,
                actor_uid: 'anonymous_recovery_request',
                actor_role: 'anonymous',
                metadata: event.metadata,
                ip_address: 'withheld'
              })
          ).catch(() => undefined);
        }
      }
    }
  );

  if (outcome.retryAfterSeconds) {
    res.setHeader('Retry-After', String(outcome.retryAfterSeconds));
  }
  return res.status(outcome.status).json(outcome.body);
});

/**
 * Administrator-Controlled Existing Account Reconciliation — Read-Only Preview.
 * Enforces administrator session + tenant isolation, never mutates accounts, never exposes PII.
 */
authRouter.post(
  '/admin/reconcile-accounts/preview',
  authenticateToken,
  requireOperationalAdministrator,
  async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.user!;
    const actorTenantId = actor.tenantId || (process.env.TAXGUARD_TENANT_ID || '').trim() || 'tenantA';
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    if (body.tenantId !== undefined && String(body.tenantId).trim() !== actorTenantId) {
      return res.status(403).json({
        error: 'Cross-tenant account reconciliation is strictly prohibited.',
        code: 'TENANT_SCOPE_DENIED'
      });
    }

    const client =
      process.env.NODE_ENV === 'test' && accountReconciliationClientOverride
        ? accountReconciliationClientOverride
        : isSupabaseServerConfigured()
          ? getSupabaseAdmin()
          : null;

    if (!client) {
      return res.status(503).json({
        error: 'Durable account reconciliation store is not configured.',
        code: 'ACCOUNT_RECONCILIATION_UNAVAILABLE'
      });
    }

    try {
      const summary = await previewAccountReconciliation(client, {
        tenantId: actorTenantId,
        actorUid: actor.id,
        actorRole: actor.role,
        accountUids: body.accountUids,
        unprovisionedVerifiedAccounts: body.unprovisionedVerifiedAccounts
      });
      return res.status(200).json(summary);
    } catch (error: any) {
      const status = error instanceof AuthorityError ? error.status : 503;
      const code = error instanceof AuthorityError ? error.code : 'ACCOUNT_RECONCILIATION_UNAVAILABLE';
      return res.status(status).json({ error: 'Account reconciliation preview failed.', code });
    }
  }
);

/**
 * Administrator-Controlled Existing Account Reconciliation — Idempotent Execution.
 * Repairs non-conflicting incomplete client records while strictly refusing to merge conflicts,
 * alter existing client IDs, reassign tenants, or delete auth accounts.
 */
authRouter.post(
  '/admin/reconcile-accounts/execute',
  authenticateToken,
  requireOperationalAdministrator,
  async (req: AuthenticatedRequest, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.user!;
    const actorTenantId = actor.tenantId || (process.env.TAXGUARD_TENANT_ID || '').trim() || 'tenantA';
    const body = req.body && typeof req.body === 'object' ? req.body : {};

    if (body.tenantId !== undefined && String(body.tenantId).trim() !== actorTenantId) {
      return res.status(403).json({
        error: 'Cross-tenant account reconciliation is strictly prohibited.',
        code: 'TENANT_SCOPE_DENIED'
      });
    }

    if (body.confirmExecution !== true) {
      return res.status(400).json({
        error: 'Explicit confirmExecution=true acknowledgement is required to run account reconciliation.',
        code: 'RECONCILIATION_CONFIRMATION_REQUIRED'
      });
    }

    const client =
      process.env.NODE_ENV === 'test' && accountReconciliationClientOverride
        ? accountReconciliationClientOverride
        : isSupabaseServerConfigured()
          ? getSupabaseAdmin()
          : null;

    if (!client) {
      return res.status(503).json({
        error: 'Durable account reconciliation store is not configured.',
        code: 'ACCOUNT_RECONCILIATION_UNAVAILABLE'
      });
    }

    try {
      const summary = await executeAccountReconciliation(client, {
        tenantId: actorTenantId,
        actorUid: actor.id,
        actorRole: actor.role,
        accountUids: body.accountUids,
        unprovisionedVerifiedAccounts: body.unprovisionedVerifiedAccounts,
        reason: body.reason
      });
      return res.status(200).json(summary);
    } catch (error: any) {
      const status = error instanceof AuthorityError ? error.status : 503;
      const code = error instanceof AuthorityError ? error.code : 'ACCOUNT_RECONCILIATION_UNAVAILABLE';
      return res.status(status).json({ error: 'Account reconciliation execution failed.', code });
    }
  }
);

/**
 * Public registration must be completed with Supabase Authentication.
 */
authRouter.post('/register', (_req: Request, res: Response) => {
  return res.status(410).json({
    error: 'Public registration requires Supabase Authentication.',
    code: 'SUPABASE_REGISTRATION_REQUIRED'
  });
});

/**
 * Tells the browser whether the server-side local login is available. It is never available
 * in production (the router above returns 410 there); locally it lets the staff sign-in page
 * use the real server login (password + server-verified TOTP) when Supabase is not configured.
 */
authRouter.get('/local-login-status', (_req: Request, res: Response) => {
  return res.json({ localLoginAvailable: process.env.NODE_ENV !== 'production', mfa: 'totp' });
});

// Secure demonstration/staff login. LIVE public clients use Supabase.
authRouter.post('/login', async (req: Request, res: Response) => {
  if (process.env.NODE_ENV === 'production') return res.status(410).json({ error: 'Supabase authentication is required.', code: 'SUPABASE_AUTH_REQUIRED' });
  const { email, password, mfaCode } = req.body;
  const ip = req.ip || 'unknown';
  // Opt-in local diagnostics: a request ID (also returned as a response header) correlates a
  // browser attempt with its server line. Nothing is added when diagnostics are off.
  const diagnosticId = localAuthDiagnosticsEnabled() ? randomBytes(6).toString('hex') : '';
  if (diagnosticId) res.setHeader('X-TaxGuard-Request-Id', diagnosticId);
  const diagnose = (entry: Record<string, unknown>) => logLocalAuthDiagnostic({ at: new Date().toISOString(), requestId: diagnosticId, ...entry });
  if (typeof email !== 'string' || typeof password !== 'string' || !email || !password) {
    diagnose({ outcome: 'refused', reason: 'missing_or_non_string_fields', contentType: String(req.headers['content-type'] || 'none').slice(0, 80), bodyParsed: !!req.body });
    return res.status(400).json({ error: 'Email and password are required.' });
  }
  const lockoutKey = `${ip}_${email.toLowerCase()}`;
  // Account-wide counter: rotating source IPs must not give unlimited guesses at one account.
  const accountLockoutKey = `account_${email.toLowerCase()}`;

  const accountLockout = checkBruteForceLockout(accountLockoutKey);
  const ipLockout = checkBruteForceLockout(lockoutKey);
  const lockout = accountLockout.locked ? accountLockout : ipLockout;
  if (lockout.locked) {
    diagnose({ outcome: 'refused', reason: accountLockout.locked ? 'account_locked' : 'source_ip_locked', remainingSec: lockout.remainingSec });
    db.logSecurityEvent({
      eventType: 'LOGIN_ATTEMPT_DURING_LOCKOUT',
      ipAddress: ip,
      details: `Blocked login attempt for ${email}. Account is locked for another ${lockout.remainingSec} seconds.`,
      severity: 'warning'
    });
    return res.status(429).json({
      error: `Too many failed login attempts. Access temporarily locked for ${lockout.remainingSec} seconds. Please try again later.`,
      locked: true,
      remainingSec: lockout.remainingSec
    });
  }

  const user = Array.from(db.users.values()).find(item => item.email.toLowerCase() === email.toLowerCase());
  const storedHash = db.userPasswords.get(email.toLowerCase());

  if (!user || !storedHash || !verifyPassword(password, storedHash)) {
    if (localAuthDiagnosticsEnabled()) {
      diagnose({
        outcome: 'refused', ...diagnoseRefusedLogin(user, storedHash, password), emailHadSurroundingWhitespace: email !== email.trim(),
        // Super administrator only: is the hash held by this server still the one from its environment file?
        ...(user && storedHash && isSuperAdministratorRole(user.role)
          ? { serverHashMatchesEnvironmentFile: storedHash === (process.env.TAXGUARD_SUPER_ADMIN_PASSWORD_HASH || '').trim() }
          : {}),
      });
    }
    recordLoginFailure(lockoutKey, ip, email);
    recordLoginFailure(accountLockoutKey, ip, email, MAX_FAILED_ATTEMPTS_PER_ACCOUNT);
    db.logSecurityEvent({ eventType: 'INVALID_CREDENTIALS', ipAddress: 'withheld', details: 'Authentication refused.', severity: 'warning' });
    return res.status(401).json({
      error: 'Invalid credentials. Please verify your email and password.',
      code: 'INVALID_CREDENTIALS'
    });
  }

  if (user.status === 'disabled' || user.status === 'suspended') {
    diagnose({ outcome: 'refused', reason: 'account_' + user.status });
    db.logSecurityEvent({
      eventType: 'DISABLED_USER_LOGIN_ATTEMPT',
      ipAddress: ip,
      userId: user.id,
      details: `Blocked login attempt for ${user.email} because status is ${user.status}.`,
      severity: 'critical'
    });
    return res.status(403).json({
      error: `Access Denied: Your account has been ${user.status}. Please contact Destria Tax Services, LLC compliance at info@destriataxservices.com.`,
      code: 'ACCOUNT_DISABLED'
    });
  }

  // Super administrators always require a second factor, whatever the stored flag says.
  let verifiedMfa=false;
  if (user.mfaEnabled || isSuperAdministratorRole(user.role)) {
    if (!mfaCode) {
      diagnose({ outcome: 'password_accepted', next: 'authenticator_code_required' });
      return res.status(200).json({
        mfaRequired: true,
        message: 'MFA authorization code required.',
        userId: user.id
      });
    }
    if (hasTotpSecret(user.id)) {
      const result = verifyTotp(user.id, mfaCode);
      if (result !== 'valid') {
        recordLoginFailure(lockoutKey, ip, email);
        recordLoginFailure(accountLockoutKey, ip, email, MAX_FAILED_ATTEMPTS_PER_ACCOUNT);
        db.logSecurityEvent({
          eventType: result === 'replayed' ? 'MFA_CODE_REPLAY_REJECTED' : 'MFA_CODE_INVALID',
          ipAddress: ip,
          userId: user.id,
          details: `Login refused for ${user.email}: ${result === 'replayed' ? 'authenticator code already used' : 'invalid authenticator code'}.`,
          severity: 'warning'
        });
        return res.status(401).json({
          error: result === 'replayed' ? 'This authenticator code has already been used. Wait for the next code.' : 'Invalid authenticator code.',
          code: result === 'replayed' ? 'MFA_CODE_REPLAYED' : 'MFA_CODE_INVALID'
        });
      }
      verifiedMfa=true;
    } else {
      // Previously any non-empty mfaCode was accepted without verification (MFA bypass).
      // Accounts without an enrolled TOTP secret cannot be verified, so no session is issued.
      // MFA for live sessions belongs to the identity provider.
      db.logSecurityEvent({
        eventType: 'MFA_VERIFICATION_UNAVAILABLE',
        ipAddress: ip,
        userId: user.id,
        details: 'Login with an MFA code refused: no MFA verifier is configured for local sessions.',
        severity: 'warning'
      });
      return res.status(503).json({ error: 'Multi-factor verification is not available. Sign in through the configured identity provider.', code: 'MFA_VERIFICATION_UNAVAILABLE' });
    }
  }

  clearLoginFailures(lockoutKey);
  clearLoginFailures(accountLockoutKey);
  user.lastLoginAt = new Date().toISOString();
  db.users.set(user.id, user);
  const token = createSession(user.id, user.role,verifiedMfa);

  db.logAudit({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'USER_LOGIN_SUCCESS',
    resource: 'Session Manager',
    details: `Successful authentication from IP ${ip}. Role: ${user.role}.${hasTotpSecret(user.id) ? ' Second factor: TOTP.' : ''}`,
    ipAddress: ip,
    severity: isSuperAdministratorRole(user.role) ? 'warning' : 'info'
  });

  return res.json({ token, user });
});

authRouter.get('/me', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  if (req.user && req.user.role === 'client' && req.user.clientId) {
    const existing = db.users.get(req.user.id);
    if (existing) {
      if ((existing.onboardingStatus || '').toUpperCase() === 'COMPLETED') {
        req.user.onboardingStatus = 'COMPLETED';
      } else if (existing.onboardingStatus) {
        req.user.onboardingStatus = existing.onboardingStatus;
      }
      if (existing.onboardingCompletedAt) req.user.onboardingCompletedAt = existing.onboardingCompletedAt;
      if (existing.stageOneDossier) req.user.stageOneDossier = existing.stageOneDossier;
    }
  }
  return res.json({ user: req.user });
});

authRouter.post('/logout', authenticateToken, async (req: AuthenticatedRequest, res: Response) => {
  if (req.token?.startsWith('tg_live_')) {
    try {
      await new SupabaseDurableSessions(undefined, req.user?.tenantId).revoke(req.token);
      return res.json({ message: 'Logged out successfully.' });
    } catch {
      return res.status(503).json({ error: 'Session revocation unavailable.', code: 'SESSION_REVOCATION_UNAVAILABLE' });
    }
  }
  if (req.token) revokeSession(req.token);
  db.logAudit({
    userId: req.user?.id || 'unknown',
    userName: req.user?.name || 'Anonymous',
    userRole: req.user?.role || 'client',
    action: 'USER_LOGOUT',
    resource: 'Session Manager',
    details: 'User explicitly logged out and session revoked.',
    ipAddress: req.ip || 'unknown',
    severity: 'info'
  });
  return res.json({ message: 'Logged out successfully.' });
});

authRouter.post('/verify-email', (req: Request, res: Response) => {
  const { token } = req.body;
  if (!token) return res.status(400).json({ error: 'Verification token is required.' });

  const email = db.emailVerificationTokens.get(token);
  if (!email) return res.status(400).json({ error: 'Invalid or expired verification token.' });

  const user = Array.from(db.users.values()).find(item => item.email.toLowerCase() === email.toLowerCase());
  if (!user) return res.status(404).json({ error: 'User not found.' });

  user.isVerified = true;
  db.users.set(user.id, user);
  db.emailVerificationTokens.delete(token);
  db.logAudit({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'EMAIL_VERIFIED',
    resource: `User #${user.id}`,
    details: `Email ${email} verified successfully via cryptographic token.`,
    ipAddress: req.ip || 'unknown',
    severity: 'info'
  });
  return res.json({ message: 'Email verified successfully!', user });
});

authRouter.post('/forgot-password', (req: Request, res: Response) => {
  const { email } = req.body ?? {};
  if (typeof email !== 'string' || !email) return res.status(400).json({ error: 'Email address is required.' });
  const neutral = { message: 'If an account exists with this email, a secure reset token has been dispatched.' };

  const now = Date.now();
  const ipKey = (req.ip || 'unknown').trim() || 'unknown';
  const recentIp = (resetIpRequestLog.get(ipKey) || []).filter(at => now - at < RESET_WINDOW_MS);
  if (recentIp.length >= MAX_RESET_REQUESTS_PER_IP_WINDOW) {
    resetIpRequestLog.set(ipKey, recentIp);
    db.logSecurityEvent({ eventType: 'PASSWORD_RESET_THROTTLED', ipAddress: 'withheld', details: 'Password reset IP requests throttled.', severity: 'warning' });
    res.setHeader('Retry-After', '60');
    return res.status(429).json({ error: 'Too many password reset requests. Please try again later.', code: 'PASSWORD_RESET_RATE_LIMITED' });
  }
  resetIpRequestLog.set(ipKey, [...recentIp, now]);

  // Per-address throttle; the response stays neutral so it reveals nothing about the account.
  const throttleKey = email.toLowerCase();
  const recent = (resetRequestLog.get(throttleKey) || []).filter(at => now - at < RESET_WINDOW_MS);
  if (recent.length >= MAX_RESET_REQUESTS_PER_WINDOW) {
    resetRequestLog.set(throttleKey, recent);
    db.logSecurityEvent({ eventType: 'PASSWORD_RESET_THROTTLED', ipAddress: 'withheld', details: 'Password reset requests throttled for an address.', severity: 'warning' });
    return res.json(neutral);
  }
  resetRequestLog.set(throttleKey, [...recent, now]);

  const user = Array.from(db.users.values()).find(item => item.email.toLowerCase() === email.toLowerCase());
  if (!user) {
    return res.json(neutral);
  }

  const resetToken = randomBytes(24).toString('hex');
  db.passwordResetTokens.set(resetToken, {
    email: email.toLowerCase(),
    expiresAt: Date.now() + 60 * 60 * 1000
  });

  db.logAudit({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'PASSWORD_RESET_REQUESTED',
    resource: `User #${user.id}`,
    details: `Password reset token generated for ${email}.`,
    ipAddress: req.ip || 'unknown',
    severity: 'info'
  });

  // Previously returned to any caller in every non-production environment (including staging),
  // allowing anyone to reset any account. Now only with an explicit local-development opt-in.
  const exposeToken = process.env.NODE_ENV === 'development' && process.env.TAXGUARD_DEV_EXPOSE_RESET_TOKEN === 'true';
  return res.json({ ...neutral, ...(exposeToken ? { devResetToken: resetToken } : {}) });
});

authRouter.post('/change-password', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  const { currentPassword, newPassword } = req.body;

  if (!currentPassword || !newPassword) {
    return res.status(400).json({ error: 'Current password and new password are required.' });
  }

  const storedHash = db.userPasswords.get(user.email.toLowerCase());
  if (!storedHash || !verifyPassword(currentPassword, storedHash)) {
    return res.status(401).json({ error: 'Current password verification failed.' });
  }

  if (typeof newPassword !== 'string' || newPassword.length < getEffectiveMinPasswordLength('legacy_change_password')) {
    return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  }
  if (newPassword.length > MAX_PASSWORD_LENGTH) {
    return res.status(400).json({ error: 'Password exceeds maximum allowed length.', code: 'PASSWORD_TOO_LONG' });
  }

  db.userPasswords.set(user.email.toLowerCase(), hashPassword(newPassword));
  user.mustResetPassword = false;
  db.users.set(user.id, user);

  const currentToken = req.headers.authorization?.replace('Bearer ', '') || (req.headers['x-session-token'] as string);
  let revokedCount = 0;
  for (const [token, session] of db.sessions.entries()) {
    if (session.userId === user.id && token !== currentToken) {
      db.sessions.delete(token);
      revokedCount++;
    }
  }

  db.logAudit({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'PASSWORD_CHANGED',
    resource: `User #${user.id}`,
    details: `Password successfully updated. ${revokedCount} other active sessions revoked.`,
    ipAddress: req.ip || 'unknown',
    severity: 'info'
  });

  return res.json({
    message: 'Password successfully changed. Other active sessions have been securely terminated.',
    revokedSessions: revokedCount
  });
});

authRouter.post('/revoke-sessions', authenticateToken, (req: AuthenticatedRequest, res: Response) => {
  const user = req.user!;
  let revokedCount = 0;

  for (const [token, session] of db.sessions.entries()) {
    if (session.userId === user.id) {
      db.sessions.delete(token);
      revokedCount++;
    }
  }

  db.logAudit({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'ALL_SESSIONS_REVOKED',
    resource: `User #${user.id}`,
    details: `User explicitly revoked all active sessions (${revokedCount} terminated).`,
    ipAddress: req.ip || 'unknown',
    severity: 'warning'
  });

  return res.json({ message: 'All sessions successfully revoked.', revokedCount });
});

authRouter.post('/reset-password', (req: Request, res: Response) => {
  const { token, newPassword } = req.body;
  if (!token || !newPassword) return res.status(400).json({ error: 'Token and new password are required.' });

  const resetRecord = db.passwordResetTokens.get(token);
  if (!resetRecord || Date.now() > resetRecord.expiresAt) {
    return res.status(400).json({ error: 'Reset token is invalid or has expired.' });
  }

  const user = Array.from(db.users.values()).find(item => item.email.toLowerCase() === resetRecord.email.toLowerCase());
  if (!user) return res.status(404).json({ error: 'User not found.' });
  if (typeof newPassword !== 'string' || newPassword.length < getEffectiveMinPasswordLength('legacy_reset_password')) return res.status(400).json({ error: 'New password must be at least 8 characters long.' });
  if (newPassword.length > MAX_PASSWORD_LENGTH) return res.status(400).json({ error: 'Password exceeds maximum allowed length.', code: 'PASSWORD_TOO_LONG' });

  db.userPasswords.set(user.email.toLowerCase(), hashPassword(newPassword));
  db.passwordResetTokens.delete(token);

  for (const [sessionToken, sessionData] of db.sessions.entries()) {
    if (sessionData.userId === user.id) db.sessions.delete(sessionToken);
  }

  db.logAudit({
    userId: user.id,
    userName: user.name,
    userRole: user.role,
    action: 'PASSWORD_RESET_COMPLETED',
    resource: `User #${user.id}`,
    details: 'User password reset completed. All active sessions invalidated.',
    ipAddress: req.ip || 'unknown',
    severity: 'warning'
  });

  return res.json({ message: 'Password has been successfully updated. Please log in with your new credentials.' });
});

/**
 * Caller-asserted Google profile data is not an authentication proof. Google
 * users must authenticate through Supabase OAuth and use /supabase-session.
 */
authRouter.post('/google', (_req: Request, res: Response) => {
  return res.status(410).json({
    error: 'Google authentication requires a verified Supabase provider token.',
    code: 'SUPABASE_PROVIDER_TOKEN_REQUIRED'
  });
});
