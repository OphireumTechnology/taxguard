import crypto from 'crypto';
import { MAX_PASSWORD_LENGTH } from '../security/authSecurity';
import type { Request, Response, NextFunction } from 'express';
import type { TaxGuardDatabase } from '../db/database';
import { recordAiSecurityEvent } from '../db/database';

export interface AuthenticatedActor {
  sessionId: string;
  userId: string;
  tenantId: string;
  email: string;
  name: string;
  role: string;
  status: string;
  mfaVerified: boolean;
  aal: 'aal1' | 'aal2';
  authProvider: 'supabase' | 'local_dev';
}

declare global {
  namespace Express {
    interface Request {
      auth?: AuthenticatedActor;
    }
  }
}

export const GOVERNANCE_READ_ROLES = new Set([
  'admin',
  'administrator',
  'super_admin',
  'super_administrator',
  'founder',
  'practice_manager',
]);

export const GOVERNANCE_ADMIN_ROLES = new Set([
  'admin',
  'administrator',
  'super_admin',
  'super_administrator',
  'founder',
]);

export const REVIEWER_ROLES = new Set([
  'reviewer',
  'senior_reviewer',
  'cpa',
  'ea',
  'practice_manager',
  'admin',
  'administrator',
  'super_admin',
  'super_administrator',
  'founder',
]);

export const STAFF_WORKFORCE_ROLES = new Set([
  'accountant',
  'preparer',
  'bookkeeper',
  'reviewer',
  'senior_reviewer',
  'cpa',
  'ea',
  'operations',
  'practice_manager',
  'admin',
  'administrator',
  'super_admin',
  'super_administrator',
  'founder',
]);

export const CLIENT_AND_STAFF_ROLES = new Set([
  'client',
  'taxpayer',
  ...STAFF_WORKFORCE_ROLES,
]);

export function isLocalAuthAuthorized(): boolean {
  // Never in production, whatever TAXGUARD_ALLOW_LOCAL_AUTH says: production sign-in is Supabase with AAL2 only. The
  // routes using this are not mounted by productionApp; this keeps a misconfiguration from mattering if they ever were.
  if (process.env.NODE_ENV === 'production') return false;
  return process.env.TAXGUARD_ALLOW_LOCAL_AUTH !== 'false';
}

export function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token, 'utf8').digest('hex');
}

export function hashPasswordScrypt(password: string, salt?: string): string {
  if (typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) {
    throw Object.assign(new Error('Password exceeds maximum allowed length.'), { code: 'PASSWORD_TOO_LONG', status: 400 });
  }
  const usedSalt = salt ?? crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, usedSalt, 64).toString('hex');
  return `scrypt$${usedSalt}$${derived}`;
}

export function verifyPasswordScrypt(password: string, storedHash: string): boolean {
  if (!password || typeof password !== 'string' || password.length > MAX_PASSWORD_LENGTH) return false;
  const parts = storedHash.split('$');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const candidate = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHex, 'hex');
  if (candidate.length !== expected.length) return false;
  return crypto.timingSafeEqual(candidate, expected);
}

export function extractBearerToken(req: Request): string | null {
  const header = req.header('Authorization') || req.header('authorization');
  if (!header) return null;
  const match = header.match(/^Bearer\s+([^\s]+)$/i);
  return match ? match[1].trim() : null;
}

