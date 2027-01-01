import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { findSensitive } from '../server/ai/sensitiveContent';
import { MAX_PASSWORD_LENGTH, hashPassword, verifyPassword } from '../server/security/authSecurity';
import { hashPassword as hashPasswordPbkdf2, verifyPassword as verifyPasswordPbkdf2 } from '../server/auth';
import { hashPasswordScrypt, verifyPasswordScrypt } from '../server/middleware/auth';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { toCents } from '../server/accounting/ledgerService';
import { withReadTimeLimit } from '../utils/readTimeLimit';
import { authenticateRequest } from '../server/middleware/authMiddleware';

let db: DbClient;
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

function authHeaders(token: string, extra: Record<string, string> = {}) {
  return { authorization: `Bearer ${token}`, 'content-type': 'application/json', ...extra };
}

beforeAll(async () => {
  db = await createPgAdapter({ databaseUrl: '', pgliteDir: 'memory://' });
  await ensureSchema(db);
  await seedDatabase(db);
  const app = createTaxGuardApp(db);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((resolve) => server.once('listening', resolve));
  const addr = server.address() as { port: number };
  baseUrl = `http://127.0.0.1:${addr.port}`;

  tokens.admin = await login('admin@destriatax.com', 'DemoAdminPassword123!');
  tokens.accountant = await login('staff@destriatax.com', 'DemoStaffPassword123!');
  tokens.reviewer = await login('reviewer@destriatax.com', 'DemoReviewerPassword123!');
  tokens.client = await login('client@destriatax.com', 'DemoClientPassword123!');

  // Seed a second client NOT assigned to the default accountant, plus an AI decision on it.
  await db.query(
    `INSERT INTO taxguard_clients (client_id, tenant_id, legal_name, email, taxpayer_type, onboarding_status)
     VALUES ('cli_unassigned_audit', 'tenant_destria_default', 'Hidden Unassigned Client LLC', 'hidden@example.test', 'ENTITY', 'SUBMITTED')`,
  );
  await db.query(
    `INSERT INTO taxguard_onboarding_dossiers (client_id, tenant_id, status, revision, fields_json)
     VALUES ('cli_unassigned_audit', 'tenant_destria_default', 'SUBMITTED', 1, '{}'::jsonb)`,
  );
  await db.query(
    `INSERT INTO taxguard_ai_executions (execution_id, tenant_id, client_id, tax_case_id, tax_year, agent_id, workflow_stage, idempotency_key, input_sanitized_hash, model_id, prompt_version, status, advisory_json)
     VALUES ('exec_hidden_1', 'tenant_destria_default', 'cli_unassigned_audit', 'case_hidden_1', 2025, 'A00', 1, 'req_hidden_1', 'hash_hidden_1', 'local', '1', 'REVIEW_REQUIRED', '{}'::jsonb)`,
  );
  await db.query(
    `INSERT INTO taxguard_ai_decisions (decision_id, execution_id, tenant_id, agent_id, tax_case_id, action_state, outcome, reason_code, actor_uid)
     VALUES ('dec_hidden_1', 'exec_hidden_1', 'tenant_destria_default', 'A00', 'case_hidden_1', 'ADVISORY_ONLY', 'APPROVED', 'OK', 'usr-admin-01')`,
  );
}, 60_000);

afterAll(async () => {
  await new Promise<void>((resolve) => server.close(() => resolve()));
  await db.close();
});

