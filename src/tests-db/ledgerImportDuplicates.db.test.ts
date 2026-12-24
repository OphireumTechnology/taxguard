import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { SqlLedgerStore } from '../server/taxguard/bookkeeping/sqlLedgerStore';

// Proposal 20261224150000: identical bank imports at the same moment never look like two separate payments. Synthetic data.
const T = 'tenantImport', S = { tenantId: T, clientId: 'imClient' }, N = 8;
const bank = '00000000-0000-4000-8000-00000000c010', second = '00000000-0000-4000-8000-00000000c020';
let db: TestDatabase, connections: pg.Client[] = [];
const rows = async (batch: string) => (await db.pool.query(`SELECT duplicate_status AS status, count(*)::int AS n FROM taxguard_ledger_bank_transactions
  WHERE tenant_id = $1 AND import_batch_id LIKE $2 GROUP BY 1 ORDER BY 1`, [T, batch + '%'])).rows;
beforeAll(async () => {
  db = await startDatabase(); connections = await Promise.all(Array.from({ length: N }, () => db.connect()));
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic import practice'); INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', 'imClient', 'im-client', 'Synthetic Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'im-admin', 'admin', 'active')`);
  await new SqlLedgerStore(pgRpc(db.pool)).createAccounts(S, 'im-admin', [bank, second].map((id, i) => ({ id, accountNumber: `10${i + 1}0`, accountName: `Bank ${i}`, accountType: 'ASSET', accountSubtype: 'BANK' }) as any));
}, 240_000);
afterAll(async () => { await Promise.all(connections.map(c => c.end())); await db?.stop(); });
const send = (batch: string, row: object, account = (_i: number) => bank) => Promise.all(connections.map((c, i) =>
  new SqlLedgerStore(pgRpc(c)).ingestTransactions(S, 'im-admin', account(i), 'CSV_UPLOAD', batch + i, [{ transactionDate: '2025-03-01', description: 'Synthetic rent', amount: -900, ...row }])));

describe('identical bank imports at the same moment', () => {
  it('marks every copy after the first as a possible duplicate', async () => {
    const answers = await send('plain-', {});
    expect(answers.map(a => a.possibleDuplicates).sort()).toEqual([0, ...Array(N - 1).fill(1)]);
    expect(await rows('plain-')).toEqual([{ status: 'NOT_DUPLICATE', n: 1 }, { status: 'POSSIBLE_DUPLICATE', n: N - 1 }]);
  });
  it('stores a transaction with the bank\'s own number once and skips the rest', async () => {
    const answers = await send('numbered-', { description: 'Synthetic fee', externalTransactionId: 'bank-1' });
    expect(answers.map(a => [a.inserted, a.skippedExisting]).sort()).toEqual([...Array(N - 1).fill([0, 1]), [1, 0]]);
  });
  it('keeps accounts apart', async () => {
    await send('apart-', { description: 'Synthetic transfer' }, i => i % 2 ? bank : second);
    expect(await rows('apart-')).toEqual([{ status: 'NOT_DUPLICATE', n: 2 }, { status: 'POSSIBLE_DUPLICATE', n: N - 2 }]);
  });
});