export async function createDurableSession(
  db: TaxGuardDatabase,
  user: {
    id: string;
    tenantId: string;
    role: string;
    mfaVerified?: boolean;
    aal?: 'aal1' | 'aal2';
    authProvider?: 'supabase' | 'local_dev';
  },
  ttlMinutes = 480
): Promise<{ token: string; sessionId: string; expiresAt: string; aal: 'aal1' | 'aal2' }> {
  const token = `tg_${crypto.randomBytes(32).toString('hex')}`;
  const tokenHash = hashSessionToken(token);
  const sessionId = `sess_${crypto.randomUUID()}`;
  const expiresAt = new Date(Date.now() + ttlMinutes * 60_000).toISOString();
  const aal: 'aal1' | 'aal2' = user.aal ?? (user.mfaVerified ? 'aal2' : 'aal1');
  const authProvider = user.authProvider ?? 'local_dev';

  await db.query(
    `INSERT INTO taxguard_sessions (
      session_id, token_hash, user_id, tenant_id, role, mfa_verified, aal, auth_provider, expires_at
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
    [sessionId, tokenHash, user.id, user.tenantId, user.role, aal === 'aal2', aal, authProvider, expiresAt]
  );

  return { token, sessionId, expiresAt, aal };
}

export function createAuthMiddleware(db: TaxGuardDatabase) {
  return async function resolveSession(req: Request, _res: Response, next: NextFunction): Promise<void> {
    const token = extractBearerToken(req);
    if (!token) {
      next();
      return;
    }

    try {
      const tokenHash = hashSessionToken(token);
      const result = await db.query(
        `SELECT
          s.session_id,
          s.user_id,
          s.tenant_id,
          s.role,
          s.mfa_verified,
          s.aal,
          s.auth_provider,
          s.expires_at,
          s.revoked_at,
          u.email,
          u.name,
          u.status
        FROM taxguard_sessions s
        INNER JOIN taxguard_users u ON u.id = s.user_id
        WHERE s.token_hash = $1
        LIMIT 1`,
        [tokenHash]
      );

      const row = result.rows[0];
      if (!row) {
        next();
        return;
      }

      if (row.revoked_at || row.status !== 'active' || Date.parse(String(row.expires_at)) <= Date.now()) {
        next();
        return;
      }

      const aal = row.aal === 'aal2' ? 'aal2' : 'aal1';
      req.auth = {
        sessionId: String(row.session_id),
        userId: String(row.user_id),
        tenantId: String(row.tenant_id),
        email: String(row.email),
        name: String(row.name),
        role: String(row.role),
        status: String(row.status),
        mfaVerified: Boolean(row.mfa_verified) || aal === 'aal2',
        aal,
        authProvider: row.auth_provider === 'supabase' ? 'supabase' : 'local_dev',
      };
    } catch {
      // Fail closed: leave req.auth undefined on lookup errors
    }

    next();
  };
}

export function requireAuth(errorCode = 'UNAUTHENTICATED') {
  return (req: Request, res: Response, next: NextFunction): void => {
    if (!req.auth || req.auth.status !== 'active' || !req.auth.tenantId) {
      res.status(401).json({
        code: errorCode,
        error: 'An active authenticated session with verified tenant scope is required.',
      });
      return;
    }
    next();
  };
}

export function requireAal2(db: TaxGuardDatabase) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth) {
      res.status(401).json({
        code: 'UNAUTHENTICATED',
        error: 'Authentication is required.',
      });
      return;
    }
    if (req.auth.aal !== 'aal2') {
      await recordAiSecurityEvent(db, {
        tenantId: req.auth.tenantId,
        eventType: 'AUTHORIZATION_DENIAL',
        severity: 'HIGH',
        actorUid: req.auth.userId,
        details: { path: req.path, reason: 'AAL2_REQUIRED', currentAal: req.auth.aal },
      }).catch(() => undefined);
      res.status(403).json({
        code: 'MFA_AAL2_REQUIRED',
        error: 'Multi-factor authentication (AAL2) is required for this privileged operation.',
      });
      return;
    }
    next();
  };
}

export function requireRoles(db: TaxGuardDatabase, allowedRoles: ReadonlySet<string>, deniedCode: string) {
  return async (req: Request, res: Response, next: NextFunction): Promise<void> => {
    if (!req.auth || req.auth.status !== 'active' || !req.auth.tenantId) {
      res.status(401).json({
        code: 'AI_AUTH_REQUIRED',
        error: 'An active authenticated session is required.',
      });
      return;
    }
    if (!allowedRoles.has(req.auth.role)) {
      await recordAiSecurityEvent(db, {
        tenantId: req.auth.tenantId,
        eventType: 'AUTHORIZATION_DENIAL',
        severity: 'MATERIAL',
        actorUid: req.auth.userId,
        details: { path: req.path, role: req.auth.role, deniedCode },
      }).catch(() => undefined);
      res.status(403).json({
        code: deniedCode,
        error: 'Your role is not authorized for this operation.',
      });
      return;
    }
    next();
  };
}
