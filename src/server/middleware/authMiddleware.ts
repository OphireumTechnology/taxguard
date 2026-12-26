import type { Request, Response, NextFunction } from 'express';
import type { DbClient } from '../db/postgres';
import {
  extractBearerToken,
  hashToken,
  isAdminRole,
  isReviewerRole,
  isStaffRole,
  verifySignedSessionTokenFormat,
} from '../security/authSecurity';
import { recordSecurityEvent } from '../audit/auditService';
import { isAssignedToClient } from '../security/clientScope';

export interface AuthContext {
  sessionId: string;
  identityId: string;
  tenantId: string;
  role: string;
  clientId: string | null;
  email: string;
  name: string;
  idleExpiresAt: string;
  absoluteExpiresAt: string;
}

declare global {
  namespace Express {
    interface Request {
      postgresAuth?: AuthContext;
    }
  }
}

export async function authenticateRequest(
  db: DbClient,
  req: Request,
): Promise<{ ok: true; auth: AuthContext } | { ok: false; status: number; code: string; error: string }> {
  const rawToken = extractBearerToken(req);
  if (!rawToken) {
    return { ok: false, status: 401, code: 'AUTH_REQUIRED', error: 'Authentication bearer token is required.' };
  }
  if (!verifySignedSessionTokenFormat(rawToken)) {
    return { ok: false, status: 401, code: 'INVALID_SESSION_TOKEN', error: 'Invalid or tampered session token.' };
  }

  const tokenHash = hashToken(rawToken);
  const res = await db.query<{
    session_id: string;
    identity_id: string;
    tenant_id: string;
    role: string;
    client_id: string | null;
    email: string;
    name: string;
    identity_status: string;
    idle_expires_at: string;
    absolute_expires_at: string;
    revoked_at: string | null;
  }>(
    `SELECT s.session_id, s.identity_id, s.tenant_id, s.role, s.client_id, s.email,
            i.name, i.status AS identity_status,
            s.idle_expires_at, s.absolute_expires_at, s.revoked_at
     FROM taxguard_sessions s
     JOIN taxguard_identities i ON i.id = s.identity_id
     WHERE s.token_hash = $1
     LIMIT 1`,
    [tokenHash],
  );

  if (res.rows.length === 0) {
    return { ok: false, status: 401, code: 'SESSION_NOT_FOUND', error: 'Session does not exist.' };
  }

  const row = res.rows[0];
  if (row.revoked_at) {
    return { ok: false, status: 401, code: 'SESSION_REVOKED', error: 'Session has been revoked.' };
  }
  if (row.identity_status !== 'active') {
    return { ok: false, status: 403, code: 'IDENTITY_DISABLED', error: 'Account is not active.' };
  }

  const now = Date.now();
  const absMs = Date.parse(row.absolute_expires_at);
  const idleMs = Date.parse(row.idle_expires_at);
  if (!Number.isFinite(absMs) || !Number.isFinite(idleMs)) {
    return { ok: false, status: 401, code: 'SESSION_INVALID', error: 'Session expiration metadata is invalid.' };
  }
  if (absMs <= now) {
    await db.query(`SELECT * FROM taxguard_revoke_session($1, 'ABSOLUTE_TIMEOUT')`, [row.session_id]);
    return { ok: false, status: 401, code: 'SESSION_ABSOLUTE_EXPIRED', error: 'Maximum session duration exceeded.' };
  }
  if (idleMs <= now) {
    await db.query(`SELECT * FROM taxguard_revoke_session($1, 'IDLE_TIMEOUT')`, [row.session_id]);
    return { ok: false, status: 401, code: 'SESSION_IDLE_EXPIRED', error: 'Session expired due to inactivity.' };
  }

  // Rolling 30-min idle extension capped at absolute timeout
  const nextIdleMs = Math.min(absMs, now + 30 * 60_000);
  const nextIdleIso = new Date(nextIdleMs).toISOString();
  await db.query(
    `UPDATE taxguard_sessions SET last_activity_at = NOW(), idle_expires_at = $2::timestamptz WHERE session_id = $1`,
    [row.session_id, nextIdleIso],
  );

  return {
    ok: true,
    auth: {
      sessionId: row.session_id,
      identityId: row.identity_id,
      tenantId: row.tenant_id,
      role: row.role,
      clientId: row.client_id,
      email: row.email,
      name: row.name,
      idleExpiresAt: nextIdleIso,
      absoluteExpiresAt: new Date(absMs).toISOString(),
    },
  };
}

export function requireAuth(db: DbClient) {
  return async (req: Request, res: Response, next: NextFunction) => {
    try {
      const outcome = await authenticateRequest(db, req);
      if (outcome.ok === false) {
        return res.status(outcome.status).json({ error: outcome.error, code: outcome.code });
      }
      req.postgresAuth = outcome.auth;
      return next();
    } catch (err) {
      return next(err);
    }
  };
}

