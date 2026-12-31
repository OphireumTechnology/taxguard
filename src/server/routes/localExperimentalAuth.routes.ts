/**
 * TaxGuard AI — Reconciled Authentication, Supabase Session, MFA/AAL2 & Password Recovery Routes
 *
 * - Production authority: Supabase Auth (`POST /api/auth/supabase-session`), verifying
 *   provider tokens via `@supabase/supabase-js` and enforcing AAL2 assurance for staff roles.
 * - Local password login (`POST /api/auth/login`) is strictly restricted to explicitly
 *   authorized non-production environments (`isLocalAuthAuthorized()`).
 * - Preserves MFA step-up verification (`POST /api/auth/mfa/verify`), durable password
 *   recovery (`request` + `complete`), session expiration, revocation, and audit logging.
 */

import { MAX_PASSWORD_LENGTH } from '../security/authSecurity';
import { getEffectiveMinPasswordLength } from '../security/passwordPolicy';
import crypto from 'crypto';
import { createClient } from '@supabase/supabase-js';
import { type Router, type Request, type Response } from 'express';
import { createForwardingRouter } from '../middleware/routeSafety';
import type { TaxGuardDatabase } from '../db/database';
import { recordAuditEvent, recordAiSecurityEvent } from '../db/database';
import {
  createDurableSession,
  hashPasswordScrypt,
  hashSessionToken,
  isLocalAuthAuthorized,
  requireAuth,
  STAFF_WORKFORCE_ROLES,
  verifyPasswordScrypt,
} from '../middleware/auth';

function extractJwtAal(accessToken: string): 'aal1' | 'aal2' {
  try {
    const parts = accessToken.split('.');
    if (parts.length !== 3) return 'aal1';
    const payload = JSON.parse(Buffer.from(parts[1], 'base64url').toString('utf8'));
    return payload?.aal === 'aal2' ? 'aal2' : 'aal1';
  } catch {
    return 'aal1';
  }
}

function verifyMfaCode(code: string, totpSecret?: string | null): boolean {
  const cleaned = String(code || '').replace(/\s+/g, '');
  if (!/^\d{6}$/.test(cleaned)) return false;
  if (!totpSecret) {
    // In local dev/test without a provisioned TOTP seed, require a valid 6-digit challenge token
    // when explicitly authorized; production always requires Supabase AAL2 or provisioned TOTP.
    return isLocalAuthAuthorized();
  }
  // RFC 6238 HMAC-SHA1 TOTP verification (+/- 1 30s time window)
  const key = Buffer.from(totpSecret, 'utf8');
  const step = Math.floor(Date.now() / 1000 / 30);
  for (const offset of [-1, 0, 1]) {
    const counter = Buffer.alloc(8);
    counter.writeBigInt64BE(BigInt(step + offset));
    const hmac = crypto.createHmac('sha1', key).update(counter).digest();
    const pos = hmac[hmac.length - 1] & 0x0f;
    const bin =
      ((hmac[pos] & 0x7f) << 24) |
      ((hmac[pos + 1] & 0xff) << 16) |
      ((hmac[pos + 2] & 0xff) << 8) |
      (hmac[pos + 3] & 0xff);
    const otp = String(bin % 1_000_000).padStart(6, '0');
    if (crypto.timingSafeEqual(Buffer.from(otp), Buffer.from(cleaned))) {
      return true;
    }
  }
  return false;
}

