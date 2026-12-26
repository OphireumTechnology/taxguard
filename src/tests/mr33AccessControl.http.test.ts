import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { appendAuditLog } from '../server/audit/auditService';
import { generateSessionToken, hashPassword, newId } from '../server/security/authSecurity';

/** Audit 33.0: authorization, ownership and approval rules of the PostgreSQL application. Synthetic data only. */
const T = DEFAULT_TENANT_ID;
const O = 'tenant_other';
let db: DbClient;
let server: Server;
let base = '';
const tokens: Record<string, string> = {};

async function person(id: string, role: string, tenant = T) {
  await db.query(
    `INSERT INTO taxguard_identities (id, tenant_id, email, password_hash, name, role, status) VALUES ($1,$2,$3,$4,$5,$6,'active')`,
    [id, tenant, `${id}@example.test`, hashPassword('Synthetic-Only-33!'), `Synthetic ${id}`, role]);
}
async function client(id: string, identity: string, tenant = T, staff: [string | null, string | null] = [null, null]) {
  await db.query(
    `INSERT INTO taxguard_clients (client_id, tenant_id, identity_id, legal_name, email, assigned_accountant_uid, assigned_reviewer_uid, onboarding_status)
     VALUES ($1,$2,$3,$4,$5,$6,$7,'APPROVED')`, [id, tenant, identity, `Synthetic ${id}`, `${id}@example.test`, ...staff]);
}
async function session(id: string) {
  const { rawToken, tokenHash } = generateSessionToken();
  await db.query(`SELECT * FROM taxguard_create_session($1, $2, $3, 30, 480, 'x', 'vitest')`, [newId('sess'), tokenHash, id]);
  tokens[id] = rawToken;
}
async function call(who: string, method: string, path: string, body?: unknown, headers: Record<string, string> = {}) {
  const r = await fetch(base + '/api' + path, { method, headers: { Authorization: 'Bearer ' + tokens[who], 'Content-Type': 'application/json', ...headers },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  let json: any = null; try { json = JSON.parse(text); } catch { /* not json */ }
  return { status: r.status, json, text };
}
async function invoice(clientId: string, tenant: string, createdBy: string, status = 'ISSUED', total = '100.00') {
  const id = newId('inv');
  await db.query(
    `INSERT INTO taxguard_invoices (invoice_id, invoice_number, tenant_id, client_id, issue_date, due_date, total, balance_due, status, created_by)
     VALUES ($1,$2,$3,$4,'2026-01-01','2026-01-15',$5,$5,$6,$7)`, [id, 'N-' + id, tenant, clientId, total, status, createdBy]);
  return id;
}
const pdf = () => Buffer.from('%PDF-1.4 synthetic ' + newId('x')).toString('base64');

beforeAll(async () => {
  db = await createPgAdapter({ pgliteDir: 'memory://' });
  await ensureSchema(db);
  await seedDatabase(db);
  await db.query(`INSERT INTO taxguard_tenants (tenant_id, legal_name, status) VALUES ($1,'Synthetic Other Firm','ACTIVE')`, [O]);
  for (const [id, role] of [['acct-a', 'accountant'], ['acct-b', 'accountant'], ['rev-a', 'reviewer'], ['rev-b', 'reviewer'], ['mgr', 'practice_manager'], ['mgr-2', 'practice_manager'], ['adm', 'admin'], ['cli-a', 'client'], ['cli-b', 'client']]) await person(id, role);
  await person('o-adm', 'admin', O); await person('o-cli', 'client', O);
  await client('CA', 'cli-a', T, ['acct-a', 'rev-a']);
  await client('CB', 'cli-b', T, ['acct-b', 'rev-b']);
  await client('CO', 'o-cli', O);
  for (const id of ['acct-a', 'acct-b', 'rev-a', 'rev-b', 'mgr', 'mgr-2', 'adm', 'cli-a', 'cli-b', 'o-adm', 'o-cli']) await session(id);
  server = createTaxGuardApp(db).listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60000);
afterAll(async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); await db.close(); });

describe('client assignment', () => {
  it('a professional reaches only assigned clients; firm-wide roles reach every client of their own firm', async () => {
    expect((await call('acct-a', 'GET', '/vault/clients/CA/documents')).status).toBe(200);
    expect((await call('acct-a', 'GET', '/vault/clients/CB/documents'))).toMatchObject({ status: 403, json: { code: 'CLIENT_NOT_ASSIGNED' } });
    expect((await call('rev-b', 'GET', '/accounting/clients/CA/statements')).status).toBe(403);
    expect((await call('mgr', 'GET', '/vault/clients/CB/documents')).status).toBe(200);
    expect((await call('mgr', 'GET', '/vault/clients/CO/documents')).status).toBe(403);
  });
  it('tenant-wide lists contain only the clients the professional is assigned to', async () => {
    for (const c of ['CA', 'CB']) {
      await db.query(`INSERT INTO taxguard_documents (document_id, tenant_id, client_id, tax_year, category, file_name, mime_type, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
        VALUES ($1,$2,$3,2025,'income','a.pdf','application/pdf','h','k','PENDING_REVIEW','CLEAN','x','client')`, ['list-' + c, T, c]);
      await db.query(`INSERT INTO taxguard_document_requests (request_id, tenant_id, client_id, tax_year, title, category, status) VALUES ($1,$2,$3,2025,'Synthetic item','income','OPEN')`, ['list-req-' + c, T, c]);
      await db.query(`INSERT INTO taxguard_comm_threads (thread_id, tenant_id, client_id, subject, category) VALUES ($1,$2,$3,'Synthetic','GENERAL')`, ['list-thr-' + c, T, c]);
      await db.query(`INSERT INTO taxguard_monitoring_items (item_id, tenant_id, client_id, tax_year, item_type, jurisdiction, title, due_date) VALUES ($1,$2,$3,2025,'NOTICE','IRS','Synthetic','2027-01-01')`, ['list-mon-' + c, T, c]);
      await db.query(`INSERT INTO taxguard_appointments (appointment_id, tenant_id, client_id, service_type_code, title, starts_at, ends_at) VALUES ($1,$2,$3,'x','Synthetic','2027-01-01','2027-01-01')`, ['list-apt-' + c, T, c]);
      await invoice(c, T, 'mgr');
    }
    for (const path of ['/vault/review-queue', '/document-requests/missing', '/communications/inbox', '/monitoring/items', '/scheduling/appointments', '/calendar/appointments', '/billing/invoices', '/billing/aging', '/practice/search?q=synthetic']) {
      const seen = (await call('acct-a', 'GET', path)).text;
      expect(seen, path).toContain('"CA"');
      expect(seen, path).not.toContain('"CB"');
      expect((await call('mgr', 'GET', path)).text, path).toContain('"CB"');
    }
  });
});

describe('cross-client data', () => {
  it('a client sees only their own appointments and cannot book for someone else', async () => {
    const seen = await call('cli-a', 'GET', '/calendar/appointments');
    expect(seen.json.appointments.every((a: any) => a.clientId === 'CA')).toBe(true);
    expect((await call('cli-a', 'POST', '/calendar/book', { clientId: 'CB' })).status).toBe(403);
  });
  it('an invoice is only ever read or changed through the client it belongs to', async () => {
    const foreign = await invoice('CO', O, 'o-adm'); const other = await invoice('CB', T, 'mgr');
    for (const id of [foreign, other]) {
      expect((await call('cli-a', 'GET', `/billing/clients/CA/invoices/${id}/pdf`)).status).toBe(404);
      expect((await call('cli-a', 'POST', `/billing/clients/CA/invoices/${id}/pay-sandbox`, { cardNumber: '4242424242424242', amount: 5 })).status).toBe(404);
      expect((await call('acct-a', 'POST', `/billing/clients/CA/invoices/${id}/payments`, { amount: 5, method: 'CHECK' })).status).toBe(404);
      expect((await call('acct-a', 'POST', `/billing/clients/CA/invoices/${id}/lines`, { serviceCode: 'IND-1040' })).status).toBe(404);
      expect((await call('acct-a', 'POST', `/billing/clients/CA/invoices/${id}/credits`, { amount: 5, reason: 'synthetic reason' })).status).toBe(404);
      expect((await db.query('SELECT amount_paid::text p, balance_due::text b FROM taxguard_invoices WHERE invoice_id=$1', [id])).rows[0]).toEqual({ p: '0.00', b: '100.00' });
    }
  });
  it('an upload cannot take over the document id of another client', async () => {
    await db.query(`INSERT INTO taxguard_documents (document_id, tenant_id, client_id, tax_year, category, file_name, mime_type, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
      VALUES ('victim',$1,'CB',2025,'income','b.pdf','application/pdf','h','k','VERIFIED','CLEAN','x','client')`, [T]);
    const r = await call('cli-a', 'POST', '/vault/clients/CA/upload', { documentId: 'victim', fileName: 'x.pdf', mimeType: 'application/pdf', contentBase64: pdf(), taxYear: 2025 });
    expect(r.status).toBe(404);
    expect((await db.query(`SELECT status, client_id FROM taxguard_documents WHERE document_id='victim'`)).rows).toEqual([{ status: 'VERIFIED', client_id: 'CB' }]);
  });
  it('a conversation is only written through its own client', async () => {
    await db.query(`INSERT INTO taxguard_comm_threads (thread_id, tenant_id, client_id, subject, category, unread) VALUES ('thr-b',$1,'CB','Synthetic','GENERAL',3)`, [T]);
    expect((await call('cli-a', 'POST', '/communications/clients/CA/threads/thr-b/messages', { body: 'injected' })).status).toBe(404);
    expect((await call('cli-a', 'POST', '/communications/clients/CA/threads/thr-b/read')).status).toBe(404);
    expect((await db.query(`SELECT unread, (SELECT count(*)::int FROM taxguard_comm_messages WHERE thread_id='thr-b') n FROM taxguard_comm_threads WHERE thread_id='thr-b'`)).rows[0]).toEqual({ unread: 3, n: 0 });
  });
});

describe('documents fail closed', () => {
  it('review needs an explicit known decision', async () => {
    const up = await call('cli-a', 'POST', '/vault/clients/CA/upload', { fileName: 'x.pdf', mimeType: 'application/pdf', contentBase64: pdf(), taxYear: 2025 });
    expect(up.status).toBe(201);
    for (const decision of [undefined, 'aprove', ''])
      expect((await call('acct-a', 'POST', `/vault/clients/CA/documents/${up.json.documentId}/review`, { version: 1, decision })).status).toBe(400);
    expect((await db.query('SELECT status FROM taxguard_documents WHERE document_id=$1', [up.json.documentId])).rows[0].status).toBe('PENDING_REVIEW');
    expect((await call('acct-a', 'POST', '/vault/clients/CA/extractions/none/verify', {})).status).toBe(400);
  });
  it('refuses an upload without content or whose content is not the declared type', async () => {
    expect((await call('cli-a', 'POST', '/vault/clients/CA/upload', { fileName: 'x.pdf', mimeType: 'application/pdf' })).status).toBe(400);
    const fake = await call('cli-a', 'POST', '/vault/clients/CA/upload', { fileName: 'x.pdf', mimeType: 'application/pdf', contentBase64: Buffer.from('<html><script>1</script>').toString('base64') });
    expect(fake.status).toBe(400);
  });
});

describe('administration', () => {
  it('staff revoke only their own sessions; an administrator only those of the same firm', async () => {
    const sid = async (id: string) => (await db.query<{ session_id: string }>('SELECT session_id FROM taxguard_sessions WHERE identity_id=$1 AND revoked_at IS NULL LIMIT 1', [id])).rows[0]?.session_id;
    expect((await call('acct-a', 'DELETE', '/staff-access/sessions/' + await sid('adm'))).status).toBe(404);
    expect((await call('adm', 'DELETE', '/staff-access/sessions/' + await sid('o-adm'))).status).toBe(404);
    expect(await sid('adm')).toBeTruthy(); expect(await sid('o-adm')).toBeTruthy();
    const seen = (await call('acct-a', 'GET', '/staff-access/sessions')).json.items;
    expect(seen.every((s: any) => s.uid === 'acct-a')).toBe(true);
  });
  it('only a manager assigns cases, only to an active professional of the firm in a distinct role, and it is audited', async () => {
    await call('mgr', 'GET', '/client-dashboard/summary?clientId=CB&taxYear=2025');
    const path = '/practice/cases/case_2025_CB/reassign';
    expect((await call('acct-a', 'POST', path, { reviewerUid: 'acct-a' })).status).toBe(403);
    expect((await call('mgr', 'POST', path, { reviewerUid: 'o-adm' })).status).toBe(400);
    expect((await call('mgr', 'POST', path, { reviewerUid: 'cli-a' })).status).toBe(400);
    expect((await call('mgr', 'POST', path, { reviewerUid: 'acct-b' })).status).toBe(400);
    expect((await call('mgr', 'POST', path, { preparerUid: 'acct-b', reviewerUid: 'rev-b' })).status).toBe(200);
    expect((await call('mgr', 'POST', path, { preparerUid: 'rev-b' })).status).toBe(400);
    expect((await call('mgr', 'POST', '/practice/cases/none/reassign', { preparerUid: 'acct-b' })).status).toBe(404);
    expect((await db.query(`SELECT count(*)::int n FROM taxguard_audit_log WHERE action='CASE_REASSIGNED'`)).rows[0].n).toBe(1);
  });
  it('the control center never reports unmeasured work as verified', async () => {
    const r = await call('adm', 'GET', '/development-control-center');
    expect(r.status).toBe(200);
    expect(r.text).not.toContain('"commitSha":"local-workspace-snapshot"');
    expect(r.text).not.toContain('TECHNICALLY_READY_EXTERNAL_APPROVALS_PENDING');
  });
});

describe('billing controls', () => {
  it('the author of an invoice cannot issue it and states cannot be skipped', async () => {
    const created = await call('mgr', 'POST', '/billing/clients/CA/invoices', {});
    const id = created.json.invoiceId; const path = `/billing/clients/CA/invoices/${id}/transition`;
    expect((await call('mgr-2', 'POST', path, { action: 'approve' })).status).toBe(409);
    await call('mgr', 'POST', `/billing/clients/CA/invoices/${id}/lines`, { serviceCode: 'IND-1040' });
    expect((await call('mgr', 'POST', path, { action: 'submit' })).status).toBe(200);
    expect((await call('mgr', 'POST', path, { action: 'approve' })).status).toBe(403);
    expect((await call('acct-a', 'POST', path, { action: 'approve' })).status).toBe(403);
    expect((await call('mgr', 'POST', `/billing/invoices/${id}/transition`, { action: 'approve' })).status).toBe(403);
    expect((await call('mgr-2', 'POST', path, { action: 'approve' })).json.status).toBe('ISSUED');
    expect((await call('mgr-2', 'POST', path, { action: 'nonsense' })).status).toBe(400);
  });
  it('a credit needs a second person and is applied once', async () => {
    const id = await invoice('CA', T, 'mgr');
    const c = await call('mgr', 'POST', `/billing/clients/CA/invoices/${id}/credits`, { amount: 10, reason: 'synthetic reason' });
    const path = `/billing/clients/CA/credits/${c.json.creditId}/decide`;
    expect((await call('mgr', 'POST', path, { approved: true })).status).toBe(403);
    const both = await Promise.all([call('mgr-2', 'POST', path, { approved: true }), call('rev-a', 'POST', path, { approved: true })]);
    expect(both.map(r => r.status).sort()).toEqual([200, 409]);
    expect((await db.query('SELECT balance_due::text b FROM taxguard_invoices WHERE invoice_id=$1', [id])).rows[0].b).toBe('90.00');
  });
  it('a payment cannot exceed the balance and a repeated key is applied once, only for the same request', async () => {
    const id = await invoice('CA', T, 'mgr'); const path = `/billing/clients/CA/invoices/${id}/payments`;
    expect((await call('mgr', 'POST', path, { amount: 500, method: 'CHECK' })).status).toBe(409);
    const key = { 'Idempotency-Key': 'k-33' };
    const twice = await Promise.all([call('mgr', 'POST', path, { amount: 40, method: 'CHECK' }, key), call('mgr', 'POST', path, { amount: 40, method: 'CHECK' }, key)]);
    expect(twice.filter(r => r.status === 201).length).toBeGreaterThanOrEqual(1);
    expect((await call('mgr', 'POST', path, { amount: 60, method: 'CHECK' }, key)).status).toBe(409);
    expect((await db.query('SELECT amount_paid::text p FROM taxguard_invoices WHERE invoice_id=$1', [id])).rows[0].p).toBe('40.00');
  });
});

describe('AI workforce', () => {
  it('runs only for professionals with access to the client, and shows advisories in the same scope', async () => {
    const scope = { client_id: 'CB', tax_case_id: 'case_2025_CB', tax_year: 2025 };
    expect((await call('acct-a', 'POST', '/ai-workforce/agents/A34/execute', { scope, workflow_stage: 6 })).status).toBe(403);
    expect((await call('cli-b', 'POST', '/ai-workforce/agents/A34/execute', { scope, workflow_stage: 6 })).status).toBe(403);
    expect((await call('acct-b', 'POST', '/ai-workforce/agents/A34/execute', { scope, workflow_stage: 6 })).status).toBe(201);
    expect((await call('acct-a', 'GET', '/ai-workforce/cases/case_2025_CB/advisories')).json.items).toEqual([]);
    expect((await call('acct-b', 'GET', '/ai-workforce/cases/case_2025_CB/advisories')).json.items.length).toBe(1);
  });
  it('concurrent requests with one key create one execution', async () => {
    const body = { request_id: 'same-key', scope: { client_id: 'CB', tax_case_id: 'case_2025_CB', tax_year: 2025 }, workflow_stage: 6 };
    const all = await Promise.all(Array.from({ length: 4 }, () => call('acct-b', 'POST', '/ai-workforce/agents/A34/execute', body)));
    expect(all.map(r => r.status)).toEqual([201, 201, 201, 201]);
    expect(new Set(all.map(r => r.json.executionId)).size).toBe(1);
  });
});

describe('integrity', () => {
  it('the audit chain stays linear under concurrent writers', async () => {
    await Promise.all(Array.from({ length: 12 }, (_, i) => appendAuditLog(db, { tenantId: O, category: 'TEST', action: 'CHAIN_' + i, actorUid: 'x' })));
    const prev = (await db.query<{ prev_hash: string | null }>('SELECT prev_hash FROM taxguard_audit_log WHERE tenant_id=$1', [O])).rows.map(r => r.prev_hash);
    expect(new Set(prev).size).toBe(prev.length);
  });
  it('a journal entry is reversed once, and never into a closed period', async () => {
    const acct = async (code: string) => (await call('acct-a', 'POST', '/accounting/clients/CA/coa', { accountCode: code, accountName: 'Synthetic', accountType: 'ASSET' })).json.accountId;
    const [a, b] = [await acct('9001'), await acct('9002')];
    const post = async (date: string) => (await call('acct-a', 'POST', '/accounting/clients/CA/journal-entries', { taxYear: 2025, entryDate: date, memo: 'Synthetic entry',
      lines: [{ accountId: a, debitAmount: 5, creditAmount: 0 }, { accountId: b, debitAmount: 0, creditAmount: 5 }] })).json.entryId;
    const approve = async (id: string) => {
      expect((await call('acct-a', 'POST', `/accounting/clients/CA/journal-entries/${id}/approve`)).status).toBe(403);
      expect((await call('rev-a', 'POST', `/accounting/clients/CA/journal-entries/${id}/approve`)).json).toMatchObject({ status: 'POSTED' });
      return id;
    };
    const one = await approve(await post('2025-03-01'));
    const both = await Promise.all([1, 2].map(() => call('rev-a', 'POST', `/accounting/clients/CA/journal-entries/${one}/reverse`, { reason: 'synthetic reversal' })));
    expect(both.map(r => r.status).sort()).toEqual([201, 409]);
    const two = await approve(await post('2025-04-01'));
    await db.query(`UPDATE taxguard_accounting_periods SET status='CLOSED' WHERE client_id='CA' AND period_key='2025-04'`);
    expect((await call('rev-a', 'POST', `/accounting/clients/CA/journal-entries/${two}/reverse`, { reason: 'synthetic reversal' })).status).toBe(409);
  });
  it('never falls back to a demo client, and never invents free calendar time', async () => {
    expect((await call('mgr', 'GET', '/client-dashboard/summary?taxYear=2025')).status).toBe(404);
    expect((await call('mgr', 'GET', '/live-workflow/state?taxYear=2025')).status).toBe(404);
    expect((await call('cli-a', 'GET', '/calendar/available-slots?date=2027-01-05')).json).toMatchObject({ availableSlots: [], availability: 'NOT_CONFIGURED' });
    expect((await call('cli-a', 'POST', '/calendar/hold-slot', {}))).toMatchObject({ status: 503, json: { code: 'CALENDAR_NOT_CONFIGURED' } });
  });
  it('questionnaire and request answers carry a version and an audit entry, and stop once the case has moved on', async () => {
    const q = (body: object) => call('cli-a', 'POST', '/client-dashboard/questionnaire', { taxYear: 2025, ...body });
    expect((await q({ answers: { dependents: 1 } })).json).toMatchObject({ code: 'VERSION_REQUIRED' });
    const saved = await q({ answers: { dependents: 1 }, expectedVersion: 1 });
    expect(saved.json).toMatchObject({ saved: true, version: 2 });
    expect((await q({ answers: { dependents: 2 }, expectedVersion: 1 })).json).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect((await q({ answers: 'not an object', expectedVersion: 2 })).status).toBe(400);
    await db.query("UPDATE taxguard_workflow_cases SET active_stage = 4 WHERE client_id = 'CA' AND tax_year = 2025");
    expect((await q({ answers: { dependents: 3 }, expectedVersion: 2 })).json).toMatchObject({ code: 'QUESTIONNAIRE_LOCKED' });
    await db.query("UPDATE taxguard_workflow_cases SET active_stage = 2 WHERE client_id = 'CA' AND tax_year = 2025");

    const created = await call('acct-a', 'POST', '/client-dashboard/collection-requests', { clientId: 'CA', taxYear: 2025, title: 'Synthetic W-2' });
    const id = created.json.requestId;
    const respond = (who: string, body: object) => call(who, 'POST', '/client-dashboard/requests/respond', { requestId: id, content: 'Uploaded', ...body });
    expect((await respond('acct-a', { expectedVersion: 1 })).json).toMatchObject({ code: 'CLIENT_RESPONSE_ONLY' });
    expect((await respond('cli-a', { expectedVersion: 7 })).json).toMatchObject({ code: 'VERSION_CONFLICT' });
    expect((await respond('cli-a', { expectedVersion: 1 })).json).toMatchObject({ status: 'SUBMITTED', version: 2 });
    expect((await call('acct-a', 'POST', '/client-dashboard/collection-requests/resolve', { clientId: 'CA', requestId: id })).json).toMatchObject({ resolved: true });
    expect((await call('acct-a', 'POST', '/client-dashboard/collection-requests/resolve', { clientId: 'CA', requestId: id })).json).toMatchObject({ code: 'REQUEST_CLOSED' });
    expect((await respond('cli-a', { expectedVersion: 3 })).json).toMatchObject({ code: 'REQUEST_CLOSED' });
    const audit = await db.query("SELECT action FROM taxguard_audit_log WHERE target_id = $1 ORDER BY created_at", [id]);
    expect(audit.rows.map(r => r.action)).toEqual(['DOCUMENT_REQUEST_CREATED', 'DOCUMENT_REQUEST_ANSWERED', 'DOCUMENT_REQUEST_RESOLVED']);
  });
  it('ordinary profile changes are validated and audited', async () => {
    expect((await call('cli-a', 'PATCH', '/client/profile/ordinary', { communicationPreferences: 'yes' })).status).toBe(400);
    expect((await call('cli-a', 'PATCH', '/client/profile/ordinary', { phone: '+1 803 555 0100' })).json).toMatchObject({ updated: true });
    const audit = await db.query("SELECT details FROM taxguard_audit_log WHERE action = 'PROFILE_ORDINARY_UPDATED' AND client_id = 'CA'");
    expect(audit.rows[0].details).toEqual({ fields: ['phone'] });
  });
  it('refuses a missing or invalid tax year instead of assuming 2025', async () => {
    for (const path of ['/accounting/clients/CA/journal-entries', '/accounting/clients/CA/journal-entries?taxYear=20x5', '/live-workflow/state?clientId=CA']) {
      expect((await call('acct-a', 'GET', path)).json).toMatchObject({ code: 'INVALID_TAX_YEAR' });
    }
    expect((await call('acct-a', 'GET', '/accounting/clients/CA/journal-entries?taxYear=2025')).status).toBe(200);
  });
  it('unexpected errors never expose internal details', async () => {
    const r = await call('mgr', 'GET', '/client-dashboard/summary?clientId=CA&taxYear=abc');
    expect(r.status).toBeGreaterThanOrEqual(400);
    expect(r.text).not.toMatch(/syntax|integer|column|relation|taxguard_/i);
  });
});
