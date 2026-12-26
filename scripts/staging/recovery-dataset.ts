import type pg from 'pg';
import { pgRpc } from '../../src/tests-db/harness';
import { SqlLedgerStore } from '../../src/server/taxguard/bookkeeping/sqlLedgerStore';
import { BillingError, BillingStore } from '../../src/server/taxguard/billing/billingStore';

/** Synthetic work of two practices, made through the production functions, for the recovery rehearsals. */
const A = 'recoveryA', B = 'recoveryB', C = 'clientA', YEAR = 2025, scope = { tenantId: A, clientId: C };
const cash = '00000000-0000-4000-8000-0000000ac010', sales = '00000000-0000-4000-8000-0000000ac040';
const entry = (key: string, amount: number, day: number) => ({ idempotencyKey: key, taxYear: YEAR, postingDate: `${YEAR}-03-${String(day).padStart(2, '0')}`, description: 'Synthetic recovery sale',
  lines: [{ accountId: cash, debit: amount, credit: 0 }, { accountId: sales, debit: 0, credit: amount }] });
const fail = (code: string): never => { throw new Error(code); };

export async function loadRecoveryDataset(pool: pg.Pool, entries = 400) {
  await pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${A}', 'Synthetic A'), ('${B}', 'Synthetic B');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${A}', '${C}', 'ownerA', 'Synthetic client A'), ('${B}', 'clientB', 'ownerB', 'Synthetic client B');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) SELECT '${A}', 'bulk' || i, 'bulk-owner' || i, 'Synthetic client ' || i FROM generate_series(1, 500) i;
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ('${A}', 'managerA', 'practice_manager', 'active', NULL), ('${A}', 'approverA', 'admin', 'active', NULL),
      ('${A}', 'ownerA', 'client', 'active', '${C}'), ('${B}', 'ownerB', 'client', 'active', 'clientB'), ('${B}', 'adminB', 'admin', 'active', NULL);`);
  const rpc = pgRpc(pool), ledger = new SqlLedgerStore(rpc), billing = new BillingStore(rpc);
  await ledger.createAccounts(scope, 'approverA', [{ id: cash, accountNumber: '1010', accountName: 'Cash', accountType: 'ASSET', accountSubtype: 'BANK' } as any,
    { id: sales, accountNumber: '4010', accountName: 'Sales', accountType: 'REVENUE', accountSubtype: 'SALES' } as any]);
  for (let i = 0; i < entries; i++) await ledger.postEntry(scope, 'approverA', entry(`recovery-entry-${i}`, 10.01, 1 + i % 28));
  const report = await ledger.saveReport(scope, 'approverA', YEAR, { note: 'Before the backup', idempotencyKey: 'recovery-report-1' });
  await billing.upsertService(A, 'managerA', { serviceCode: 'RECOVERY-1', name: 'Synthetic recovery service', category: 'INDIVIDUAL_TAX', billingMethod: 'FLAT_FEE', baseFee: '125.50' });
  const { invoiceId } = await billing.createInvoice(A, C, 'managerA', 'recovery-invoice-1', { dueDate: '2026-12-31' });
  const line = await billing.addLine(A, C, 'managerA', invoiceId, { serviceCode: 'RECOVERY-1', quantity: '2' }, 'recovery-line-1');
  const submitted = await billing.transition(A, C, 'managerA', invoiceId, 'submit', line.rowVersion);
  await billing.transition(A, C, 'approverA', invoiceId, 'approve', submitted.rowVersion);
  await pool.query(`SELECT taxguard_security_record('${A}', NULL, gen_random_uuid(), 'AUTH_FAILURE', 'warning')`);
  return { reportId: report.reportId, invoiceId, balance: Math.round(entries * 1001) / 100, entries };
}

/** The restored copy must work, not only compare equal. Writes to the copy. */
export async function exerciseRestored(pool: pg.Pool, expected: Awaited<ReturnType<typeof loadRecoveryDataset>>) {
  const rpc = pgRpc(pool), ledger = new SqlLedgerStore(rpc), billing = new BillingStore(rpc);
  const report = await ledger.getReport(scope, 'approverA', expected.reportId);
  if (!report.intact || report.postedEntries !== expected.entries || report.statements.profitAndLoss.netIncome !== expected.balance) fail('RECOVERY_REPORT_DIFFERS');
  const replayed = await ledger.postEntry(scope, 'approverA', entry('recovery-entry-0', 10.01, 1));
  if (!replayed.replayed) fail('RECOVERY_IDEMPOTENCY_LOST');
  const next = await ledger.postEntry(scope, 'approverA', entry('recovery-after-restore', 5, 2));
  if (Number(next.entryNumber.replace(/\D/g, '')) !== expected.entries + 1) fail('RECOVERY_NUMBERING_BROKEN');
  if ((await ledger.saveReport(scope, 'approverA', YEAR, { idempotencyKey: 'recovery-report-2' })).version !== 2) fail('RECOVERY_REPORT_VERSION_BROKEN');
  const invoices = await billing.list(A, C, 'ownerA');
  if (invoices.length !== 1 || invoices[0].invoiceId !== expected.invoiceId || invoices[0].total !== '251.00') fail('RECOVERY_BILLING_DIFFERS');
  const foreign = await billing.list(B, 'clientB', 'ownerA').then(() => 'ANSWERED', e => e instanceof BillingError ? e.code : fail('RECOVERY_ISOLATION_UNKNOWN'));
  if (foreign !== 'BILLING_ACCESS_DENIED') fail('RECOVERY_ISOLATION_LOST');
  if (await ledger.getReport({ tenantId: B, clientId: 'clientB' }, 'adminB', expected.reportId).then(() => true, () => false)) fail('RECOVERY_ISOLATION_LOST');
  for (const statement of ['UPDATE taxguard_ledger_report_versions SET note = NULL', 'DELETE FROM taxguard_ledger_report_versions', `DELETE FROM taxguard_audit_log WHERE tenant_id = '${A}'`])
    if (await pool.query(statement).then(() => true, () => false)) fail('RECOVERY_IMMUTABILITY_LOST');
}
