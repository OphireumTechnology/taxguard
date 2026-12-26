import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { SqlLedgerStore } from '../server/taxguard/bookkeeping/sqlLedgerStore';

// Stored report versions (proposal 20261224130000) on real PostgreSQL. Synthetic data only.
const T = 'tenantReports', T2 = 'tenantReportsOther', C = 'rhClient', D = 'rhClientTwo', Y = 2025;
const S = { tenantId: T, clientId: C };
const cash = '00000000-0000-4000-8000-00000000b010', sales = '00000000-0000-4000-8000-00000000b040';
let db: TestDatabase; let ledger: SqlLedgerStore; let n = 0;
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.code ?? String(e));
const key = () => `rh-key-${++n}-synthetic`;
const save = (actor = 'rh-admin', input: { asOf?: string; note?: string; idempotencyKey?: string } = {}, year = Y, scope = S) => ledger.saveReport(scope, actor, year, { idempotencyKey: key(), ...input });
const sale = (amount: number, postingDate = `${Y}-02-01`, year = Y) => ledger.postEntry(S, 'rh-admin', { idempotencyKey: key(), taxYear: year, postingDate, description: 'Synthetic sale',
  lines: [{ accountId: cash, debit: amount, credit: 0 }, { accountId: sales, debit: 0, credit: amount }] });
const events = async () => (await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_audit_log WHERE tenant_id = $1 AND action = 'LEDGER_REPORT_SAVED'`, [T])).rows[0].n as number;

beforeAll(async () => {
  db = await startDatabase(); ledger = new SqlLedgerStore(pgRpc(db.pool));
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic report practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'rh-client', 'Synthetic Client'), ('${T}', '${D}', 'rh-client2', 'Second Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'rh-admin', 'admin', 'active'), ('${T}', 'rh-bk', 'bookkeeper', 'active'), ('${T}', 'rh-bk24', 'bookkeeper', 'active'),
      ('${T}', 'rh-none', 'accountant', 'active'), ('${T}', 'rh-client', 'client', 'active'), ('${T2}', 'rh-foreign', 'admin', 'active');
    INSERT INTO taxguard_staff_assignments(id, tenant_id, client_id, engagement_id, tax_year, role, user_id, assigned_by, status, effective_from) VALUES
      ('rh-1', '${T}', '${C}', NULL, 2025, 'bookkeeper', 'rh-bk', 'rh-admin', 'ACTIVE', now() - interval '1 day'),
      ('rh-2', '${T}', '${C}', NULL, 2024, 'bookkeeper', 'rh-bk24', 'rh-admin', 'ACTIVE', now() - interval '1 day');`);
  await ledger.createAccounts(S, 'rh-admin', [{ id: cash, accountNumber: '1010', accountName: 'Cash', accountType: 'ASSET', accountSubtype: 'BANK' } as any,
    { id: sales, accountNumber: '4010', accountName: 'Sales', accountType: 'REVENUE', accountSubtype: 'SALES' } as any]);
  await sale(100);
}, 240_000);
afterAll(async () => { await db?.stop(); });