export function requireStaff(db: DbClient) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.postgresAuth) {
      return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
    }
    if (!isStaffRole(req.postgresAuth.role)) {
      await recordSecurityEvent(db, {
        tenantId: req.postgresAuth.tenantId,
        eventType: 'AUTHORIZATION_DENIAL',
        severity: 'MATERIAL',
        actorUid: req.postgresAuth.identityId,
        details: { path: req.path, role: req.postgresAuth.role, reason: 'STAFF_ROLE_REQUIRED' },
      });
      return res.status(403).json({ error: 'Staff authorization required.', code: 'STAFF_ROLE_REQUIRED' });
    }
    return next();
  };
}

export function requireAdmin(db: DbClient) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.postgresAuth) {
      return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
    }
    if (!isAdminRole(req.postgresAuth.role)) {
      await recordSecurityEvent(db, {
        tenantId: req.postgresAuth.tenantId,
        eventType: 'AUTHORIZATION_DENIAL',
        severity: 'HIGH',
        actorUid: req.postgresAuth.identityId,
        details: { path: req.path, role: req.postgresAuth.role, reason: 'ADMIN_ROLE_REQUIRED' },
      });
      return res.status(403).json({ error: 'Administrator authorization required.', code: 'AUDIT_ADMIN_REQUIRED' });
    }
    return next();
  };
}

export function requireReviewer(db: DbClient) {
  return async (req: Request, res: Response, next: NextFunction) => {
    if (!req.postgresAuth) {
      return res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
    }
    if (!isReviewerRole(req.postgresAuth.role)) {
      await recordSecurityEvent(db, {
        tenantId: req.postgresAuth.tenantId,
        eventType: 'AUTHORIZATION_DENIAL',
        severity: 'MATERIAL',
        actorUid: req.postgresAuth.identityId,
        details: { path: req.path, role: req.postgresAuth.role, reason: 'REVIEWER_ROLE_REQUIRED' },
      });
      return res.status(403).json({ error: 'Reviewer authorization required.', code: 'REVIEWER_ROLE_REQUIRED' });
    }
    return next();
  };
}

export async function assertClientAccess(
  db: DbClient,
  req: Request,
  res: Response,
  targetClientId: string,
  targetTenantId?: string,
): Promise<boolean> {
  if (!req.postgresAuth) {
    res.status(401).json({ error: 'Authentication required.', code: 'AUTH_REQUIRED' });
    return false;
  }

  if (targetTenantId && targetTenantId !== req.postgresAuth.tenantId) {
    await recordSecurityEvent(db, {
      tenantId: req.postgresAuth.tenantId,
      eventType: 'CROSS_TENANT_ATTEMPT',
      severity: 'CRITICAL',
      actorUid: req.postgresAuth.identityId,
      details: { targetTenantId, targetClientId, path: req.path },
    });
    res.status(403).json({ error: 'Cross-tenant access denied.', code: 'CROSS_TENANT_DENIED' });
    return false;
  }

  // Verify client belongs to actor's tenant
  const clientRow = await db.query<{ client_id: string; tenant_id: string }>(
    `SELECT client_id, tenant_id FROM taxguard_clients WHERE client_id = $1 LIMIT 1`,
    [targetClientId],
  );
  if (clientRow.rows.length === 0) {
    res.status(404).json({ error: 'Client record not found.', code: 'CLIENT_NOT_FOUND' });
    return false;
  }
  if (clientRow.rows[0].tenant_id !== req.postgresAuth.tenantId) {
    await recordSecurityEvent(db, {
      tenantId: req.postgresAuth.tenantId,
      eventType: 'CROSS_TENANT_ATTEMPT',
      severity: 'CRITICAL',
      actorUid: req.postgresAuth.identityId,
      details: { targetClientId, ownerTenant: clientRow.rows[0].tenant_id, path: req.path },
    });
    res.status(403).json({ error: 'Cross-tenant client access denied.', code: 'CROSS_TENANT_DENIED' });
    return false;
  }

  if (isStaffRole(req.postgresAuth.role)) {
    if (await isAssignedToClient(db, req.postgresAuth, targetClientId)) return true;
    await recordSecurityEvent(db, {
      tenantId: req.postgresAuth.tenantId,
      eventType: 'UNASSIGNED_CLIENT_ATTEMPT',
      severity: 'HIGH',
      actorUid: req.postgresAuth.identityId,
      details: { targetClientId, role: req.postgresAuth.role, path: req.path },
    });
    res.status(403).json({ error: 'You are not assigned to this client.', code: 'CLIENT_NOT_ASSIGNED' });
    return false;
  }

  if (req.postgresAuth.clientId !== targetClientId) {
    await recordSecurityEvent(db, {
      tenantId: req.postgresAuth.tenantId,
      eventType: 'CROSS_CLIENT_ATTEMPT',
      severity: 'HIGH',
      actorUid: req.postgresAuth.identityId,
      details: { ownClientId: req.postgresAuth.clientId, attemptedClientId: targetClientId, path: req.path },
    });
    res.status(403).json({ error: 'Access to another taxpayer record is forbidden.', code: 'CROSS_CLIENT_DENIED' });
    return false;
  }

  return true;
}
