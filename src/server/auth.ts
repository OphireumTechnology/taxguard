/**
 * Authentication & Role-Based Access Control (RBAC) Module
 * Cryptographic security, PBKDF2 password hashing, session tokens,
 * brute-force lockout, and strict role authorization.
 */

import { MAX_PASSWORD_LENGTH } from './security/authSecurity';
import { userRequestWait } from './security/userRequestLimit';
import { clientServiceRequestAllowed } from './clientServiceAccess';
import { practiceManagerRequestAllowed } from './practiceManagerAccess';
import { bookkeeperRequestAllowed } from './bookkeeperAccess';
import { Request, Response, NextFunction } from 'express';
import { pbkdf2Sync, randomBytes, randomUUID, timingSafeEqual } from 'crypto';
import { db } from './db';
import { attachScopedClientGrants, scopedClientGrants } from './staffScopedGrants';
import { User, UserRole } from '../types';
import { isSupabaseServerConfigured } from './supabase';
import { SupabaseDurableSessions, hasFallbackSupabaseSession } from './supabase-db';
import { requiresStaffMfa, sessionAssuranceLevel,attachSessionAssuranceLevel } from './staffMfa';
import { isAssignmentCurrentlyEffective } from './assignment-authorization';

export interface AuthenticatedRequest extends Request {
  user?: User;
  token?: string;
  authorizedClientContext?: AuthorizedClientContext;
}

export interface AuthorizedClientContext {
  authUserId: string;
  clientId: string;
  tenantId: string;
  role: User['role'];
}

const CLIENT_ROLES = new Set<User['role']>(['client', 'prospective_client']);
const STAFF_CLIENT_ROLES = new Set<User['role']>([
  'accountant',
  'senior_reviewer',
  'reviewer',
  'admin',
  'administrator',
  'super_admin',
  'super_administrator'
]);

function logClientAuthorizationDenial(
  req: AuthenticatedRequest,
  resourceType: string
): void {
  const trustedRequestId = randomUUID();
  db.logSecurityEvent({
    eventType: 'CLIENT_RESOURCE_ACCESS_DENIED',
    ipAddress: req.ip || 'unknown',
    userId: req.user?.id,
    resourceType,
    authorizationResult: 'denied',
    requestId: trustedRequestId,
    details: `Denied ${resourceType} access; requestId=${trustedRequestId}.`,
    severity: 'warning'
  });
}

/**
 * Resolves client scope only from the verified session. Staff selection requires an
 * explicit target and an active assignment, except for tenant administrators.
 */
