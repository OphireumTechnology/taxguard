/**
 * TaxGuard AI — Durable Authentication & Session Routes
 *
 * Verifies local password hashes (scrypt) against `taxguard_users` when configured,
 * issues cryptographically random bearer tokens stored hashed in `taxguard_sessions`,
 * resolves active sessions via `/api/auth/me`, and revokes sessions durably on logout.
 */

import { Router, type Request, type Response } from 'express';
import type { TaxGuardDatabase } from '../db/database';
import { recordAuditEvent } from '../db/database';
import { createDurableSession, requireAuth, verifyPasswordScrypt } from '../middleware/auth';

export function createAuthRouter(db: TaxGuardDatabase): Router {
  const router = Router();

  router.get('/local-login-status', async (_req: Request, res: Response) => {
    try {
      const result = await db.query(
        `SELECT COUNT(*)::int AS count FROM taxguard_users WHERE status = 'active' AND password_hash IS NOT NULL`
      );
      const hasLocalUsers = Number(result.rows[0]?.count ?? 0) > 0;
      res.json({
        localLoginAvailable: hasLocalUsers,
        mode: process.env.NODE_ENV || 'development',
      });
    } catch {
      res.json({
        localLoginAvailable: false,
        mode: process.env.NODE_ENV || 'development',
      });
    }
  });

  router.post('/login', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');

    if (!email || !password) {
      res.status(400).json({
        code: 'AUTH_CREDENTIALS_REQUIRED',
        error: 'Email and password are required.',
      });
      return;
    }

    try {
      const result = await db.query(
        `SELECT id, tenant_id, email, name, role, status, password_hash, mfa_enabled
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

      const session = await createDurableSession(db, {
        id: String(user.id),
        tenantId: String(user.tenant_id),
        role: String(user.role),
        mfaVerified: !user.mfa_enabled,
      });

      await recordAuditEvent(db, {
        tenantId: String(user.tenant_id),
        actorUid: String(user.id),
        actorRole: String(user.role),
        action: 'AUTH_LOGIN_SUCCESS',
        resourceType: 'user_session',
        resourceId: session.sessionId,
        outcome: 'SUCCESS',
      });

      res.status(200).json({
        token: session.token,
        expiresAt: session.expiresAt,
        user: {
          id: String(user.id),
          tenantId: String(user.tenant_id),
          email: String(user.email),
          name: String(user.name),
          role: String(user.role),
          status: String(user.status),
        },
      });
    } catch {
      res.status(503).json({
        code: 'AUTH_STORE_UNAVAILABLE',
        error: 'Authentication store is temporarily unavailable.',
      });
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
