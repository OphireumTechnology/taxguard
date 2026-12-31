import type { Router } from 'express';
import { createSafeRouter, taxYearFrom } from '../middleware/routeSafety';
import type { DbClient } from '../db/postgres';
import {
  MAX_PASSWORD_LENGTH,
  checkRateLimit,
  generateSessionToken,
  hashPassword,
  newId,
  sanitizeText,
  sha256Hex,
  verifyPassword,
} from '../security/authSecurity';
import { getEffectiveMinPasswordLength } from '../security/passwordPolicy';
import { appendAuditLog, recordSecurityEvent } from '../audit/auditService';
import { authenticateRequest, requireAuth } from '../middleware/authMiddleware';
import { DEFAULT_TENANT_ID } from '../db/seed';

/** Compared against when the e-mail is unknown, so that the answer takes as long as for a known one. */
const UNKNOWN_ACCOUNT_HASH = hashPassword('unknown-account');

/** This password sign-in has no second factor and no e-mail verification. The reviewed production server uses Supabase. */
const unavailableInProduction = () => process.env.NODE_ENV === 'production';
const PRODUCTION_REFUSAL = { error: 'Password sign-in is not available in production.', code: 'SUPABASE_AUTH_REQUIRED' };

export function createAuthRouter(db: DbClient): Router {
  const router = createSafeRouter();

  router.get('/local-login-status', async (_req, res) => {
    try {
      const check = await db.query<{ ready: boolean }>(`SELECT ready FROM taxguard_schema_readiness()`);
      res.json({
        enabled: true,
        authority: db.engine,
        postgresReady: Boolean(check.rows[0]?.ready),
      });
    } catch {
      res.status(503).json({ enabled: false, postgresReady: false });
    }
  });

  router.post('/login', async (req, res) => {
    if (unavailableInProduction()) return res.status(410).json(PRODUCTION_REFUSAL);
    const email = sanitizeText(req.body?.email, 254).toLowerCase();
    const password = String(req.body?.password || '');
    const clientIp = req.ip || 'unknown';

    const rl = checkRateLimit(`login:${clientIp}:${email}`, 12, 60_000);
    if (!rl.allowed) {
      return res.status(429).json({
        error: `Too many login attempts. Retry in ${rl.retryAfterSeconds}s.`,
        code: 'RATE_LIMITED',
      });
    }

    if (!email || !password) {
      return res.status(400).json({ error: 'Email and password are required.', code: 'VALIDATION_FAILED' });
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'Password exceeds maximum allowed length.', code: 'PASSWORD_TOO_LONG' });
    }

    const userRes = await db.query<{
      id: string;
      tenant_id: string;
      email: string;
      password_hash: string;
      name: string;
      role: string;
      status: string;
      phone: string | null;
      mfa_enabled: boolean;
      failed_login_count: number;
      locked_until: string | null;
    }>(
      `SELECT id, tenant_id, email, password_hash, name, role, status, phone, mfa_enabled, failed_login_count, locked_until::text
       FROM taxguard_identities
       WHERE LOWER(email) = $1
       LIMIT 1`,
      [email],
    );

    if (userRes.rows.length === 0) {
      verifyPassword(password, UNKNOWN_ACCOUNT_HASH);
      await recordSecurityEvent(db, {
        tenantId: DEFAULT_TENANT_ID,
        eventType: 'LOGIN_FAILED_UNKNOWN_EMAIL',
        severity: 'LOW',
        details: { emailHash: sha256Hex(email).slice(0, 12), ip: sha256Hex(clientIp).slice(0, 12) },
      });
      return res.status(401).json({ error: 'Invalid email or password.', code: 'INVALID_CREDENTIALS' });
    }

    const ident = userRes.rows[0];
    if (ident.locked_until && Date.parse(ident.locked_until) > Date.now()) {
      return res.status(423).json({ error: 'Account temporarily locked due to repeated failed attempts.', code: 'ACCOUNT_LOCKED' });
    }

    if (!verifyPassword(password, ident.password_hash)) {
      const counted = await db.query<{ failed_login_count: number }>(
        `UPDATE taxguard_identities SET failed_login_count = failed_login_count + 1,
           locked_until = CASE WHEN failed_login_count + 1 >= 5 THEN NOW() + interval '15 minutes' ELSE NULL END
         WHERE id = $1 RETURNING failed_login_count`,
        [ident.id],
      );
      const nextCount = counted.rows[0].failed_login_count;
      await recordSecurityEvent(db, {
        tenantId: ident.tenant_id,
        eventType: 'LOGIN_FAILED_BAD_PASSWORD',
        severity: nextCount >= 5 ? 'HIGH' : 'LOW',
        actorUid: ident.id,
        details: { attempts: nextCount },
      });
      return res.status(401).json({ error: 'Invalid email or password.', code: 'INVALID_CREDENTIALS' });
    }

    if (ident.status !== 'active') {
      return res.status(403).json({ error: 'Account is suspended or disabled.', code: 'ACCOUNT_DISABLED' });
    }

    // Reset failed counter and issue durable PostgreSQL session via mandatory RPC
    await db.query(`UPDATE taxguard_identities SET failed_login_count = 0, locked_until = NULL WHERE id = $1`, [ident.id]);

    const sessionId = newId('sess');
    const { rawToken, tokenHash } = generateSessionToken();
    const { session, onboardingStatus } = await db.withTransaction(async (tx) => {
      const rpcRes = await tx.query<{
        session_id: string;
        tenant_id: string;
        role: string;
        client_id: string | null;
        idle_expires_at: string;
        absolute_expires_at: string;
      }>(
        `SELECT session_id, tenant_id, role, client_id, idle_expires_at::text, absolute_expires_at::text
         FROM taxguard_create_session($1, $2, $3, 30, 480, $4, $5)`,
        [sessionId, tokenHash, ident.id, sha256Hex(clientIp).slice(0, 16), sanitizeText(req.headers['user-agent'], 200)],
      );

      const session = rpcRes.rows[0];
      let onboardingStatus = 'COMPLETED';
      if (session.client_id) {
        const cli = await tx.query<{ onboarding_status: string }>(
          `SELECT onboarding_status FROM taxguard_clients WHERE client_id = $1`,
          [session.client_id],
        );
        onboardingStatus = cli.rows[0]?.onboarding_status || 'DRAFT';
      }

      await appendAuditLog(tx, {
        tenantId: ident.tenant_id,
        category: 'AUTH',
        action: 'SESSION_CREATED',
        actorUid: ident.id,
        actorRole: ident.role,
        clientId: session.client_id,
        targetId: session.session_id,
        details: { idleExpiresAt: session.idle_expires_at },
      });
      return { session, onboardingStatus };
    });

    return res.json({
      token: rawToken,
      sessionId: session.session_id,
      idleExpiresAt: session.idle_expires_at,
      absoluteExpiresAt: session.absolute_expires_at,
      user: {
        id: ident.id,
        name: ident.name,
        email: ident.email,
        role: ident.role,
        status: ident.status,
        clientId: session.client_id ?? undefined,
        tenantId: ident.tenant_id,
        phone: ident.phone ?? undefined,
        onboardingStatus,
        mfaEnabled: ident.mfa_enabled,
      },
    });
  });

  router.post('/register', async (req, res) => {
    if (unavailableInProduction()) return res.status(410).json(PRODUCTION_REFUSAL);
    const email = sanitizeText(req.body?.email, 254).toLowerCase();
    const name =
      sanitizeText(req.body?.name, 160) ||
      `${sanitizeText(req.body?.firstName, 80)} ${sanitizeText(req.body?.lastName, 80)}`.trim() ||
      'New Client';
    const password = String(req.body?.password || '');
    const phone = sanitizeText(req.body?.phone, 32) || null;
    const taxpayerType = sanitizeText(req.body?.taxpayerType || req.body?.category || 'INDIVIDUAL', 40).toUpperCase();
    // A new client starts with the year now being filed unless they name another.
    const taxYear = req.body?.taxYear === undefined ? new Date().getUTCFullYear() - 1 : taxYearFrom(req.body.taxYear);

    const rl = checkRateLimit(`register:${req.ip || 'unknown'}`, 8, 60_000);
    if (!rl.allowed) {
      return res.status(429).json({ error: 'Registration rate limit reached.', code: 'RATE_LIMITED' });
    }

    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return res.status(400).json({ error: 'Enter a valid email address.', code: 'VALIDATION_FAILED' });
    }
    if (password.length < getEffectiveMinPasswordLength('legacy_register')) {
      return res.status(400).json({ error: 'Password must be at least 8 characters.', code: 'WEAK_PASSWORD' });
    }
    if (password.length > MAX_PASSWORD_LENGTH) {
      return res.status(400).json({ error: 'Password exceeds maximum allowed length.', code: 'PASSWORD_TOO_LONG' });
    }

    const passwordHash = hashPassword(password);

    try {
      const result = await db.withTransaction(async (tx) => {
        const reg = await tx.query<{
          identity_id: string;
          client_id: string;
          engagement_id: string;
          case_id: string;
          tax_year: number;
        }>(
          `SELECT * FROM taxguard_register_client_with_onboarding($1, $2, $3, $4, $5, $6, $7, '2026-01')`,
          [DEFAULT_TENANT_ID, email, passwordHash, name, phone, taxpayerType, taxYear],
        );
        const row = reg.rows[0];

        // Provision starter Chart of Accounts for newly registered client
        const starterCoa = [
          ['1000', 'Operating Checking', 'ASSET', 'DEBIT'],
          ['1200', 'Accounts Receivable', 'ASSET', 'DEBIT'],
          ['2000', 'Accounts Payable', 'LIABILITY', 'CREDIT'],
          ['3000', 'Owner Equity', 'EQUITY', 'CREDIT'],
          ['4000', 'Gross Revenue', 'REVENUE', 'CREDIT'],
          ['6000', 'Operating Expenses', 'EXPENSE', 'DEBIT'],
        ] as const;
        for (const [code, acctName, acctType, norm] of starterCoa) {
          await tx.query(
            `INSERT INTO taxguard_coa_accounts (account_id, tenant_id, client_id, account_code, account_name, account_type, normal_balance)
             VALUES ($1, $2, $3, $4, $5, $6, $7)`,
            [newId('coa'), DEFAULT_TENANT_ID, row.client_id, code, acctName, acctType, norm],
          );
        }

        const sessionId = newId('sess');
        const { rawToken, tokenHash } = generateSessionToken();
        const sess = await tx.query<{ idle_expires_at: string; absolute_expires_at: string }>(
          `SELECT idle_expires_at::text, absolute_expires_at::text
           FROM taxguard_create_session($1, $2, $3, 30, 480, $4, $5)`,
          [sessionId, tokenHash, row.identity_id, sha256Hex(req.ip || 'unknown').slice(0, 16), sanitizeText(req.headers['user-agent'], 200)],
        );

        await appendAuditLog(tx, {
          tenantId: DEFAULT_TENANT_ID,
          category: 'AUTH',
          action: 'CLIENT_REGISTERED_VIA_RPC',
          actorUid: row.identity_id,
          actorRole: 'client',
          clientId: row.client_id,
          caseId: row.case_id,
          details: { engagementId: row.engagement_id, taxYear: row.tax_year },
        });

        return { row, rawToken, sessionId, sess: sess.rows[0] };
      });

      return res.status(201).json({
        token: result.rawToken,
        sessionId: result.sessionId,
        idleExpiresAt: result.sess.idle_expires_at,
        absoluteExpiresAt: result.sess.absolute_expires_at,
        requiresVerification: false,
        user: {
          id: result.row.identity_id,
          name,
          email,
          role: 'client',
          status: 'active',
          clientId: result.row.client_id,
          tenantId: DEFAULT_TENANT_ID,
          phone: phone ?? undefined,
          onboardingStatus: 'DRAFT',
          mfaEnabled: false,
        },
      });
    } catch (err: any) {
      if (String(err?.message || '').includes('EMAIL_IN_USE')) {
        return res.status(409).json({ error: 'An account with this email already exists.', code: 'EMAIL_IN_USE' });
      }
      throw err;
    }
  });

  router.post('/logout', async (req, res) => {
    const auth = await authenticateRequest(db, req);
    if (auth.ok) {
      await db.withTransaction(async (tx) => {
        await tx.query(`SELECT * FROM taxguard_revoke_session($1, 'USER_LOGOUT')`, [auth.auth.sessionId]);
        await appendAuditLog(tx, {
          tenantId: auth.auth.tenantId,
          category: 'SESSION',
          action: 'SESSION_REVOKED',
          actorUid: auth.auth.identityId,
          actorRole: auth.auth.role,
          clientId: auth.auth.clientId,
          targetId: auth.auth.sessionId,
        });
      });
    }
    return res.json({ success: true });
  });

  router.get('/session', requireAuth(db), async (req, res) => {
    const auth = req.postgresAuth!;
    let onboardingStatus = 'COMPLETED';
    if (auth.clientId) {
      const cli = await db.query<{ onboarding_status: string }>(
        `SELECT onboarding_status FROM taxguard_clients WHERE client_id = $1`,
        [auth.clientId],
      );
      onboardingStatus = cli.rows[0]?.onboarding_status || 'DRAFT';
    }
    res.json({
      authenticated: true,
      sessionId: auth.sessionId,
      idleExpiresAt: auth.idleExpiresAt,
      absoluteExpiresAt: auth.absoluteExpiresAt,
      user: {
        id: auth.identityId,
        name: auth.name,
        email: auth.email,
        role: auth.role,
        status: 'active',
        clientId: auth.clientId ?? undefined,
        tenantId: auth.tenantId,
        onboardingStatus,
      },
    });
  });

  return router;
}
