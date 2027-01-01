import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { findSensitive } from '../server/ai/sensitiveContent';
import { toCents } from '../server/accounting/ledgerService';
import { MAX_PASSWORD_LENGTH } from '../server/security/authSecurity';
import { createSession, hashPassword as pbkdf2Hash, verifyPassword as pbkdf2Verify } from '../server/auth';
import { hashPasswordScrypt, verifyPasswordScrypt } from '../server/middleware/auth';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { centsOf } from '../components/workspace/CaseFollowUpPanel';
import { globalPracticeAnalyticsService } from '../server/taxguard/operations/practiceAnalytics.service';
import { globalPracticeTaskService } from '../server/taxguard/operations/practiceTask.service';
import { db as inMemoryDb } from '../server/db';
import { stageTwoThreeRouter } from '../server/routes/stage-two-three.routes';
import { createCasesRouter } from '../server/routes/cases.routes';
import {
  ACTIVE_MIN_PASSWORD_LENGTH,
  PROPOSED_MIN_PASSWORD_LENGTH,
  UNIFIED_MIN_POLICY_APPROVED,
  getEffectiveMinPasswordLength,
  validatePasswordPolicy,
} from '../server/security/passwordPolicy';
import express from 'express';

let pg: DbClient;
let server: http.Server;
let baseUrl = '';
const tokens: Record<string, string> = {};

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  expect(res.status).toBe(200);
  return body.token;
}

function authHeaders(token: string) {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json' };
}

beforeAll(async () => {
  pg = await createPgAdapter({ databaseUrl: '', pgliteDir: 'memory://' });
  await ensureSchema(pg);
  await seedDatabase(pg);
  const app = createTaxGuardApp(pg);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;

  tokens.admin = await login('admin@destriatax.com', 'DemoAdminPassword123!');
  tokens.accountant = await login('staff@destriatax.com', 'DemoStaffPassword123!');

  await pg.query(
    `INSERT INTO taxguard_comm_threads (thread_id, tenant_id, client_id, subject, status)
     VALUES ('thr_ag4_1', 'tenant_destria_default', 'CLIENT-1001', 'AG4 status check', 'OPEN')`,
  );
}, 60_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await pg.close();
});

