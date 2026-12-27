import { afterAll, beforeAll, expect, it } from 'vitest';
import { SqlLedgerStore } from '../server/taxguard/bookkeeping/sqlLedgerStore';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

// Proposal 20261225100000: a ticked bank transaction and a changed tax category leave one audit entry each. Synthetic data.
const T = 'tenantDraft', C = 'drClient', S = { tenantId: T, clientId: C }, cash = '00000000-0000-4000-8000-00000000d010';
let db: TestDatabase, ledger: SqlLedgerStore, recon: string, txn: string, set: string;
const b2t = (fn: string, args: Record<string, unknown>) => pgRpc(db.pool).rpc(fn, { p_tenant: T, p_client: C, p_actor: 'dr-admin', ...args }).then(r => { if (r.error) throw new Error(r.error.message); return r.data as any; });
const entries = async (like: string) => (await db.pool.query(`SELECT action, actor_uid AS actor, metadata - 'clientId' AS meta FROM taxguard_audit_log WHERE tenant_id = $1 AND action LIKE $2 ORDER BY timestamp`, [T, like])).rows;
beforeAll(async () => {
  db = await startDatabase(); ledger = new SqlLedgerStore(pgRpc(db.pool));
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic draft practice'); INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'dr-client', 'Synthetic Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'dr-admin', 'admin', 'active');
    INSERT INTO taxguard_b2t_categories(tenant_id, return_family, category_code, label, created_by) VALUES ('${T}', '1040', 'DR_ONE', 'One', 'dr-admin'), ('${T}', '1040', 'DR_TWO', 'Two', 'dr-admin')`);
  await ledger.createAccounts(S, 'dr-admin', [{ id: cash, accountNumber: '1010', accountName: 'Cash', accountType: 'ASSET', accountSubtype: 'BANK' } as any]);
  await ledger.openPeriod(S, 'dr-admin', 2025, '2025-Q1', '2025-01-01', '2025-03-31');
  await ledger.ingestTransactions(S, 'dr-admin', cash, 'MANUAL_ENTRY', 'dr-batch', [{ transactionDate: '2025-03-20', description: 'Synthetic supplies', amount: -10 }]);
  txn = (await ledger.read(S, 'dr-admin', 2025)).transactions[0].id;
  recon = await ledger.startReconciliation(S, 'dr-admin', { accountId: cash, taxYear: 2025, statementStart: '2025-03-01', statementEnd: '2025-03-31', beginningBalance: 0, endingBalance: -10 });
  set = (await b2t('taxguard_b2t_open_set', { p_year: 2025, p_family: '1040' })).setId;
}, 240_000);
afterAll(async () => { await db?.stop(); });

it('ticking and unticking a bank transaction each leave one entry; repeating the same does not', async () => {
  for (const cleared of [true, true, false, false]) await ledger.setCleared(S, 'dr-admin', recon, txn, cleared);
  const meta = { reconciliationId: recon, transactionId: txn };
  expect(await entries('LEDGER_TRANSACTION_%CLEARED')).toEqual([{ action: 'LEDGER_TRANSACTION_CLEARED', actor: 'dr-admin', meta }, { action: 'LEDGER_TRANSACTION_UNCLEARED', actor: 'dr-admin', meta }]);
});
it('giving, changing and removing a tax category is recorded with the value before and after', async () => {
  for (const p_category of ['DR_ONE', 'DR_ONE', 'DR_TWO', null, null]) await b2t('taxguard_b2t_set_mapping', { p_set: set, p_account: cash, p_category });
  expect((await entries('B2T_MAPPING_CHANGED')).map(e => [e.meta.setId, e.meta.accountId, e.meta.from, e.meta.to]))
    .toEqual([[set, cash, null, 'DR_ONE'], [set, cash, 'DR_ONE', 'DR_TWO'], [set, cash, 'DR_TWO', null]]);
});
it('neither change is kept when its entry cannot be written', async () => {
  await db.pool.query(`CREATE FUNCTION dr_refuse() RETURNS trigger LANGUAGE plpgsql AS $$ BEGIN RAISE EXCEPTION 'synthetic audit outage'; END $$;
    CREATE TRIGGER dr_refuse BEFORE INSERT ON taxguard_audit_log FOR EACH ROW EXECUTE FUNCTION dr_refuse()`);
  await expect(ledger.setCleared(S, 'dr-admin', recon, txn, true)).rejects.toThrow();
  await expect(b2t('taxguard_b2t_set_mapping', { p_set: set, p_account: cash, p_category: 'DR_ONE' })).rejects.toThrow();
  const n = await db.pool.query(`SELECT (SELECT count(*) FROM taxguard_ledger_reconciliation_items WHERE tenant_id = $1)::int AS ticks, (SELECT count(*) FROM taxguard_b2t_mappings WHERE tenant_id = $1)::int AS maps`, [T]);
  expect(n.rows[0]).toEqual({ ticks: 0, maps: 0 });
});
