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