describe('Antigravity 4.0 — Claude correction verifications & expanded repairs', () => {
  it('AG-D003 correction: does not flag UUIDs or non-ISO country prefixes as IBAN while catching real IBANs', () => {
    // Valid UUIDs and hyphenated internal IDs must NOT trigger BANK_ACCOUNT.
    expect(findSensitive({ id: '550e8400-e29b-41d4-a716-446655440000' })).toBeNull();
    expect(findSensitive({ ref: 'ZZ89-3704-0044-0532-0130-00' })).toBeNull();
    expect(findSensitive({ ref: 'QQ12 3456 7890 1234 5678 90' })).toBeNull();
    // Construct a UUID-shaped string whose segments would pass mod-97 if country weren't checked
    expect(findSensitive({ id: 'ab82-west-1234-5698-7654-32' })).toBeNull();
    // Valid ISO-3166 IBANs (lowercase/hyphenated/spaced) MUST still be detected.
    expect(findSensitive({ note: 'DE89 3704 0044 0532 0130 00' })).toBe('BANK_ACCOUNT');
    expect(findSensitive({ note: 'de89-3704-0044-0532-0130-00' })).toBe('BANK_ACCOUNT');
    expect(findSensitive({ note: 'GB82 WEST 1234 5698 7654 32' })).toBe('BANK_ACCOUNT');
  });

  it('AG-D005 correction: accepts ACTIVE and RESOLVED thread statuses and reports full allowed set on invalid status', async () => {
    for (const status of ['ACTIVE', 'RESOLVED', 'OPEN', 'CLOSED', 'ARCHIVED']) {
      const res = await fetch(`${baseUrl}/api/communications/clients/CLIENT-1001/threads/thr_ag4_1/status`, {
        method: 'POST',
        headers: authHeaders(tokens.admin),
        body: JSON.stringify({ status }),
      });
      expect(res.status).toBe(200);
      const row = await pg.query<{ status: string }>('SELECT status FROM taxguard_comm_threads WHERE thread_id = $1', ['thr_ag4_1']);
      expect(row.rows[0].status).toBe(status);
    }

    const bad = await fetch(`${baseUrl}/api/communications/clients/CLIENT-1001/threads/thr_ag4_1/status`, {
      method: 'POST',
      headers: authHeaders(tokens.admin),
      body: JSON.stringify({ status: 'UNKNOWN_STATE' }),
    });
    expect(bad.status).toBe(400);
    const body = await bad.json();
    expect(body.code).toBe('INVALID_THREAD_STATUS');
    expect(body.error).toContain('ACTIVE');
    expect(body.error).toContain('RESOLVED');
  });

  it('AG-D004 correction: POST /api/auth/login rejects oversized password with 400 PASSWORD_TOO_LONG without lockout', async () => {
    const huge = 'X'.repeat(MAX_PASSWORD_LENGTH + 1);
    const res = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@destriatax.com', password: huge }),
    });
    expect(res.status).toBe(400);
    expect((await res.json()).code).toBe('PASSWORD_TOO_LONG');

    // Subsequent valid login must still succeed immediately (not locked out).
    const okRes = await fetch(`${baseUrl}/api/auth/login`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'admin@destriatax.com', password: 'DemoAdminPassword123!' }),
    });
    expect(okRes.status).toBe(200);
  });

  it('AG-D006 correction: toCents throws structured 400 INVALID_MONETARY_AMOUNT error', () => {
    for (const bad of ['', '   ', 'abc', NaN, Infinity, 1e20, null as any, undefined as any]) {
      let caught: any;
      try {
        toCents(bad);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeDefined();
      expect(caught.code).toBe('INVALID_MONETARY_AMOUNT');
      expect(caught.status).toBe(400);
    }
  });

  it('AG-D005 correction: GET /api/jobs caps limit > 100 to 100 instead of returning 400', async () => {
    const capped = await fetch(`${baseUrl}/api/jobs?limit=200`, { headers: authHeaders(tokens.admin) });
    expect(capped.status).toBe(200);
    const body = await capped.json();
    expect(Array.isArray(body.jobs)).toBe(true);
    expect(body.jobs.length).toBeLessThanOrEqual(100);

    expect((await fetch(`${baseUrl}/api/jobs?limit=0`, { headers: authHeaders(tokens.admin) })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/jobs?limit=-5`, { headers: authHeaders(tokens.admin) })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/jobs?limit=abc`, { headers: authHeaders(tokens.admin) })).status).toBe(400);
  });

  it('AG-D012: enforces MAX_PASSWORD_LENGTH in PBKDF2 and scrypt password helpers', () => {
    const huge = 'Z'.repeat(MAX_PASSWORD_LENGTH + 1);
    const pbkdf2Valid = pbkdf2Hash('ValidPass123!');
    expect(() => pbkdf2Hash(huge)).toThrow('Password exceeds maximum allowed length.');
    expect(pbkdf2Verify(huge, pbkdf2Valid)).toBe(false);

    const scryptValid = hashPasswordScrypt('ValidPass123!');
    expect(() => hashPasswordScrypt(huge)).toThrow('Password exceeds maximum allowed length.');
    expect(verifyPasswordScrypt(huge, scryptValid)).toBe(false);
  });

  it('AG-D013: LiveWorkflowRepository.getOrCreateCase re-reads persisted row on conflict', async () => {
    const repo = new LiveWorkflowRepository(pg);
    const first = await repo.getOrCreateCase('tenant_destria_default', 'CLIENT-1001', 2024);
    await pg.query(
      `UPDATE taxguard_workflow_cases
       SET active_stage = 3,
           case_status = 'ON_HOLD',
           questionnaire_answers = '{"source":"persisted"}'::jsonb,
           questionnaire_version = 4,
           row_version = 7
       WHERE case_id = $1`,
      [first.caseId],
    );
    const reread = await repo.getOrCreateCase('tenant_destria_default', 'CLIENT-1001', 2024);
    expect(reread.caseId).toBe(first.caseId);
    expect(reread.activeStage).toBe(3);
    expect(reread.caseStatus).toBe('ON_HOLD');
    expect(reread.questionnaireAnswers).toEqual({ source: 'persisted' });
    expect(reread.questionnaireVersion).toBe(4);
    expect(reread.rowVersion).toBe(7);
  });

  it('AG-D015: CaseFollowUpPanel centsOf rejects malformed commas and unsafe values', () => {
    expect(centsOf('')).toBeNull();
    expect(centsOf('   ')).toBeNull();
    expect(centsOf('0')).toBe(0);
    expect(centsOf('1234.50')).toBe(123450);
    expect(centsOf('1,234.50')).toBe(123450);
    expect(centsOf('12,345,678.9')).toBe(1234567890);
    expect(centsOf('1,2,3')).toBeUndefined();
    expect(centsOf('12,34.50')).toBeUndefined();
    expect(centsOf('1,000,000,000,000')).toBeUndefined();
    expect(centsOf('12.345')).toBeUndefined();
    expect(centsOf('-5.00')).toBeUndefined();
    expect(centsOf('abc')).toBeUndefined();
  });

  it('AG-D016: cases.routes rejects float, NaN, and unsafe integer query params', async () => {
    let seenArgs: any = null;
    const app = express();
    app.use('/api/cases', createCasesRouter({
      authenticate: (req, _res, next) => {
        (req as any).user = { id: 'u1', tenantId: 't1', role: 'admin', status: 'active' };
        next();
      },
      store: () => ({
        queue: async (_t: string, _u: string, q: any) => {
          seenArgs = q;
          return { items: [] };
        },
      } as any),
    }));
    const s = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => s.once('listening', r));
    const port = (s.address() as { port: number }).port;
    try {
      const res = await fetch(`http://127.0.0.1:${port}/api/cases?stage=2.5&taxYear=99999999999999999999&limit=50`);
      expect(res.status).toBe(200);
      expect(seenArgs.stage).toBeUndefined();
      expect(seenArgs.taxYear).toBeUndefined();
      expect(seenArgs.limit).toBe(50);
    } finally {
      await new Promise<void>((r) => s.close(() => r()));
    }
  });

  it('AG-D018: stage-two-three /accountant/review-action rejects invalid expectedVersion with 400', async () => {
    const adminId = 'usr_ag4_stage2_admin';
    inMemoryDb.users.set(adminId, {
      id: adminId,
      email: 'ag4-admin@example.test',
      name: 'AG4 Admin',
      role: 'admin',
      tenantId: 'tenant_destria_default',
      status: 'active',
    } as any);
    const adminToken = createSession(adminId, 'admin', true);
    const app = express();
    app.use(express.json());
    app.use('/api', stageTwoThreeRouter);
    const s = app.listen(0, '127.0.0.1');
    await new Promise<void>((r) => s.once('listening', r));
    const port = (s.address() as { port: number }).port;
    try {
      for (const expectedVersion of [-1, 1.5, 'abc', null, '2.5']) {
        const res = await fetch(`http://127.0.0.1:${port}/api/accountant/review-action`, {
          method: 'POST',
          headers: { 'content-type': 'application/json', authorization: `Bearer ${adminToken}` },
          body: JSON.stringify({ documentId: 'doc_any', expectedVersion, action: 'APPROVE' }),
        });
        expect(res.status).toBe(400);
        expect((await res.json()).code).toBe('INVALID_EXPECTED_VERSION');
      }
    } finally {
      inMemoryDb.users.delete(adminId);
      await new Promise<void>((r) => s.close(() => r()));
    }
  });

  it('AG-D019: PracticeAnalyticsService isolates clients by tenantId', () => {
    const foreignId = 'usr_ag4_foreign_tenant_client';
    inMemoryDb.users.set(foreignId, {
      id: foreignId,
      email: 'foreign@other-tenant.test',
      name: 'Foreign Secret Client',
      role: 'client',
      tenantId: 'tenant_other_secret',
      clientId: 'cli_foreign_secret',
      onboardingStatus: 'COMPLETED',
    } as any);
    try {
      const analytics = globalPracticeAnalyticsService.getPracticeAnalytics('tenant_destria_default');
      const expectedLocalClients = Array.from(inMemoryDb.users.values()).filter(
        (u) => u.role === 'client' && u.tenantId === 'tenant_destria_default',
      ).length;
      expect(analytics.activeClientsCount).toBe(expectedLocalClients);

      const cmd = globalPracticeAnalyticsService.getCaseCommandCenter('tenant_destria_default', 'cli_foreign_secret');
      expect(cmd.clientName).not.toBe('Foreign Secret Client');
      expect(globalPracticeTaskService.queryTasks({ tenantId: 'tenant_destria_default', limit: Number.MAX_SAFE_INTEGER }).tasks).toBeDefined();
    } finally {
      inMemoryDb.users.delete(foreignId);
    }
  });

  it('AG-D014: centralized passwordPolicy preserves existing minimums until owner approval and enforces MAX_PASSWORD_LENGTH', () => {
    expect(UNIFIED_MIN_POLICY_APPROVED).toBe(false);
    expect(PROPOSED_MIN_PASSWORD_LENGTH).toBe(12);
    expect(getEffectiveMinPasswordLength('legacy_register')).toBe(8);
    expect(getEffectiveMinPasswordLength('legacy_change_password')).toBe(8);
    expect(getEffectiveMinPasswordLength('legacy_reset_password')).toBe(8);
    expect(getEffectiveMinPasswordLength('client_registration')).toBe(12);
    expect(getEffectiveMinPasswordLength('staff_invitation_accept')).toBe(12);
    expect(getEffectiveMinPasswordLength('local_password_recovery')).toBe(12);
    expect(ACTIVE_MIN_PASSWORD_LENGTH.legacy_register).toBe(8);

    const huge = 'P'.repeat(MAX_PASSWORD_LENGTH + 1);
    for (const route of Object.keys(ACTIVE_MIN_PASSWORD_LENGTH) as Array<keyof typeof ACTIVE_MIN_PASSWORD_LENGTH>) {
      expect(validatePasswordPolicy(huge, route)).toMatchObject({ ok: false, code: 'PASSWORD_TOO_LONG' });
    }
    expect(validatePasswordPolicy('Short1!a', 'legacy_register')).toEqual({ ok: true });
    expect(validatePasswordPolicy('Short1!a', 'client_registration', { requireComplexity: true })).toMatchObject({ ok: false, code: 'PASSWORD_TOO_SHORT' });
    expect(validatePasswordPolicy('alllowercase12', 'client_registration', { requireComplexity: true })).toMatchObject({ ok: false, code: 'PASSWORD_COMPLEXITY_FAILED' });
    expect(validatePasswordPolicy('StrongPass123', 'client_registration', { requireComplexity: true })).toEqual({ ok: true });
  });
});