describe('stored ledger report versions', () => {
  it('keeps what a report said when the ledger moves on, and shows what changed', async () => {
    const first = await save('rh-bk', { note: '  Before the late invoice ' });
    expect(first).toMatchObject({ version: 1, asOf: `${Y}-12-31`, note: 'Before the late invoice', createdBy: 'rh-bk', postedEntries: 1, replayed: false });
    expect(first.changes).toBeUndefined();
    await sale(50.25);
    const second = await save();
    expect(second).toMatchObject({ version: 2, previousVersion: 1, postedEntries: 2, changes: [
      { accountNumber: '1010', accountName: 'Cash', before: 100, after: 150.25, change: 50.25 }, { accountNumber: '4010', accountName: 'Sales', before: 100, after: 150.25, change: 50.25 }] });
    expect(second.statements.profitAndLoss.netIncome).toBe(150.25);
    const again = await ledger.getReport(S, 'rh-bk', first.reportId);
    expect(again.statements).toEqual(first.statements); expect(again.trialBalance).toEqual(first.trialBalance);
    expect(again.statements.profitAndLoss.netIncome).toBe(100);
    expect((await ledger.listReports(S, 'rh-bk', Y)).map(r => r.version)).toEqual([2, 1]);
  });

  it('saves a report up to a date, and refuses a date of another year', async () => {
    expect((await save('rh-admin', { asOf: `${Y}-01-31` })).statements.profitAndLoss.netIncome).toBe(0);
    expect(await code(save('rh-admin', { asOf: `${Y + 1}-01-31` }))).toBe('LEDGER_INPUT_INVALID');
    expect(await code(save('rh-admin', { note: 'x'.repeat(501) }))).toBe('LEDGER_INPUT_INVALID');
  });

  it('stores a repeated request once and refuses the same key for something else', async () => {
    const idempotencyKey = key(), before = await events();
    const [a, b] = await Promise.all([save('rh-admin', { idempotencyKey }), save('rh-admin', { idempotencyKey })]);
    expect(a.reportId).toBe(b.reportId); expect([a.replayed, b.replayed].sort()).toEqual([false, true]);
    expect(await code(save('rh-admin', { idempotencyKey, note: 'Other' }))).toBe('LEDGER_IDEMPOTENCY_CONFLICT');
    expect(await code(save('rh-bk', { idempotencyKey }))).toBe('LEDGER_IDEMPOTENCY_CONFLICT');
    expect(await events()).toBe(before + 1);
  });

  it('twelve people saving while entries are posted get twelve consecutive versions, each complete and balanced', async () => {
    const start = (await ledger.listReports(S, 'rh-admin', Y))[0].version;
    const [reports] = await Promise.all([Promise.all(Array.from({ length: 12 }, (_, i) => save(i % 2 ? 'rh-bk' : 'rh-admin'))), Promise.all(Array.from({ length: 8 }, () => sale(10)))]);
    expect(reports.map(r => r.version).sort((x, y) => x - y)).toEqual(Array.from({ length: 12 }, (_, i) => start + 1 + i));
    for (const r of reports) {
      expect(r.trialBalance.isBalanced).toBe(true);
      // Figures and entry count come from one moment: two earlier sales, then ten dollars for each further entry.
      expect(r.statements.profitAndLoss.netIncome).toBeCloseTo(150.25 + 10 * (r.postedEntries - 2), 2);
    }
  });

  it('refuses people without the right, and does not reveal that a version exists', async () => {
    const id = (await ledger.listReports(S, 'rh-admin', Y))[0].reportId, before = await events();
    for (const who of ['rh-none', 'rh-client', 'rh-foreign', 'nobody', 'rh-bk24']) {
      expect(await code(save(who)), who).toBe('LEDGER_ACCESS_DENIED');
      expect(await code(ledger.listReports(S, who, Y)), who).toBe('LEDGER_ACCESS_DENIED');
      expect(await code(ledger.getReport(S, who, id)), who).toBe(who === 'rh-bk24' ? 'LEDGER_REPORT_NOT_FOUND' : 'LEDGER_ACCESS_DENIED');
    }
    expect(await code(ledger.getReport({ tenantId: T, clientId: D }, 'rh-admin', id))).toBe('LEDGER_REPORT_NOT_FOUND');
    expect(await code(ledger.getReport({ tenantId: T2, clientId: C }, 'rh-foreign', id))).toBe('LEDGER_ACCESS_DENIED');
    expect(await events()).toBe(before);
    const own = await save('rh-bk24', {}, 2024);
    expect(own.version).toBe(1);
    // Staff of one year see only that year's saved reports in the history.
    const years = async (who: string) => [...new Set((await ledger.history(S, who, 200)).filter(e => e.action === 'LEDGER_REPORT_SAVED').map(e => e.metadata.taxYear))].sort();
    expect(await years('rh-bk')).toEqual([2025]); expect(await years('rh-bk24')).toEqual([2024]); expect(await years('rh-admin')).toEqual([2024, 2025]);
  });

  it('cannot be changed, deleted or emptied, and altered figures are refused on reading', async () => {
    const r = await save();
    for (const sql of [`UPDATE taxguard_ledger_report_versions SET note = 'x' WHERE report_id = '${r.reportId}'`, `DELETE FROM taxguard_ledger_report_versions WHERE report_id = '${r.reportId}'`, 'TRUNCATE taxguard_ledger_report_versions'])
      await expect(db.pool.query(sql)).rejects.toThrow('LEDGER_REPORT_IMMUTABLE');
    // Someone with full database rights switches the protection off, changes one figure and switches it on again.
    await db.pool.query(`ALTER TABLE taxguard_ledger_report_versions DISABLE TRIGGER trg_taxguard_ledger_report_immutable;
      UPDATE taxguard_ledger_report_versions SET trial_balance = jsonb_set(trial_balance, '{0,periodDebitCents}', '"1"') WHERE report_id = '${r.reportId}';
      ALTER TABLE taxguard_ledger_report_versions ENABLE TRIGGER trg_taxguard_ledger_report_immutable;`);
    expect(await code(ledger.getReport(S, 'rh-admin', r.reportId))).toBe('LEDGER_REPORT_INTEGRITY_FAILED');
    expect((await ledger.listReports(S, 'rh-admin', Y)).filter(x => !x.intact).map(x => x.reportId)).toEqual([r.reportId]);
  });

  it('gives neither browser role nor the server role direct access to the table', async () => {
    const rights = (await db.pool.query(`SELECT r, p, has_table_privilege(r, 'public.taxguard_ledger_report_versions', p) AS ok FROM unnest(ARRAY['anon','authenticated','service_role']) r, unnest(ARRAY['SELECT','INSERT','UPDATE','DELETE','TRUNCATE']) p`)).rows;
    expect(rights.filter(x => x.ok)).toEqual([]);
  });
});