describe('Antigravity Audit & Repair (D122–D132)', () => {
  it('D122: scopes /onboarding/queue and /stage-one/queue to assigned clients for non-firm-wide staff', async () => {
    const acctRes = await fetch(`${baseUrl}/api/onboarding/queue`, { headers: authHeaders(tokens.accountant) });
    expect(acctRes.status).toBe(200);
    const acctBody = await acctRes.json();
    expect(acctBody.items.some((i: any) => i.clientId === 'cli_unassigned_audit')).toBe(false);

    const adminRes = await fetch(`${baseUrl}/api/stage-one/queue`, { headers: authHeaders(tokens.admin) });
    expect(adminRes.status).toBe(200);
    const adminBody = await adminRes.json();
    expect(adminBody.items.some((i: any) => i.clientId === 'cli_unassigned_audit')).toBe(true);
  });

  it('D123: scopes AI control-center decisions to assigned clients and restricts security-events to admins', async () => {
    const acctDec = await fetch(`${baseUrl}/api/ai-governance/control-center?view=decisions`, { headers: authHeaders(tokens.accountant) });
    expect(acctDec.status).toBe(200);
    const decBody = await acctDec.json();
    expect(decBody.items.some((i: any) => i.id === 'dec_hidden_1')).toBe(false);

    const adminDec = await fetch(`${baseUrl}/api/ai-governance/control-center?view=decisions`, { headers: authHeaders(tokens.admin) });
    expect(adminDec.status).toBe(200);
    const adminDecBody = await adminDec.json();
    expect(adminDecBody.items.some((i: any) => i.id === 'dec_hidden_1')).toBe(true);

    const acctSec = await fetch(`${baseUrl}/api/ai-governance/control-center?view=security-events`, { headers: authHeaders(tokens.accountant) });
    expect(acctSec.status).toBe(403);
    expect((await acctSec.json()).code).toBe('AUDIT_ADMIN_REQUIRED');

    const adminSec = await fetch(`${baseUrl}/api/ai-governance/control-center?view=security-events`, { headers: authHeaders(tokens.admin) });
    expect(adminSec.status).toBe(200);
  });

  it('D124: catches lowercase/hyphenated IBANs, alphabetic secrets, and 13-14 digit numeric card numbers', () => {
    expect(findSensitive({ note: 'de89 3704 0044 0532 0130 00' })).toBe('BANK_ACCOUNT');
    expect(findSensitive({ note: 'DE89-3704-0044-0532-0130-00' })).toBe('BANK_ACCOUNT');
    expect(findSensitive({ note: 'password=correct-horse-battery-staple' })).toBe('CREDENTIAL');
    expect(findSensitive({ note: 'client_secret=superSecretTokenValue' })).toBe('CREDENTIAL');
    expect(findSensitive({ note: 'api_key:abcdefghijklmnop' })).toBe('CREDENTIAL');
    expect(findSensitive({ card: 4000000000006 })).toBe('PAYMENT_CARD');
    // Ordinary prose remains accepted
    expect(findSensitive({ note: 'the password is incorrect' })).toBeNull();
    expect(findSensitive({ note: 'GB12 ABCD 1234 5678 9012' })).toBeNull();
  });

  it('D125: rejects oversized passwords before running scrypt', async () => {
    const huge = 'A'.repeat(MAX_PASSWORD_LENGTH + 1);
    expect(() => hashPassword(huge)).toThrow('Password exceeds maximum allowed length.');
    expect(verifyPassword(huge, hashPassword('ValidPass123!'))).toBe(false);

    const regRes = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ email: 'hugepw@example.test', password: huge, name: 'Huge Pw' }),
    });
    expect(regRes.status).toBe(400);
    expect((await regRes.json()).code).toBe('PASSWORD_TOO_LONG');
  });

  it('D126: validates caseBase tenantId/taxYear, vault numeric queries, thread status, and upload filenames', async () => {
    const tenantMismatch = await fetch(`${baseUrl}/api/case-authority/tenantOther/CLIENT-1001/eng_2025/cases/2025/records`, {
      headers: authHeaders(tokens.admin),
    });
    expect(tenantMismatch.status).toBe(403);
    expect((await tenantMismatch.json()).code).toBe('CROSS_TENANT_DENIED');

    const badYear = await fetch(`${baseUrl}/api/case-authority/tenant_destria_default/CLIENT-1001/eng_2025/cases/notayear/records`, {
      headers: authHeaders(tokens.admin),
    });
    expect(badYear.status).toBe(400);
    expect((await badYear.json()).code).toBe('INVALID_TAX_YEAR');

    expect((await fetch(`${baseUrl}/api/documents?taxYear=abc`, { headers: authHeaders(tokens.client) })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/documents/doc_missing?version=abc`, { headers: authHeaders(tokens.client) })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/jobs?limit=-5`, { headers: authHeaders(tokens.admin) })).status).toBe(400);
    expect((await fetch(`${baseUrl}/api/jobs?offset=abc`, { headers: authHeaders(tokens.admin) })).status).toBe(400);

    const badThreadStatus = await fetch(`${baseUrl}/api/communications/clients/cli_unassigned_audit/threads/thr_missing/status`, {
      method: 'POST',
      headers: authHeaders(tokens.admin),
      body: JSON.stringify({ status: 'ARBITRARY_BOGUS_STATE' }),
    });
    expect(badThreadStatus.status).toBe(400);
    expect((await badThreadStatus.json()).code).toBe('INVALID_THREAD_STATUS');

    // Path traversal filename is stripped before storage_key creation
    const pdfBytes = Buffer.from('%PDF-1.4\n% synthetic\n').toString('base64');
    const upRes = await fetch(`${baseUrl}/api/vault/clients/cli_unassigned_audit/upload`, {
      method: 'POST',
      headers: authHeaders(tokens.admin),
      body: JSON.stringify({
        fileName: '../../etc/passwd.pdf',
        mimeType: 'application/pdf',
        taxYear: 2025,
        category: 'income',
        contentBase64: pdfBytes,
      }),
    });
    expect(upRes.status).toBe(201);
    const upBody = await upRes.json();
    expect(upBody.fileName).not.toContain('..');
    expect(upBody.fileName).not.toContain('/');
    const docRow = await db.query<{ storage_key: string }>('SELECT storage_key FROM taxguard_documents WHERE document_id = $1', [upBody.documentId]);
    expect(docRow.rows[0].storage_key).not.toContain('..');
  });

  it('D127: toCents handles exact decimal rounding and rejects blank/invalid values; invoice line rejects qty=0', async () => {
    expect(toCents(1.005)).toBe(101);
    expect(toCents(-1.005)).toBe(-101);
    expect(toCents('19.99')).toBe(1999);
    expect(toCents(0)).toBe(0);
    for (const bad of ['', '   ', null as any, undefined as any, 'abc', NaN, Infinity, -Infinity, 1e20]) {
      expect(() => toCents(bad)).toThrow('INVALID_MONETARY_AMOUNT');
    }

    const invRes = await fetch(`${baseUrl}/api/billing/clients/cli_unassigned_audit/invoices`, {
      method: 'POST',
      headers: authHeaders(tokens.admin),
      body: JSON.stringify({}),
    });
    expect(invRes.status).toBe(201);
    const inv = await invRes.json();
    const cat = await db.query<{ service_code: string }>('SELECT service_code FROM taxguard_billing_catalog LIMIT 1');
    const lineRes = await fetch(`${baseUrl}/api/billing/clients/cli_unassigned_audit/invoices/${inv.invoiceId}/lines`, {
      method: 'POST',
      headers: authHeaders(tokens.admin),
      body: JSON.stringify({ serviceCode: cat.rows[0].service_code, quantity: 0 }),
    });
    expect(lineRes.status).toBe(400);
    expect((await lineRes.json()).code).toBe('INVALID_LINE');

    // D131: Invoice PDF has accurate /Length and xref/startxref
    const pdfRes = await fetch(`${baseUrl}/api/billing/clients/cli_unassigned_audit/invoices/${inv.invoiceId}/pdf`, {
      headers: authHeaders(tokens.admin),
    });
    expect(pdfRes.status).toBe(200);
    const pdf = await pdfRes.text();
    const streamMatch = /\/Length (\d+) >> stream\n([\s\S]*?)\nendstream/.exec(pdf);
    expect(streamMatch).not.toBeNull();
    expect(Number(streamMatch![1])).toBe(Buffer.byteLength(streamMatch![2], 'utf8'));
    expect(pdf).toContain('xref\n0 6\n');
    expect(pdf).toContain('startxref\n');
  });

  it('D128: withReadTimeLimit removes its abort listener from the caller signal after completion', async () => {
    const controller = new AbortController();
    let removed = 0;
    const origRemove = controller.signal.removeEventListener.bind(controller.signal);
    controller.signal.removeEventListener = ((...args: Parameters<AbortSignal['removeEventListener']>) => {
      removed += 1;
      return origRemove(...args);
    }) as typeof controller.signal.removeEventListener;
    const send = withReadTimeLimit(async () => new Response(JSON.stringify({ ok: true }), { headers: { 'content-type': 'application/json' } }));
    const res = await send('http://127.0.0.1/api/ping', { signal: controller.signal });
    expect(res.ok).toBe(true);
    expect(removed).toBe(1);
  });

  it('D129: staff recovery rejects unknown uid with 404 MEMBER_NOT_FOUND', async () => {
    const res = await fetch(`${baseUrl}/api/staff-access/recovery`, {
      method: 'POST',
      headers: authHeaders(tokens.admin),
      body: JSON.stringify({ uid: 'nonexistent-staff-uid', reason: 'Locked out of device' }),
    });
    expect(res.status).toBe(404);
    expect((await res.json()).code).toBe('MEMBER_NOT_FOUND');
  });

  it('D130: disables x-powered-by header and fails closed on invalid session expiry timestamps', async () => {
    const healthRes = await fetch(`${baseUrl}/healthz`);
    expect(healthRes.headers.get('x-powered-by')).toBeNull();

    const fakeDb = {
      query: async () => ({
        rows: [{
          session_id: 's1', identity_id: 'u1', tenant_id: 't1', role: 'client', client_id: 'c1',
          email: 'a@b.test', name: 'A', identity_status: 'active',
          idle_expires_at: 'not-a-date', absolute_expires_at: 'not-a-date', revoked_at: null,
        }],
        rowCount: 1,
      }),
    } as unknown as DbClient;
    const fakeReq = { headers: { authorization: `Bearer ${tokens.client}` } } as any;
    const outcome = await authenticateRequest(fakeDb, fakeReq);
    expect(outcome.ok).toBe(false);
    if (outcome.ok === false) {
      expect(outcome.status).toBe(401);
      expect(outcome.code).toBe('SESSION_INVALID');
    }
  });

  it('D132: authMiddleware strips query strings from security event paths', async () => {
    await db.query(`DELETE FROM taxguard_ai_security_events`);
    const res = await fetch(`${baseUrl}/api/staff-access/directory?secretToken=shouldNotAppear`, {
      headers: authHeaders(tokens.client),
    });
    expect(res.status).toBe(403);
    const events = await db.query<{ details: { path?: string } }>('SELECT details FROM taxguard_ai_security_events');
    expect(events.rows.length).toBeGreaterThan(0);
    for (const row of events.rows) {
      expect(JSON.stringify(row.details)).not.toContain('shouldNotAppear');
    }
  });

  it('AG-D012: enforces MAX_PASSWORD_LENGTH across pbkdf2 (auth.ts) and scrypt (middleware/auth.ts) helpers', () => {
    const huge = 'B'.repeat(MAX_PASSWORD_LENGTH + 1);
    expect(() => hashPasswordPbkdf2(huge)).toThrow('Password exceeds maximum allowed length.');
    expect(verifyPasswordPbkdf2(huge, hashPasswordPbkdf2('ValidPass123!'))).toBe(false);
    expect(() => hashPasswordScrypt(huge)).toThrow('Password exceeds maximum allowed length.');
    expect(verifyPasswordScrypt(huge, hashPasswordScrypt('ValidPass123!'))).toBe(false);
  });

  it('AG-D013: getOrCreateCase re-reads persisted state instead of returning stale defaults on conflict', async () => {
    const repo = new LiveWorkflowRepository(db);
    const created = await repo.getOrCreateCase('tenant_destria_default', 'cli_unassigned_audit', 2025);
    await db.query(`UPDATE taxguard_workflow_cases SET active_stage = 4, row_version = 7 WHERE case_id = $1`, [created.caseId]);
    // Simulate a race where findCase initially returns null while the row already exists at stage 4.
    const origFind = repo.findCase.bind(repo);
    repo.findCase = async () => null;
    try {
      const raced = await repo.getOrCreateCase('tenant_destria_default', 'cli_unassigned_audit', 2025);
      expect(raced.activeStage).toBe(4);
      expect(raced.rowVersion).toBe(7);
    } finally {
      repo.findCase = origFind;
    }
  });
});
