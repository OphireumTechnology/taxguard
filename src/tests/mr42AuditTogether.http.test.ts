import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID as T, seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { generateSessionToken, newId } from '../server/security/authSecurity';

// D89: a change and its audit entry are saved together or not at all. The audit table refuses every entry here.
const CLIENT = 'CLIENT-1001', ADMIN = 'usr-admin-01', STAFF = 'usr-staff-01', PERSON = 'usr-client-01';
let db: DbClient; let server: Server; let base = '';
async function session(id: string) {
  const { rawToken, tokenHash } = generateSessionToken(), sid = newId('sess');
  await db.query(`SELECT * FROM taxguard_create_session($1, $2, $3, 30, 480, 'x', 'vitest')`, [sid, tokenHash, id]);
  return { token: rawToken, sid };
}
async function call(token: string, method: string, path: string, body?: unknown) {
  const r = await fetch(base + '/api' + path, { method, headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' }, ...(body ? { body: JSON.stringify(body) } : {}) });
  return { status: r.status, json: await r.json().catch(() => null) as any };
}
const count = async (sql: string, args: unknown[] = []) => Number((await db.query<{ n: string }>(`SELECT count(*) AS n FROM ${sql}`, args)).rows[0].n);
const refuseAudit = (on: boolean) => db.query(on ? 'ALTER TABLE taxguard_audit_log ENABLE TRIGGER mr42_refuse' : 'ALTER TABLE taxguard_audit_log DISABLE TRIGGER mr42_refuse');

beforeAll(async () => {
  db = await createPgAdapter({ pgliteDir: 'memory://' }); await ensureSchema(db); await seedDatabase(db);
  await db.query(`CREATE FUNCTION mr42_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit outage'; END $$`);
  await db.query('CREATE TRIGGER mr42_refuse BEFORE INSERT ON taxguard_audit_log FOR EACH ROW EXECUTE FUNCTION mr42_refuse()');
  server = createTaxGuardApp(db).listen(0, '127.0.0.1'); await new Promise<void>(r => server.once('listening', () => r()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
beforeEach(() => refuseAudit(false));
afterAll(async () => { await new Promise<void>(r => server.close(() => r())); await db.close(); });

const active = 'taxguard_sessions WHERE revoked_at IS NULL AND identity_id = $1';
const CASES: Array<[string, string, (sid: string) => [string, string, unknown?], string, unknown[]]> = [
  ['an account', STAFF, () => ['POST', `/accounting/clients/${CLIENT}/coa`, { accountCode: '9901', accountName: 'Synthetic', accountType: 'ASSET' }], `taxguard_coa_accounts WHERE account_code = '9901'`, []],
  ['a reconciliation', STAFF, () => ['POST', `/accounting/clients/${CLIENT}/reconciliations`, { taxYear: 2025, category: 'Synthetic', statementBalance: 1, bookBalance: 1 }], 'taxguard_reconciliations', []],
  ['a consent to write', PERSON, () => ['POST', '/bookkeeping/sync/write-authorize/client', { provider: 'SYNTHETIC', authorize: true }], `taxguard_sync_authorizations WHERE provider = 'SYNTHETIC'`, []],
  ['a staff invitation', ADMIN, () => ['POST', '/staff-access/invitations', { email: 'synthetic@example.test', legalFirstName: 'S', legalLastName: 'T', role: 'accountant' }], `taxguard_staff_invitations WHERE email = 'synthetic@example.test'`, []],
  ['the end of one session', STAFF, sid => ['DELETE', '/staff-access/sessions/' + sid], active, [STAFF]],
  ['the end of all other sessions', STAFF, () => ['DELETE', '/staff-access/sessions/others'], active, [STAFF]],
  ['the end of all sessions of a member', ADMIN, () => ['DELETE', `/staff-access/members/${STAFF}/sessions`], active, [STAFF]],
  ['a sign-out', STAFF, () => ['POST', '/auth/logout'], active, [STAFF]],
  // D95: these left no audit entry at all.
  ['a checklist', STAFF, () => ['POST', '/document-requests/templates', { name: 'Synthetic list', items: [{ title: 'Synthetic item', category: 'income', required: true }] }], `taxguard_checklist_templates WHERE name = 'Synthetic list'`, []],
  ['a document request', STAFF, () => ['POST', `/document-requests/clients/${CLIENT}`, { taxYear: 2025, title: 'Synthetic one' }], `taxguard_document_requests WHERE title = 'Synthetic one'`, []],
  ['a checklist applied to a client', STAFF, () => ['POST', `/document-requests/clients/${CLIENT}/apply-template`, { taxYear: 2025 }], 'taxguard_document_requests', []],
  ['a notification preference', PERSON, () => ['PUT', `/document-requests/clients/${CLIENT}/preferences`, { category: 'SYNTHETIC', enabled: false }], `taxguard_notification_preferences WHERE category = 'SYNTHETIC'`, []],
  ['an appointment', STAFF, () => ['POST', '/calendar/book', { clientId: CLIENT, title: 'Synthetic meeting', startsAt: '2099-01-02T15:00:00Z' }], `taxguard_appointments WHERE title = 'Synthetic meeting'`, []],
  ['a legal request', PERSON, () => ['POST', `/legal-matters/clients/${CLIENT}/matters`, { disclaimerAcknowledged: true, disclaimerVersion: '2026-01', category: 'estate_trust', title: 'Synthetic matter' }], `taxguard_legal_matters WHERE title = 'Synthetic matter'`, []],
  ['a request for another advisor', PERSON, () => ['POST', `/reassignment/clients/${CLIENT}/requests`, { reason: 'Synthetic reason' }], `taxguard_reassignment_requests WHERE reason = 'Synthetic reason'`, []],
  ['a planning proposal', STAFF, () => ['POST', `/case-authority/${T}/${CLIENT}/eng_2025_${CLIENT}/cases/2025/planning`, { title: 'Synthetic plan', advisoryBasis: 'Synthetic basis' }], `taxguard_planning_scenarios WHERE title = 'Synthetic plan'`, []],
  ['a request for account recovery', ADMIN, () => ['POST', '/staff-access/recovery', { uid: STAFF, email: 's@example.test', reason: 'Synthetic recovery' }], `taxguard_staff_recovery_requests WHERE reason = 'Synthetic recovery'`, []],
  ['a stop of an AI model', ADMIN, () => ['POST', '/ai-governance/kill-switches', { scope: 'MODEL', model_id: 'synthetic', model_version: '1', reason: 'Synthetic stop of a model' }], `taxguard_ai_kill_switches WHERE target = 'synthetic@1'`, []],
];
it.each(CASES)('%s is not saved when its audit entry cannot be saved, and is saved with one when it can', async (_name, who, request, table, args) => {
  const mine = await session(who), other = await session(STAFF);
  const [method, path, body] = request(other.sid), before = await count(table, args), entries = await count('taxguard_audit_log');
  await refuseAudit(true);
  expect((await call(mine.token, method, path, body)).status).toBeGreaterThanOrEqual(500);
  expect(await count(table, args)).toBe(before);
  await refuseAudit(false);
  const done = await call(mine.token, method, path, body);
  expect(done.status, JSON.stringify(done.json)).toBeLessThan(300);
  expect(await count(table, args)).not.toBe(before);
  expect(await count('taxguard_audit_log')).toBeGreaterThan(entries);
});
it('a withdrawn invitation and a resolved notice are kept only with their audit entry', async () => {
  const admin = await session(ADMIN);
  await db.query(`INSERT INTO taxguard_staff_invitations (id, tenant_id, email, legal_first_name, legal_last_name, role, token_hash, status, invited_by, expires_at) VALUES ('inv-syn', $1, 's2@example.test', 'S', 'T', 'accountant', 'h', 'pending', $2, NOW() + interval '1 day')`, [T, ADMIN]);
  await refuseAudit(true);
  expect((await call(admin.token, 'POST', '/staff-access/invitations/inv-syn/revoke')).status).toBeGreaterThanOrEqual(500);
  expect(await count(`taxguard_staff_invitations WHERE id = 'inv-syn' AND status = 'pending'`)).toBe(1);
  await refuseAudit(false);
  expect((await call(admin.token, 'POST', '/staff-access/invitations/inv-syn/revoke')).status).toBe(200);
});
it('a job, a conversation and a document request change only with an audit entry; what does not exist is refused', async () => {
  const { token } = await session(STAFF), admin = await session(ADMIN);
  const request = (await call(token, 'POST', `/document-requests/clients/${CLIENT}`, { taxYear: 2025, title: 'Synthetic reminder' })).json.requestId;
  const last = async () => (await db.query<{ action: string; target_id: string }>('SELECT action, target_id FROM taxguard_audit_log ORDER BY created_at DESC LIMIT 1')).rows[0];
  await db.query(`INSERT INTO taxguard_durable_jobs (job_id, tenant_id, job_type, status) VALUES ('job-syn', $1, 'SYNTHETIC', 'pending')`, [T]);
  await db.query(`INSERT INTO taxguard_comm_threads (thread_id, tenant_id, client_id, subject) VALUES ('thr-syn', $1, $2, 'Synthetic')`, [T, CLIENT]);
  for (const [who, path, body, action, target] of [
    [token, `/document-requests/clients/${CLIENT}/${request}/remind`, undefined, 'REQUEST_REMINDED', request],
    [token, `/communications/clients/${CLIENT}/threads/thr-syn/status`, { status: 'CLOSED' }, 'THREAD_STATUS_CHANGED', 'thr-syn'],
    [admin.token, '/jobs/job-syn/cancel', undefined, 'JOB_CANCELLED', 'job-syn'],
  ] as Array<[string, string, unknown, string, string]>) {
    const done = await call(who, 'POST', path, body); expect(done.status, path + JSON.stringify(done.json)).toBe(200);
    expect(await last()).toEqual({ action, target_id: target });
  }
  const entries = await count('taxguard_audit_log'), notes = await count('taxguard_notifications');
  for (const path of [`/document-requests/clients/${CLIENT}/missing/remind`, `/document-requests/clients/${CLIENT}/missing/link`, `/communications/clients/${CLIENT}/threads/missing/status`, '/jobs/missing/cancel', '/jobs/job-syn/cancel']) {
    expect((await call(admin.token, 'POST', path, {})).status, path).toBe(404);
  }
  expect([await count('taxguard_audit_log'), await count('taxguard_notifications')]).toEqual([entries, notes]);
});
it('nothing is invented for a missing title, time, reason or target', async () => {
  const staff = await session(STAFF), admin = await session(ADMIN), person = await session(PERSON), before = await count('taxguard_audit_log');
  for (const [who, path, body] of [
    [staff, '/document-requests/templates', {}], [staff, '/document-requests/templates', { name: 'Synthetic', items: [{}] }],
    [staff, `/document-requests/clients/${CLIENT}`, { taxYear: 2025 }], [staff, '/calendar/book', { clientId: CLIENT, title: 'No time' }],
    [staff, '/calendar/book', { clientId: CLIENT, startsAt: '2099-01-02T15:00:00Z' }], [person, `/legal-matters/clients/${CLIENT}/matters`, { disclaimerAcknowledged: true }],
    [person, `/reassignment/clients/${CLIENT}/requests`, {}], [admin, '/staff-access/recovery', {}],
    [admin, '/ai-governance/kill-switches', { scope: 'WORKFLOW', reason: 'Synthetic missing stage' }], [admin, '/ai-governance/kill-switches', { scope: 'MODEL', reason: 'Synthetic missing model' }],
  ] as Array<[{ token: string }, string, unknown]>) expect((await call(who.token, 'POST', path, body)).status, path + JSON.stringify(body)).toBe(400);
  expect(await count('taxguard_audit_log')).toBe(before);
});
it('two people who stop the same AI agent at once make one stop', async () => {
  const a = await session(ADMIN), body = { scope: 'AGENT', agent_id: 'A10', reason: 'Synthetic stop by two people' };
  const answers = await Promise.all([1, 2, 3, 4].map(() => call(a.token, 'POST', '/ai-governance/kill-switches', body)));
  expect(new Set(answers.map(r => r.json.switch_id)).size).toBe(1);
  expect(answers.filter(r => r.status === 201)).toHaveLength(1);
  expect(await count(`taxguard_ai_kill_switches WHERE target = 'A10' AND enabled`)).toBe(1);
});