export function resolveAuthorizedClientContext(
  req: AuthenticatedRequest,
  res: Response,
  resourceType: string,
  selectedClientId?: string,
  selectedTenantId?: string
): AuthorizedClientContext | null {
  const user = req.user;
  if (!user) {
    res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
    return null;
  }

  const configuredTenantId = (process.env.TAXGUARD_TENANT_ID || '').trim();
  const tenantId = user.tenantId || (process.env.NODE_ENV === 'production' ? '' : configuredTenantId || 'tenantA');
  if (
    !tenantId ||
    (process.env.NODE_ENV === 'production' &&
      (!configuredTenantId || user.tenantId !== configuredTenantId)) ||
    (selectedTenantId && selectedTenantId !== tenantId)
  ) {
    logClientAuthorizationDenial(req, resourceType);
    res.status(403).json({ error: 'Authorized tenant context is unavailable.', code: 'CLIENT_CONTEXT_UNAVAILABLE' });
    return null;
  }

  if (CLIENT_ROLES.has(user.role)) {
    const clientId = user.clientId?.trim();
    if (!clientId || (selectedClientId && selectedClientId !== clientId)) {
      logClientAuthorizationDenial(req, resourceType);
      res.status(403).json({ error: 'Access to this client resource is denied.', code: 'CLIENT_ACCESS_DENIED' });
      return null;
    }
    return { authUserId: user.id, clientId, tenantId, role: user.role };
  }

  if (!STAFF_CLIENT_ROLES.has(user.role) || !selectedClientId?.trim()) {
    logClientAuthorizationDenial(req, resourceType);
    res.status(403).json({ error: 'Explicit authorized client selection is required.', code: 'CLIENT_ACCESS_DENIED' });
    return null;
  }

  const clientId = selectedClientId.trim();
  const isAdministrator = ['admin', 'administrator', 'super_admin', 'super_administrator'].includes(user.role);

  // Tenant ownership of the selected client. Production deployments are pinned to one
  // tenant (checked above) and staff are limited to tenant-scoped authorizedClientIds.
  // Locally, several tenants share the in-memory store, so the client's own tenant must match.
  if (process.env.NODE_ENV !== 'production') {
    const clientRecord = db.users.get(clientId) ||
      Array.from(db.users.values()).find(candidate => CLIENT_ROLES.has(candidate.role) && candidate.clientId === clientId);
    // Deny on positive evidence of another tenant. (Clients held only in the durable
    // repository are not in db.users; their routes enforce tenant scope in the repository.)
    if (clientRecord && clientRecord.tenantId && clientRecord.tenantId !== tenantId) {
      logClientAuthorizationDenial(req, resourceType);
      res.status(403).json({ error: 'Access to this client resource is denied.', code: 'CLIENT_ACCESS_DENIED' });
      return null;
    }
  }
  const isAssigned = process.env.NODE_ENV === 'production'
    ? user.authorizedClientIds?.includes(clientId) === true
    : db.getClientBindings(clientId).some(binding =>
        binding.accountantId === user.id && isAssignmentCurrentlyEffective(binding)
      );

  if (!isAdministrator && !isAssigned) {
    logClientAuthorizationDenial(req, resourceType);
    res.status(403).json({ error: 'Access to this client resource is denied.', code: 'CLIENT_ACCESS_DENIED' });
    return null;
  }

  return { authUserId: user.id, clientId, tenantId, role: user.role };
}

export function requireClientRole(req: AuthenticatedRequest, res: Response, next: NextFunction): void {
  if (!req.user) {
    res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
    return;
  }
  if (!CLIENT_ROLES.has(req.user.role)) {
    logClientAuthorizationDenial(req, 'client_portal');
    res.status(403).json({ error: 'Client role required.', code: 'CLIENT_ROLE_REQUIRED' });
    return;
  }
  next();
}

const SALT_LENGTH = 16;
const KEY_LENGTH = 64;
const ITERATIONS = 10000;
const DIGEST = 'sha512';
const SESSION_DURATION_MS = 2 * 60 * 60 * 1000; // 2 hours (idle, sliding)
/** Super administrators: shorter idle timeout and an absolute lifetime that activity cannot extend. */
export const PRIVILEGED_SESSION_IDLE_MS = 30 * 60 * 1000;
export const PRIVILEGED_SESSION_ABSOLUTE_MS = 8 * 60 * 60 * 1000;
const SESSION_ABSOLUTE_MS = 12 * 60 * 60 * 1000;
export function isSuperAdministratorRole(role: string | undefined): boolean {
  return role === 'super_admin' || role === 'super_administrator';
}
function sessionIdleMs(role: string): number {
  return isSuperAdministratorRole(role) ? PRIVILEGED_SESSION_IDLE_MS : SESSION_DURATION_MS;
}
function sessionAbsoluteMs(role: string): number {
  return isSuperAdministratorRole(role) ? PRIVILEGED_SESSION_ABSOLUTE_MS : SESSION_ABSOLUTE_MS;
}
const MAX_FAILED_ATTEMPTS = 5;
const LOCKOUT_DURATION_MS = 15 * 60 * 1000; // 15 minutes
/**
 * Account-wide threshold (any source IP). Higher than the per-IP threshold so an attacker
 * rotating addresses is still stopped, while limiting deliberate lockout of a victim.
 */
export const MAX_FAILED_ATTEMPTS_PER_ACCOUNT = 15;

