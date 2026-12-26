import { afterAll, beforeAll, expect, it } from 'vitest';
import { BillingStore, SandboxPaymentProvider } from '../server/taxguard/billing/billingStore';
import { BookToTaxStore } from '../server/taxguard/bookkeeping/bookToTaxStore';
import { SqlLedgerStore } from '../server/taxguard/bookkeeping/sqlLedgerStore';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

// D98: production functions that only the browser suites called: unpaid invoices by age, the bookkeeper's work list,
// the tax categories and a new session. Real PostgreSQL, synthetic data.
const T = 'tenantReads', C = 'prClient', S = { tenantId: T, clientId: C }, cash = '00000000-0000-4000-8000-00000000e010';
let db: TestDatabase, billing: BillingStore;
const refused = (work: Promise<unknown>) => expect(work).rejects.toThrow();
beforeAll(async () => {
  db = await startDatabase(); billing = new BillingStore(pgRpc(db.pool), new SandboxPaymentProvider());
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic practice'), ('${T}2', 'Another synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'pr-client', 'Synthetic Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ('${T}', 'pr-mgr', 'practice_manager', 'active', NULL), ('${T}', 'pr-acct', 'accountant', 'active', NULL),
      ('${T}', 'pr-adm', 'admin', 'active', NULL),
      ('${T}', 'pr-idle', 'accountant', 'active', NULL), ('${T}', 'pr-client', 'client', 'active', '${C}'), ('${T}2', 'pr-other', 'practice_manager', 'active', NULL);
    INSERT INTO taxguard_identities(tenant_id, uid, user_data) SELECT tenant_id, uid, jsonb_build_object('id', uid, 'tenantId', tenant_id, 'role', role, 'status', status) FROM taxguard_members WHERE tenant_id = '${T}'`);
  const practice = new PracticeStore(pgRpc(db.pool));
  const eng = (await practice.createEngagement(T, C, 'pr-mgr', 'pr-engagement', { title: 'Synthetic 2025 return', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'pr-mgr', eng, 'active', 1);
  await practice.assign(T, C, 'pr-mgr', 'pr-assignment', { engagementId: eng, taxYear: 2025, role: 'preparer', userId: 'pr-acct', reason: 'Initial staffing' });
}, 240_000);
afterAll(async () => { await db?.stop(); });

it('unpaid invoices: each age limit counts to the right column, only for clients the person may see', async () => {
  await billing.upsertService(T, 'pr-mgr', { serviceCode: 'PR-1', name: 'Synthetic return', category: 'INDIVIDUAL_TAX', billingMethod: 'FLAT_FEE', baseFee: '100.10' });
  const id = (await billing.createInvoice(T, C, 'pr-acct', 'pr-invoice-key', { dueDate: '2026-04-30' }) as any).invoiceId;
  const lined: any = await billing.addLine(T, C, 'pr-acct', id, { serviceCode: 'PR-1', quantity: 1 }, 'pr-invoice-line');
  const sent: any = await billing.transition(T, C, 'pr-acct', id, 'submit', lined.rowVersion);
  expect(await billing.arAging(T, 'pr-mgr', '2026-04-30')).toMatchObject({ pendingApproval: 1, clients: [] });
  const approved: any = await billing.transition(T, C, 'pr-mgr', id, 'approve', sent.rowVersion);
  if (approved.status !== 'ISSUED') await billing.transition(T, C, 'pr-mgr', id, 'issue', approved.rowVersion);
  const columns = ['current', 'days1to30', 'days31to60', 'days61to90', 'over90'];
  for (const [day, column] of [['2026-04-30', 'current'], ['2026-05-01', 'days1to30'], ['2026-05-30', 'days1to30'], ['2026-05-31', 'days31to60'], ['2026-06-29', 'days31to60'],
    ['2026-06-30', 'days61to90'], ['2026-07-29', 'days61to90'], ['2026-07-30', 'over90']] as const) {
    const { clients }: any = await billing.arAging(T, 'pr-mgr', day);
    expect(clients, day).toEqual([expect.objectContaining({ clientId: C, totalDue: '100.10', openInvoices: 1 })]);
    expect(columns.filter(c => Number(clients[0][c] ?? 0) !== 0), day).toEqual([column]);
  }
  expect((await billing.arAging(T, 'pr-idle', '2026-05-01') as any).clients).toEqual([]);
  await refused(billing.arAging(T, 'pr-client', '2026-05-01')); await refused(billing.arAging(T, 'pr-other', '2026-05-01'));
});
it('the work list shows a bank transaction without a category, for its tax year only', async () => {
  const ledger = new SqlLedgerStore(pgRpc(db.pool));
  await ledger.createAccounts(S, 'pr-adm', [{ id: cash, accountNumber: '1010', accountName: 'Cash', accountType: 'ASSET', accountSubtype: 'BANK' } as any]);
  await ledger.openPeriod(S, 'pr-adm', 2025, '2025-Q1', '2025-01-01', '2025-03-31');
  await ledger.ingestTransactions(S, 'pr-acct', cash, 'MANUAL_ENTRY', 'pr-batch', [{ transactionDate: '2025-03-20', description: 'Synthetic supplies', amount: -10 }]);
  const list: any = await ledger.workQueue(S, 'pr-acct', 2025);
  expect(list.uncategorized).toEqual([expect.objectContaining({ description: 'Synthetic supplies', amountCents: -1000 })]);
  expect(list.periods).toEqual([expect.objectContaining({ periodName: '2025-Q1', uncategorizedTransactions: 1, preparedEntries: 0 })]);
  expect((await ledger.workQueue(S, 'pr-adm', 2024) as any).uncategorized).toEqual([]);
  await refused(ledger.workQueue(S, 'pr-acct', 2024)); await refused(ledger.workQueue(S, 'pr-mgr', 2025)); await refused(ledger.workQueue(S, 'pr-idle', 2025)); await refused(ledger.workQueue(S, 'pr-other', 2025));
});
it('tax categories are listed for one kind of return and one practice', async () => {
  await db.pool.query(`INSERT INTO taxguard_b2t_categories(tenant_id, return_family, category_code, label, created_by) VALUES ('${T}', '1040', 'PR_B', 'B', 'pr-mgr'), ('${T}', '1040', 'PR_A', 'A', 'pr-mgr'), ('${T}', '1120', 'PR_C', 'C', 'pr-mgr')`);
  const store = new BookToTaxStore(pgRpc(db.pool));
  expect((await store.categories(T, 'pr-acct', '1040')).map(c => c.categoryCode)).toEqual(['PR_A', 'PR_B']);
  await refused(store.categories(T, 'pr-client', '1040')); await refused(store.categories(T, 'pr-other', '1040'));
});
it('a session needs an active person; staff need a confirmed second factor; a token is used once', async () => {
  const open = async (uid: string, hash: string, aal = 'aal2', factors = 1, tenant = T) => {
    const { error } = await pgRpc(db.pool).rpc('taxguard_create_session', { p_tenant: tenant, p_uid: uid, p_token_hash: hash.repeat(64), p_auth_time: Math.floor(Date.now() / 1000), p_expires_at: Date.now() + 3_600_000, p_aal: aal, p_verified_factor_count: factors });
    return error ? error.message : 'created';
  };
  expect(await open('pr-acct', 'a', 'aal1', 0)).toBe('STAFF_MFA_ENROLLMENT_REQUIRED');
  expect(await open('pr-acct', 'a', 'aal1', 1)).toBe('STAFF_MFA_REQUIRED');
  expect(await open('pr-acct', 'a', 'aal2', 1, T + '2')).toBe('SESSION_AUTHORITY_DENIED');
  expect(await open('pr-acct', 'a')).toBe('created'); expect(await open('pr-mgr', 'a')).toBe('SESSION_TOKEN_CONFLICT');
  await db.pool.query(`UPDATE taxguard_members SET status = 'suspended' WHERE uid = 'pr-idle'`);
  expect(await open('pr-idle', 'b')).toBe('SESSION_AUTHORITY_DENIED');
  expect((await db.pool.query(`SELECT uid FROM taxguard_sessions WHERE tenant_id = $1`, [T])).rows).toEqual([{ uid: 'pr-acct' }]);
  expect((await db.pool.query(`SELECT actor_uid FROM taxguard_audit_log WHERE tenant_id = $1 AND action = 'SESSION_CREATED'`, [T])).rows).toEqual([{ actor_uid: 'pr-acct' }]);
});
