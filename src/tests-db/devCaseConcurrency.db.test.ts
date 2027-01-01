import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDatabase, type TestDatabase } from './harness';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { LedgerService } from '../server/accounting/ledgerService';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';

// AG-D013 with separate connections of a real PostgreSQL server. The in-memory database of the unit tests has one
// connection, so requests there wait for each other and never meet. Synthetic data only.
const TENANT = 'tenant_destria_default', CLIENT = 'CLIENT-1001';
let database: TestDatabase, db: DbClient;
beforeAll(async () => {
  database = await startDatabase({ empty: true });
  const o = (database.pool as unknown as { options: { host: string; port: number; user: string; password: string; database: string } }).options;
  db = await createPgAdapter({ databaseUrl: `postgresql://${encodeURIComponent(o.user)}:${encodeURIComponent(o.password)}@${o.host}:${o.port}/${o.database}?sslmode=disable` });
  await ensureSchema(db); await seedDatabase(db);
}, 120_000);
afterAll(async () => { await db?.close(); await database?.stop(); });
const rows = async (table: string, year: number) => (await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`, [TENANT, CLIENT, year])).rows[0].n;

describe('opening the case of a year', () => {
  it('gives every simultaneous request the same single case, for many years', async () => {
    const repo = new LiveWorkflowRepository(db);
    for (let round = 0; round < 4; round++) for (let year = 2027; year < 2039; year++) {
      for (const table of ['taxguard_workflow_cases', 'taxguard_engagements', 'taxguard_tax_years']) await db.query(`DELETE FROM ${table} WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`, [TENANT, CLIENT, year]);
      const all = await Promise.allSettled(Array.from({ length: 10 }, () => repo.getOrCreateCase(TENANT, CLIENT, year)));
      expect(all.filter(r => r.status === 'rejected').map(r => String((r as PromiseRejectedResult).reason)), String(year)).toEqual([]);
      expect(new Set(all.map(r => (r as PromiseFulfilledResult<{ caseId: string }>).value.caseId)).size).toBe(1);
      for (const table of ['taxguard_tax_years', 'taxguard_engagements', 'taxguard_workflow_cases']) expect(await rows(table, year), table).toBe(1);
    }
  }, 60_000);
  it('uses the engagement and the tax year that already exist under other numbers', async () => {
    await db.query(`INSERT INTO taxguard_tax_years (id, tenant_id, client_id, tax_year, status) VALUES ('ty_other', $1, $2, 2039, 'OPEN')`, [TENANT, CLIENT]);
    await db.query(`INSERT INTO taxguard_engagements (engagement_id, tenant_id, client_id, tax_year, title, engagement_type, engagement_status) VALUES ('eng_other', $1, $2, 2039, 'Synthetic', 'TAX_PREPARATION', 'active')`, [TENANT, CLIENT]);
    expect(await new LiveWorkflowRepository(db).getOrCreateCase(TENANT, CLIENT, 2039)).toMatchObject({ engagementId: 'eng_other', taxYear: 2039 });
    expect(await rows('taxguard_engagements', 2039)).toBe(1);
  });
  it('writes nothing for a client of another practice', async () => {
    await db.query(`INSERT INTO taxguard_tenants SELECT (jsonb_populate_record(t, '{"tenant_id":"tenant_other"}')).* FROM taxguard_tenants t WHERE tenant_id = $1 ON CONFLICT DO NOTHING`, [TENANT]);
    await expect(new LiveWorkflowRepository(db).getOrCreateCase('tenant_other', CLIENT, 2040)).rejects.toMatchObject({ status: 404 });
    for (const table of ['taxguard_tax_years', 'taxguard_engagements', 'taxguard_workflow_cases']) expect((await db.query<{ n: number }>(`SELECT count(*)::int AS n FROM ${table} WHERE tax_year = 2040`)).rows[0].n, table).toBe(0);
  });
});

describe('bookings and payments of the second PostgreSQL backend', () => {
  const total = async (sql: string, args: unknown[] = []) => (await db.query<{ n: number }>(sql, args)).rows[0].n;
  it('several first bookings of a month are all kept, and none slips into a month that is being closed', async () => {
    const ledger = new LedgerService(db), accounts = (await db.query<{ account_id: string }>('SELECT account_id FROM taxguard_coa_accounts WHERE tenant_id = $1 AND client_id = $2 ORDER BY account_id LIMIT 2', [TENANT, CLIENT])).rows.map(r => r.account_id);
    expect(accounts).toHaveLength(2);
    const book = (month: string, n: number) => ledger.postJournalEntry({ tenantId: TENANT, clientId: CLIENT, taxYear: 2025, entryDate: `${month}-10`, memo: `Synthetic booking ${n}`, actorUid: 'usr_admin', actorRole: 'admin',
      lines: [{ accountId: accounts[0], debitAmount: '10.01', creditAmount: '0' }, { accountId: accounts[1], debitAmount: '0', creditAmount: '10.01' }] } as never);
    for (const month of ['2025-01', '2025-02', '2025-03', '2025-04', '2025-05', '2025-06']) {
      await db.query(`DELETE FROM taxguard_accounting_periods WHERE tenant_id = $1 AND client_id = $2 AND period_key = $3`, [TENANT, CLIENT, month]);
      const done = await Promise.allSettled(Array.from({ length: 8 }, (_, n) => book(month, n)));
      expect(done.filter(r => r.status === 'rejected').map(r => String((r as PromiseRejectedResult).reason)), month).toEqual([]);
      const closing = await Promise.allSettled([...Array.from({ length: 6 }, (_, n) => book(month, 10 + n)), ledger.setPeriodStatus({ tenantId: TENANT, clientId: CLIENT, taxYear: 2025, periodKey: month, action: 'close', actorUid: 'usr_admin', actorRole: 'admin' } as never)]);
      expect(closing[6].status).toBe('fulfilled');
      for (const r of closing.slice(0, 6)) if (r.status === 'rejected') expect(r.reason).toMatchObject({ code: 'ACCOUNTING_PERIOD_CLOSED' });
      await expect(book(month, 99)).rejects.toMatchObject({ code: 'ACCOUNTING_PERIOD_CLOSED' });
    }
  }, 60_000);
  it('simultaneous payments never pay more than the invoice, a repeated one counts once, and the audit trail stays one unbroken chain', async () => {
    const server = createTaxGuardApp(db).listen(0, '127.0.0.1') as http.Server; await new Promise<void>(r => server.once('listening', r));
    try {
      const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api`;
      const post = async (path: string, body: unknown, token = '', key = '') => { const r = await fetch(base + path, { method: 'POST', body: JSON.stringify(body), headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}), ...(key ? { 'idempotency-key': key } : {}) } }); return { status: r.status, body: await r.json().catch(() => null) as any }; };
      const admin = (await post('/auth/login', { email: 'admin@destriatax.com', password: 'DemoAdminPassword123!' })).body.token;
      const issue = async (id: string) => { await db.query(`INSERT INTO taxguard_invoices (invoice_id, tenant_id, client_id, invoice_number, status, total, balance_due, issue_date, due_date, created_by) VALUES ($1, $2, $3, $1, 'ISSUED', 100, 100, '2026-12-01', '2026-12-31', 'usr_admin')`, [id, TENANT, CLIENT]); return `/billing/clients/${CLIENT}/invoices/${id}/payments`; };
      const many = await issue('inv_race_many'), answers = await Promise.all(Array.from({ length: 8 }, (_, n) => post(many, { amount: '40.00', method: 'CHECK' }, admin, `race-many-${n}`)));
      expect(answers.filter(a => a.status === 201)).toHaveLength(2); expect(answers.every(a => a.status === 201 || (a.status >= 400 && a.status < 500))).toBe(true);
      expect(await total(`SELECT (balance_due * 100)::int AS n FROM taxguard_invoices WHERE invoice_id = 'inv_race_many'`)).toBe(2000);
      const once = await issue('inv_race_once'), same = await Promise.all(Array.from({ length: 8 }, () => post(once, { amount: '40.00', method: 'CHECK' }, admin, 'race-once-1')));
      expect(same.every(a => a.status === 201 || a.body?.code === 'REQUEST_IN_PROGRESS')).toBe(true); expect((await post(once, { amount: '40.00', method: 'CHECK' }, admin, 'race-once-1')).status).toBe(201);
      expect(await total(`SELECT count(*)::int AS n FROM taxguard_invoice_payments WHERE invoice_id = 'inv_race_once'`)).toBe(1);
    } finally { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); }
    const chain = (await db.query<{ payload_hash: string; prev_hash: string | null }>('SELECT payload_hash, prev_hash FROM taxguard_audit_log WHERE tenant_id = $1 ORDER BY created_at', [TENANT])).rows;
    expect(chain.length).toBeGreaterThan(50); chain.slice(1).forEach((row, i) => expect(row.prev_hash).toBe(chain[i].payload_hash));
  }, 60_000);
});