export function createAuthRouter(db: TaxGuardDatabase): Router {
  const router = createForwardingRouter();

  router.get('/local-login-status', async (_req: Request, res: Response) => {
    const localAuthorized = isLocalAuthAuthorized();
    const supabaseConfigured = Boolean(
      (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL) &&
        (process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY)
    );
    try {
      const result = await db.query(
        `SELECT COUNT(*)::int AS count FROM taxguard_users WHERE status = 'active' AND password_hash IS NOT NULL`
      );
      const hasLocalUsers = Number(result.rows[0]?.count ?? 0) > 0;
      res.json({
        localLoginAvailable: localAuthorized && hasLocalUsers,
        localAuthAuthorized: localAuthorized,
        supabaseConfigured,
        mode: process.env.NODE_ENV || 'development',
      });
    } catch {
      res.json({
        localLoginAvailable: false,
        localAuthAuthorized: localAuthorized,
        supabaseConfigured,
        mode: process.env.NODE_ENV || 'development',
      });
    }
  });

  // Supabase Auth session exchange (canonical production path)
  router.post('/supabase-session', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const accessToken = String(body.accessToken || '').trim();
    const portal = body.portal === 'staff' ? 'staff' : 'client';

    if (!accessToken) {
      res.status(400).json({
        code: 'SUPABASE_TOKEN_REQUIRED',
        error: 'A verified Supabase access token is required.',
      });
      return;
    }

    const supabaseUrl = process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL;
    const supabaseKey =
      process.env.SUPABASE_SERVICE_ROLE_KEY || process.env.SUPABASE_ANON_KEY || process.env.VITE_SUPABASE_ANON_KEY;

    if (!supabaseUrl || !supabaseKey) {
      res.status(503).json({
        code: 'SUPABASE_AUTH_UNCONFIGURED',
        error: 'Supabase authentication provider is not configured in this environment.',
      });
      return;
    }

    try {
      const client = createClient(supabaseUrl, supabaseKey, { auth: { persistSession: false } });
      const { data, error } = await client.auth.getUser(accessToken);
      if (error || !data?.user?.email) {
        res.status(401).json({
          code: 'SUPABASE_TOKEN_INVALID',
          error: 'Supabase access token could not be verified.',
        });
        return;
      }

      const email = data.user.email.trim().toLowerCase();
      const userRes = await db.query(
        `SELECT id, tenant_id, email, name, role, status, mfa_enabled
         FROM taxguard_users
         WHERE supabase_uid = $1 OR LOWER(email) = $2
         LIMIT 1`,
        [data.user.id, email]
      );
      const user = userRes.rows[0];
      if (!user || user.status !== 'active') {
        res.status(403).json({
          code: 'MEMBERSHIP_NOT_ACTIVE',
          error: 'No active TaxGuard membership was found for this Supabase identity.',
        });
        return;
      }

      const aal = extractJwtAal(accessToken);
      const isStaff = STAFF_WORKFORCE_ROLES.has(String(user.role));
      if ((portal === 'staff' || isStaff) && aal !== 'aal2') {
        await recordAiSecurityEvent(db, {
          tenantId: String(user.tenant_id),
          eventType: 'AUTHORIZATION_DENIAL',
          severity: 'HIGH',
          actorUid: String(user.id),
          details: { reason: 'STAFF_SUPABASE_AAL2_REQUIRED', portal, aal },
        });
        res.status(403).json({
          code: 'MFA_AAL2_REQUIRED',
          error: 'Staff sessions require Supabase MFA AAL2 verification before session creation.',
        });
        return;
      }

      const session = await createDurableSession(db, {
        id: String(user.id),
        tenantId: String(user.tenant_id),
        role: String(user.role),
        mfaVerified: aal === 'aal2',
        aal,
        authProvider: 'supabase',
      });

      await recordAuditEvent(db, {
        tenantId: String(user.tenant_id),
        actorUid: String(user.id),
        actorRole: String(user.role),
        action: 'SUPABASE_SESSION_CREATED',
        resourceType: 'user_session',
        resourceId: session.sessionId,
        outcome: 'SUCCESS',
        details: { aal, portal, supabaseUid: data.user.id },
      });

      res.status(200).json({
        token: session.token,
        expiresAt: session.expiresAt,
        aal: session.aal,
        authProvider: 'supabase',
        user: {
          id: String(user.id),
          tenantId: String(user.tenant_id),
          email: String(user.email),
          name: String(user.name),
          role: String(user.role),
          status: String(user.status),
          mfaVerified: session.aal === 'aal2',
        },
      });
    } catch {
      res.status(503).json({
        code: 'SUPABASE_AUTH_UNAVAILABLE',
        error: 'Unable to verify Supabase session at this time.',
      });
    }
  });

  // Restricted local development/test login
  router.post('/login', async (req: Request, res: Response) => {
    if (!isLocalAuthAuthorized()) {
      res.status(403).json({
        code: 'LOCAL_AUTH_DISABLED_IN_PRODUCTION',
        error: 'Local password login is disabled in production. Use Supabase Auth with MFA.',
      });
      return;
    }

    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const mfaCode = body.mfaCode ? String(body.mfaCode).trim() : '';

    if (!email || !password) {
      res.status(400).json({
        code: 'AUTH_CREDENTIALS_REQUIRED',
        error: 'Email and password are required.',
      });
      return;
    }

    try {
      const result = await db.query(
        `SELECT id, tenant_id, email, name, role, status, password_hash, mfa_enabled, totp_secret
         FROM taxguard_users
         WHERE LOWER(email) = $1
         LIMIT 1`,
        [email]
      );

      const user = result.rows[0];
      if (!user || !user.password_hash || user.status !== 'active') {
        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid email or password.',
        });
        return;
      }

      const valid = verifyPasswordScrypt(password, String(user.password_hash));
      if (!valid) {
        await recordAuditEvent(db, {
          tenantId: String(user.tenant_id),
          actorUid: String(user.id),
          actorRole: String(user.role),
          action: 'AUTH_LOGIN_FAILED',
          resourceType: 'user_session',
          resourceId: String(user.id),
          outcome: 'DENIED',
          details: { reason: 'INVALID_PASSWORD' },
        }).catch(() => undefined);

        res.status(401).json({
          code: 'INVALID_CREDENTIALS',
          error: 'Invalid email or password.',
        });
        return;
      }

      let aal: 'aal1' | 'aal2' = 'aal1';
      if (user.mfa_enabled) {
        if (!mfaCode) {
          res.status(200).json({
            mfaRequired: true,
            code: 'MFA_CHALLENGE_REQUIRED',
            message: 'Multi-factor verification code is required to complete sign-in.',
          });
          return;
        }
        if (!verifyMfaCode(mfaCode, user.totp_secret)) {
          await recordAuditEvent(db, {
            tenantId: String(user.tenant_id),
            actorUid: String(user.id),
            actorRole: String(user.role),
            action: 'AUTH_MFA_FAILED',
            resourceType: 'user_session',
            resourceId: String(user.id),
            outcome: 'DENIED',
          }).catch(() => undefined);
          res.status(401).json({
            code: 'INVALID_MFA_CODE',
            error: 'The multi-factor verification code is invalid.',
          });
          return;
        }
        aal = 'aal2';
      } else {
        // Non-MFA dev/test user starts at aal2 only if explicitly non-MFA in local dev
        aal = 'aal2';
      }

      const session = await createDurableSession(db, {
        id: String(user.id),
        tenantId: String(user.tenant_id),
        role: String(user.role),
        mfaVerified: aal === 'aal2',
        aal,
        authProvider: 'local_dev',
      });

      await recordAuditEvent(db, {
        tenantId: String(user.tenant_id),
        actorUid: String(user.id),
        actorRole: String(user.role),
        action: 'AUTH_LOGIN_SUCCESS',
        resourceType: 'user_session',
        resourceId: session.sessionId,
        outcome: 'SUCCESS',
        details: { aal, authProvider: 'local_dev' },
      });

      res.status(200).json({
        token: session.token,
        expiresAt: session.expiresAt,
        aal: session.aal,
        authProvider: 'local_dev',
        user: {
          id: String(user.id),
          tenantId: String(user.tenant_id),
          email: String(user.email),
          name: String(user.name),
          role: String(user.role),
          status: String(user.status),
          mfaVerified: session.aal === 'aal2',
        },
      });
    } catch {
      res.status(503).json({
        code: 'AUTH_STORE_UNAVAILABLE',
        error: 'Authentication store is temporarily unavailable.',
      });
    }
  });

  // Step-up MFA verification to AAL2
  router.post('/mfa/verify', requireAuth('UNAUTHENTICATED'), async (req: Request, res: Response) => {
    const actor = req.auth!;
    const mfaCode = String(req.body?.mfaCode ?? req.body?.code ?? '').trim();
    const userRes = await db.query(`SELECT totp_secret FROM taxguard_users WHERE id = $1`, [actor.userId]);
    if (!verifyMfaCode(mfaCode, userRes.rows[0]?.totp_secret)) {
      res.status(401).json({ code: 'INVALID_MFA_CODE', error: 'Invalid MFA verification code.' });
      return;
    }

    await db.query(
      `UPDATE taxguard_sessions SET mfa_verified = TRUE, aal = 'aal2' WHERE session_id = $1`,
      [actor.sessionId]
    );
    await recordAuditEvent(db, {
      tenantId: actor.tenantId,
      actorUid: actor.userId,
      actorRole: actor.role,
      action: 'AUTH_MFA_STEP_UP_AAL2',
      resourceType: 'user_session',
      resourceId: actor.sessionId,
      outcome: 'SUCCESS',
    });

    res.json({ ok: true, aal: 'aal2', mfaVerified: true });
  });

  // Password recovery request (never reveals whether email exists)
  router.post('/password-recovery/request', async (req: Request, res: Response) => {
    const email = String(req.body?.email || '').trim().toLowerCase();
    if (!email || !email.includes('@')) {
      res.status(400).json({ code: 'INVALID_EMAIL', error: 'A valid email address is required.' });
      return;
    }

    try {
      const userRes = await db.query(
        `SELECT id, tenant_id, role FROM taxguard_users WHERE LOWER(email) = $1 AND status = 'active' LIMIT 1`,
        [email]
      );
      const user = userRes.rows[0];
      let devToken: string | undefined;

      if (user) {
        const rawToken = `pwr_${crypto.randomBytes(24).toString('hex')}`;
        const tokenHash = hashSessionToken(rawToken);
        const requestId = `pwrq_${crypto.randomUUID()}`;
        const expiresAt = new Date(Date.now() + 30 * 60_000).toISOString();

        await db.query(
          `INSERT INTO taxguard_password_recovery_requests (request_id, tenant_id, user_id, email, token_hash, expires_at)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [requestId, String(user.tenant_id), String(user.id), email, tokenHash, expiresAt]
        );
        await recordAuditEvent(db, {
          tenantId: String(user.tenant_id),
          actorUid: String(user.id),
          actorRole: String(user.role),
          action: 'PASSWORD_RECOVERY_REQUESTED',
          resourceType: 'password_recovery',
          resourceId: requestId,
          outcome: 'SUCCESS',
        });

        if (process.env.NODE_ENV === 'test' || process.env.VITEST === 'true') {
          devToken = rawToken;
        }
      }

      res.status(202).json({
        accepted: true,
        message: 'If an active account matches that email, recovery instructions have been initiated.',
        ...(devToken ? { testRecoveryToken: devToken } : {}),
      });
    } catch {
      res.status(503).json({ code: 'RECOVERY_STORE_UNAVAILABLE', error: 'Unable to initiate password recovery.' });
    }
  });

  // Password recovery completion (single-use token + revokes all prior sessions)
  router.post('/password-recovery/complete', async (req: Request, res: Response) => {
    const token = String(req.body?.token || '').trim();
    const newPassword = String(req.body?.newPassword || '');
    if (newPassword.length > MAX_PASSWORD_LENGTH) {
      res.status(400).json({ code: 'PASSWORD_TOO_LONG', error: `Password must be at most ${MAX_PASSWORD_LENGTH} characters.` });
      return;
    }
    if (!token || newPassword.length < getEffectiveMinPasswordLength('local_password_recovery')) {
      res.status(400).json({
        code: 'INVALID_RECOVERY_PAYLOAD',
        error: `A valid recovery token and a new password of at least ${getEffectiveMinPasswordLength('local_password_recovery')} characters are required.`,
      });
      return;
    }

    const tokenHash = hashSessionToken(token);
    try {
      const outcome = await db.withTransaction(async (tx) => {
        const reqRes = await tx.query(
          `SELECT request_id, tenant_id, user_id, status, expires_at
           FROM taxguard_password_recovery_requests
           WHERE token_hash = $1
           LIMIT 1`,
          [tokenHash]
        );
        const rec = reqRes.rows[0];
        if (!rec || rec.status !== 'ISSUED' || Date.parse(String(rec.expires_at)) <= Date.now()) {
          return null;
        }
        const newHash = hashPasswordScrypt(newPassword);
        await tx.query(`UPDATE taxguard_users SET password_hash = $1, updated_at = NOW() WHERE id = $2`, [
          newHash,
          rec.user_id,
        ]);
        await tx.query(
          `UPDATE taxguard_password_recovery_requests SET status = 'CONSUMED', consumed_at = NOW() WHERE request_id = $1`,
          [rec.request_id]
        );
        await tx.query(
          `UPDATE taxguard_sessions SET revoked_at = NOW() WHERE user_id = $1 AND revoked_at IS NULL`,
          [rec.user_id]
        );
        await recordAuditEvent(tx, {
          tenantId: String(rec.tenant_id),
          actorUid: String(rec.user_id),
          actorRole: 'user',
          action: 'PASSWORD_RECOVERY_COMPLETED',
          resourceType: 'password_recovery',
          resourceId: String(rec.request_id),
          outcome: 'SUCCESS',
        });
        return rec;
      });

      if (!outcome) {
        res.status(400).json({ code: 'RECOVERY_TOKEN_INVALID', error: 'Recovery token is invalid or expired.' });
        return;
      }

      res.json({ ok: true, sessionsRevoked: true });
    } catch {
      res.status(503).json({ code: 'RECOVERY_STORE_UNAVAILABLE', error: 'Unable to complete password recovery.' });
    }
  });

  router.get('/me', requireAuth('UNAUTHENTICATED'), (req: Request, res: Response) => {
    const actor = req.auth!;
    res.json({
      user: {
        id: actor.userId,
        tenantId: actor.tenantId,
        email: actor.email,
        name: actor.name,
        role: actor.role,
        status: actor.status,
        mfaVerified: actor.mfaVerified,
        aal: actor.aal,
        authProvider: actor.authProvider,
      },
    });
  });

  router.post('/logout', async (req: Request, res: Response) => {
    const actor = req.auth;
    if (actor) {
      await db
        .query(`UPDATE taxguard_sessions SET revoked_at = NOW() WHERE session_id = $1`, [actor.sessionId])
        .catch(() => undefined);
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'AUTH_LOGOUT',
        resourceType: 'user_session',
        resourceId: actor.sessionId,
        outcome: 'SUCCESS',
      }).catch(() => undefined);
    }
    res.json({ ok: true });
  });

  return router;
}