export function hashPassword(password: string): string {
  if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) {
    throw Object.assign(new Error('Password exceeds maximum allowed length.'), { code: 'PASSWORD_TOO_LONG', status: 400 });
  }
  const salt = randomBytes(SALT_LENGTH).toString('hex');
  const hash = pbkdf2Sync(password, salt, ITERATIONS, KEY_LENGTH, DIGEST).toString('hex');
  return `${salt}:${hash}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  if (!password || typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) return false;
  try {
    const [salt, originalHash] = storedHash.split(':');
    if (!salt || !originalHash) return false;
    const computedHash = pbkdf2Sync(password, salt, ITERATIONS, KEY_LENGTH, DIGEST).toString('hex');
    const originalBuffer = Buffer.from(originalHash, 'hex');
    const computedBuffer = Buffer.from(computedHash, 'hex');
    if (originalBuffer.length !== computedBuffer.length) return false;
    return timingSafeEqual(originalBuffer, computedBuffer);
  } catch {
    return false;
  }
}

// Initialize seed user passwords (strictly development and testing only).
// There are no built-in default passwords: a seeded account can sign in only when the
// operator supplies SEED_CLIENT_PASSWORD / SEED_STAFF_PASSWORD in the local environment.
// The seeded super administrator never receives a seed password; super administrators
// are provisioned through superAdminBootstrap.ts (password hash + mandatory TOTP).
export function initSeedPasswords() {
  if (process.env.NODE_ENV === 'production') {
    // In production, seed credentials and demo users/data are strictly prohibited
    return;
  }
  const clientSeed = process.env.SEED_CLIENT_PASSWORD;
  const staffSeed = process.env.SEED_STAFF_PASSWORD;

  if (clientSeed) {
    const clientHash = hashPassword(clientSeed);
    db.userPasswords.set('m.perotti@example.com', clientHash);
    db.userPasswords.set('taylor.example@example.com', clientHash);
    db.userPasswords.set('suspended.test@example.com', clientHash);
  }

  if (staffSeed) {
    const staffHash = hashPassword(staffSeed);
    db.userPasswords.set('dhinds@artaxservices.com', staffHash);
    db.userPasswords.set('mvance@artaxservices.com', staffHash);
    db.userPasswords.set('erostova@artaxservices.com', staffHash);
    db.userPasswords.set('recruiter@artaxservices.com', staffHash);
    db.userPasswords.set('admin@artaxservices.com', staffHash);
  }
}

// Check brute-force lockout status
export function checkBruteForceLockout(key: string): { locked: boolean; remainingSec: number } {
  const attempt = db.loginAttempts.get(key);
  if (!attempt) return { locked: false, remainingSec: 0 };
  const now = Date.now();
  if (attempt.lockedUntil > now) {
    return { 
      locked: true, 
      remainingSec: Math.ceil((attempt.lockedUntil - now) / 1000) 
    };
  }
  if (attempt.lockedUntil > 0 && attempt.lockedUntil <= now) {
    db.loginAttempts.delete(key);
  }
  return { locked: false, remainingSec: 0 };
}

// Record login failure and potentially lock account
export function recordLoginFailure(key: string, ip: string, email: string, maxAttempts: number = MAX_FAILED_ATTEMPTS) {
  const now = Date.now();
  const existing = db.loginAttempts.get(key) || { count: 0, lockedUntil: 0 };
  const newCount = existing.count + 1;

  if (newCount >= maxAttempts) {
    const lockedUntil = now + LOCKOUT_DURATION_MS;
    db.loginAttempts.set(key, { count: newCount, lockedUntil });
    db.logSecurityEvent({
      eventType: 'BRUTE_FORCE_LOCKOUT_TRIGGERED',
      ipAddress: ip,
      details: `Target ${email} locked out for 15 minutes after ${newCount} consecutive failed authentications.`,
      severity: 'warning'
    });
  } else {
    db.loginAttempts.set(key, { count: newCount, lockedUntil: 0 });
  }
}

// Clear login failures on success
export function clearLoginFailures(key: string) {
  db.loginAttempts.delete(key);
}

// Generate secure session token
export function createSession(userId: string, role: string,verifiedMfa=false): string {
  const token = randomBytes(32).toString('hex');
  const now = Date.now();
  db.sessions.set(token, {
    userId,
    role,
    createdAt: now,
    verifiedMfa,
    expiresAt: now + sessionIdleMs(role)
  });
  return token;
}

export function revokeSession(token: string) {
  db.sessions.delete(token);
}

export function revokeAllUserSessions(userId: string): number {
  let count = 0;
  for (const [token, session] of db.sessions.entries()) {
    if (session.userId === userId) {
      db.sessions.delete(token);
      count++;
    }
  }
  return count;
}

// Authentication Middleware
export async function authenticateToken(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization;
  const token = authHeader && authHeader.startsWith('Bearer ') 
    ? authHeader.substring(7) 
    : (req.headers['x-session-token'] as string);

  if (typeof token !== 'string' || !token || token.length > 4096) {
    return res.status(401).json({ 
      error: 'Authentication required. No session token provided.',
      code: 'AUTH_REQUIRED' 
    });
  }

  if (token.startsWith('tg_live_') || process.env.NODE_ENV === 'production') {
    try {
      let user: any = null;
      if (isSupabaseServerConfigured() || hasFallbackSupabaseSession(token)) {
        try {
          user = await new SupabaseDurableSessions().verify(token);
        } catch (error) {
          // The session could not be looked up: refused, but not over. "Invalid" would sign everyone out in a short failure.
          if ((error as { status?: unknown })?.status === 503) return res.status(503).json({ error: 'Live authentication unavailable.', code: 'AUTH_UNAVAILABLE' });
        }
      }
      if (!user) return res.status(401).json({ error: 'Invalid or expired session.', code: 'SESSION_INVALID' });
      // Staff MFA: every request on a durable staff session must carry the AAL2 level recorded
      // when the session was created from a verified Supabase token. Never taken from the client.
      if (requiresStaffMfa(user.role) && sessionAssuranceLevel(user) !== 'aal2') {
        db.logSecurityEvent({
          eventType: 'STAFF_MFA_REQUIRED',
          ipAddress: req.ip || 'unknown',
          userId: user.id,
          details: 'Staff request refused: the session was not established with multi-factor authentication (AAL2).',
          severity: 'warning'
        });
        return res.status(403).json({ error: 'Multi-factor authentication is required for staff access. Sign in again with your authenticator.', code: 'STAFF_MFA_REQUIRED' });
      }
      if(!bookkeeperRequestAllowed(user.role,req.method,req.originalUrl)) return res.status(403).json({code:'BOOKKEEPER_CAPABILITY_DENIED'});
  if(!practiceManagerRequestAllowed(user.role,req.method,req.originalUrl)) return res.status(403).json({code:'PRACTICE_MANAGER_CAPABILITY_DENIED'});
  if(!clientServiceRequestAllowed(user.role,req.method,req.originalUrl)) return res.status(403).json({code:'CLIENT_SERVICE_CAPABILITY_DENIED'});
      const wait = await userRequestWait(user.id);
      if (wait) {
        res.setHeader('Retry-After', String(wait));
        return res.status(429).json({ error: 'Too many requests. Please wait and try again.', code: 'RATE_LIMITED', retryAfterSeconds: wait });
      }
      req.user = user; req.token = token;
      return next();
    } catch {
      return res.status(503).json({ error: 'Live authentication unavailable.', code: 'AUTH_UNAVAILABLE' });
    }
  }

  const session = db.sessions.get(token);
  if (!session) {
    return res.status(401).json({ 
      error: 'Invalid or expired session token.',
      code: 'SESSION_INVALID' 
    });
  }

  // Check expiration: idle window, and the absolute lifetime that activity cannot extend.
  const pastAbsolute = typeof session.createdAt === 'number' && Date.now() > session.createdAt + sessionAbsoluteMs(session.role);
  if (Date.now() > session.expiresAt || pastAbsolute) {
    db.sessions.delete(token);
    return res.status(401).json({ 
      error: 'Session expired. Please log in again.',
      code: 'SESSION_EXPIRED' 
    });
  }

  const user = db.users.get(session.userId);
  if (!user) {
    db.sessions.delete(token);
    return res.status(401).json({ 
      error: 'User associated with session not found.',
      code: 'USER_NOT_FOUND' 
    });
  }

  // Suspended or disabled accounts check (Immediate revocation test)
  if (user.status === 'disabled' || user.status === 'suspended') {
    db.sessions.delete(token);
    db.logSecurityEvent({
      eventType: 'DISABLED_USER_SESSION_BLOCKED',
      ipAddress: req.ip || 'unknown',
      userId: user.id,
      details: `Active session for ${user.email} was terminated because account status is ${user.status}.`,
      severity: 'critical'
    });
    return res.status(403).json({ 
      error: `Access Denied: Your account has been ${user.status}. Contact firm compliance at info@destriataxservices.com.`,
      code: 'ACCOUNT_DISABLED' 
    });
  }

  // Slide the idle window on activity, never beyond the absolute session lifetime.
  const slid = Date.now() + sessionIdleMs(user.role);
  session.expiresAt = typeof session.createdAt === 'number'
    ? Math.min(slid, session.createdAt + sessionAbsoluteMs(user.role))
    : slid;
  if(!bookkeeperRequestAllowed(user.role,req.method,req.originalUrl)) return res.status(403).json({code:'BOOKKEEPER_CAPABILITY_DENIED'});
  if(!practiceManagerRequestAllowed(user.role,req.method,req.originalUrl)) return res.status(403).json({code:'PRACTICE_MANAGER_CAPABILITY_DENIED'});
  if(!clientServiceRequestAllowed(user.role,req.method,req.originalUrl)) return res.status(403).json({code:'CLIENT_SERVICE_CAPABILITY_DENIED'});
  req.user = {...user};
  // The spread copies enumerable fields only; carry engagement / tax-year scoped grants explicitly.
  attachScopedClientGrants(req.user, [...scopedClientGrants(user)]);
  attachSessionAssuranceLevel(req.user,session.verifiedMfa===true?'aal2':'aal1');
  req.token = token;
  next();
}

// Role authorization middleware
export function requireRole(...allowedRoles: UserRole[]) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized. Authentication required.' });
    }

    // A super administrator is a superset of the administrator role only. There is no
    // universal override: client-only, preparer-only and reviewer-only routes (and
    // maker-checker controls) are not opened to super administrators.
    const effectiveAllowed = new Set(allowedRoles);
    if (effectiveAllowed.has('administrator')) effectiveAllowed.add('admin');
    if (effectiveAllowed.has('admin')) effectiveAllowed.add('administrator');
    if (effectiveAllowed.has('admin') || effectiveAllowed.has('administrator')) {
      effectiveAllowed.add('super_admin');
      effectiveAllowed.add('super_administrator');
    }
    if (effectiveAllowed.has('super_administrator')) effectiveAllowed.add('super_admin');
    if (effectiveAllowed.has('super_admin')) effectiveAllowed.add('super_administrator');

    if (!effectiveAllowed.has(req.user.role)) {
      db.logSecurityEvent({
        eventType: 'RBAC_ACCESS_DENIED',
        ipAddress: req.ip || 'unknown',
        userId: req.user.id,
        details: `User ${req.user.email} (Role: ${req.user.role}) attempted unauthorized access to route requiring ${allowedRoles.join(', ')}.`,
        severity: 'warning'
      });

      return res.status(403).json({
        error: 'Forbidden: Insufficient privileges to access this resource.',
        code: 'ACCESS_DENIED',
        requiredRoles: allowedRoles,
        userRole: req.user.role
      });
    }

    next();
  };
}

// Client isolation middleware: Clients can only access their own data
export function requireClientIsolation(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  const requestedClientId = req.params.clientId || req.query.clientId as string || req.body.clientId;

  if (req.user.role === 'client' || req.user.role === 'prospective_client') {
    if (requestedClientId && requestedClientId !== req.user.id) {
      db.logSecurityEvent({
        eventType: 'CLIENT_ISOLATION_VIOLATION_ATTEMPT',
        ipAddress: req.ip || 'unknown',
        userId: req.user.id,
        details: `Client ${req.user.email} attempted to access data belonging to client ID ${requestedClientId}. Blocked by isolation filter.`,
        severity: 'critical'
      });

      return res.status(403).json({
        error: 'Forbidden: You are only authorized to access your own client records.',
        code: 'CLIENT_ISOLATION_VIOLATION'
      });
    }
  }

  next();
}

// Accountant assignment middleware: Accountants can only access assigned clients
export function requireAccountantAssignment(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  const requestedClientId = req.params.clientId || req.query.clientId as string || req.body?.clientId;
  if (!resolveAuthorizedClientContext(
    req,
    res,
    'accountant_client_resource',
    typeof requestedClientId === 'string' ? requestedClientId : undefined
  )) {
    return;
  }

  next();
}

// Granular permission check middleware for accountant actions
export function requireAssignmentPermission(scope: any) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    // Admins and Super Admins have full access
    if (['admin', 'super_admin'].includes(req.user.role)) {
      return next();
    }

    if (req.user.role === 'accountant' || req.user.role === 'senior_reviewer') {
      const requestedClientId = req.params.clientId || req.query.clientId as string || req.body?.clientId;
      if (requestedClientId) {
        const hasScope = db.hasPermissionScope(req.user.id, requestedClientId, scope);
        if (!hasScope) {
          db.logSecurityEvent({
            eventType: 'ACCOUNTANT_SCOPE_RESTRICTION',
            ipAddress: req.ip || 'unknown',
            userId: req.user.id,
            details: `Accountant ${req.user.email} lacks permission scope "${scope}" for client ${requestedClientId}.`,
            severity: 'warning'
          });

          return res.status(403).json({
            error: `Forbidden: Your active assignment does not permit the "${scope}" permission scope.`,
            code: 'INSUFFICIENT_SCOPE_PERMISSION'
          });
        }
      }
    }

    next();
  };
}

// Recruiter boundary: Recruiters can access applicant records, but NEVER client tax records
export function blockRecruiterFromTaxRecords(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (req.user && req.user.role === 'recruiter') {
    db.logSecurityEvent({
      eventType: 'RECRUITER_TAX_ACCESS_ATTEMPT',
      ipAddress: req.ip || 'unknown',
      userId: req.user.id,
      details: `Recruiter ${req.user.email} attempted to query confidential client tax records.`,
      severity: 'critical'
    });

    return res.status(403).json({
      error: 'Forbidden: Recruiter role is strictly segregated from client financial and tax return records.',
      code: 'RECRUITER_TAX_RESTRICTION'
    });
  }
  next();
}

// Tenant isolation middleware: Staff in Tenant A cannot access Tenant B records
export function requireTenantIsolation(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  const requestedTenantId = req.headers['x-tenant-id'] || req.params.tenantId || req.query.tenantId || req.body?.tenantId;
  const userTenantId = (req.user as any).tenantId || 'tenant_ar_tax_prod';

  if (requestedTenantId && requestedTenantId !== userTenantId) {
    db.logSecurityEvent({
      eventType: 'CROSS_TENANT_ACCESS_ATTEMPT',
      ipAddress: req.ip || 'unknown',
      userId: req.user.id,
      details: `User ${req.user.email} (Tenant: ${userTenantId}) attempted cross-tenant access to ${requestedTenantId}.`,
      severity: 'critical'
    });

    return res.status(403).json({
      error: 'Forbidden: Cross-tenant access is strictly prohibited by security isolation boundary.',
      code: 'TENANT_ISOLATION_VIOLATION'
    });
  }

  next();
}

// Legacy helper has no durable credential/operation/attestation resolver. Never certify from role strings.
export function requirePractitionerAuthority(req: AuthenticatedRequest, res: Response, next: NextFunction) {
  if (!req.user || typeof req.user.id !== 'string' || !req.user.id.trim()) {
    return res.status(401).json({ error: 'Unauthorized.' });
  }

  return res.status(403).json({
    error: 'Verified scoped practitioner authority and completed approval evidence are required.',
    code: 'PRACTITIONER_AUTHORITY_REQUIRED'
  });
}

// Maker-Checker authorization gate: Preparer cannot approve own work; requires separate Senior Reviewer
export function requireMakerChecker(getPreparerId?: (req: AuthenticatedRequest) => string | undefined) {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction) => {
    if (!req.user || typeof req.user.id !== 'string' || !req.user.id.trim()) {
      return res.status(401).json({ error: 'Unauthorized.' });
    }

    if (process.env.NODE_ENV === 'production') {
      return res.status(503).json({ code: 'DURABLE_MAKER_CHECKER_REQUIRED' });
    }
    if (req.user.status !== 'active') return res.status(403).json({ code: 'ACTIVE_REVIEWER_REQUIRED' });
    let preparerId: string | undefined;
    try { preparerId = getPreparerId?.(req); }
    catch { return res.status(503).json({ code: 'MAKER_CHECKER_CONTEXT_UNAVAILABLE' }); }
    if (typeof preparerId !== 'string' || !preparerId.trim()) {
      return res.status(403).json({ code: 'MAKER_CHECKER_CONTEXT_REQUIRED' });
    }

    // Maker cannot approve own work
    if (preparerId && req.user.id === preparerId) {
      db.logSecurityEvent({
        eventType: 'MAKER_CHECKER_SELF_APPROVAL_ATTEMPT',
        ipAddress: req.ip || 'unknown',
        userId: req.user.id,
        details: `Preparer ${req.user.name} (${req.user.id}) attempted to self-approve/certify their own workpaper or filing package.`,
        severity: 'critical'
      });

      return res.status(403).json({
        error: 'Forbidden: Maker-Checker violation. The preparer cannot review and finally certify their own filing-critical work. Independent Senior Reviewer (CPA/EA) sign-off required.',
        code: 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN'
      });
    }

    // Role must be senior reviewer or partner
    if (['accountant', 'staff'].includes(req.user.role)) {
      return res.status(403).json({
        error: 'Forbidden: Maker-Checker violation. Preparer role cannot provide final quality review sign-off. Senior Reviewer (CPA/EA) required.',
        code: 'MAKER_CHECKER_REVIEWER_REQUIRED'
      });
    }

    // Administrators cannot bypass maker-checker
    if (['admin', 'administrator', 'super_admin'].includes(req.user.role)) {
      return res.status(403).json({
        error: 'Forbidden: Administrative bypass prohibited. System administrators do not automatically receive professional authority to approve tax positions or filing packages.',
        code: 'ADMIN_TAX_APPROVAL_FORBIDDEN'
      });
    }

    if (!['reviewer', 'senior_reviewer'].includes(req.user.role)) {
      return res.status(403).json({ code: 'MAKER_CHECKER_REVIEWER_REQUIRED' });
    }

    next();
  };
}

// Scrub internal reviewer notes when serving to clients
export function filterReviewerNotesForClients(data: any, userRole: string): any {
  if (userRole === 'client' || userRole === 'prospective_client') {
    if (Array.isArray(data)) {
      return data.map(item => filterReviewerNotesForClients(item, userRole));
    }
    if (data && typeof data === 'object') {
      const sanitized = { ...data };
      delete sanitized.internalReviewerNotes;
      delete sanitized.reviewerNotes;
      delete sanitized.qcFlags;
      delete sanitized.preparerNotes;
      return sanitized;
    }
  }
  return data;
}
