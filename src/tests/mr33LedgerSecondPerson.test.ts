import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { LedgerService } from '../server/accounting/ledgerService';

const S = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001' };
const preparer = { actorUid: 'usr-bookkeeper-01', actorRole: 'bookkeeper' };
const reviewer = { actorUid: 'usr-reviewer-01', actorRole: 'reviewer' };
let db: DbClient; let ledger: LedgerService; let lines: Array<{ accountId: string; debitAmount: number; creditAmount: number }>;

const draft = (memo = 'Synthetic entry') => ledger.postJournalEntry({ ...S, ...preparer, taxYear: 2025, entryDate: '2025-06-10', memo, lines });
const totals = async () => (await ledger.getTrialBalanceAndStatements(S.tenantId, S.clientId, 2025)).trialBalance.totalDebits;

describe('a second person posts journal entries and finalizes reconciliations', () => {
  beforeAll(async () => {
    db = await createPgAdapter({ pgliteDir: 'memory://' });
    await ensureSchema(db); await seedDatabase(db);
    ledger = new LedgerService(db);
    const coa = await ledger.listChartOfAccounts(S.tenantId, S.clientId);
    const [cash, revenue] = ['1000', '4000'].map(code => coa.find(a => a.accountCode === code)!.accountId);
    lines = [{ accountId: cash, debitAmount: 250, creditAmount: 0 }, { accountId: revenue, debitAmount: 0, creditAmount: 250 }];
  });
  afterAll(() => db.close());

  it('keeps a new entry out of the books until someone else approves it', async () => {
    const before = await totals();
    const entry = await draft();
    expect(entry.status).toBe('DRAFT');
    expect(await totals()).toBe(before);
    await expect(ledger.approveJournalEntry({ ...S, ...preparer, entryId: entry.entryId })).rejects.toMatchObject({ code: 'REVIEWER_REQUIRED', status: 403 });
    const own = await ledger.postJournalEntry({ ...S, ...reviewer, taxYear: 2025, entryDate: '2025-06-10', memo: 'Entered by a reviewer', lines });
    await expect(ledger.approveJournalEntry({ ...S, ...reviewer, entryId: own.entryId })).rejects.toMatchObject({ code: 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN', status: 403 });
    await ledger.discardDraftEntry({ ...S, ...reviewer, entryId: own.entryId, reason: 'synthetic cleanup' });
    await expect(ledger.approveJournalEntry({ ...S, actorUid: 'usr-staff-01', actorRole: 'accountant', entryId: entry.entryId })).rejects.toMatchObject({ code: 'REVIEWER_REQUIRED', status: 403 });
    const posted = await ledger.approveJournalEntry({ ...S, ...reviewer, entryId: entry.entryId });
    expect(posted).toMatchObject({ status: 'POSTED', postedBy: 'usr-reviewer-01', preparedBy: 'usr-bookkeeper-01' });
    expect(Number(await totals())).toBe(Number(before) + 250);
    await expect(ledger.approveJournalEntry({ ...S, ...reviewer, entryId: entry.entryId })).rejects.toMatchObject({ code: 'ENTRY_NOT_DRAFT', status: 409 });
  });

  it('approves an entry once, even when two reviewers press at the same time', async () => {
    const entry = await draft('Concurrent approval');
    const results = await Promise.allSettled([reviewer, { actorUid: 'usr-manager-01', actorRole: 'practice_manager' }]
      .map(actor => ledger.approveJournalEntry({ ...S, ...actor, entryId: entry.entryId })));
    expect(results.map(r => r.status).sort()).toEqual(['fulfilled', 'rejected']);
  });

  it('discards a draft with an audit record, and never reverses one', async () => {
    const entry = await draft('Mistaken draft');
    await expect(ledger.reverseJournalEntry({ ...S, ...reviewer, entryId: entry.entryId, reason: 'synthetic reason' })).rejects.toMatchObject({ code: 'ENTRY_NOT_POSTED', status: 409 });
    await ledger.discardDraftEntry({ ...S, ...preparer, entryId: entry.entryId, reason: 'entered twice' });
    expect((await db.query('SELECT 1 FROM taxguard_journal_entries WHERE entry_id = $1', [entry.entryId])).rows).toHaveLength(0);
    const audit = await db.query<{ details: any }>("SELECT details FROM taxguard_audit_log WHERE action = 'JOURNAL_DRAFT_DISCARDED' AND target_id = $1", [entry.entryId]);
    expect(audit.rows[0].details).toMatchObject({ reason: 'entered twice', total: '250.00' });
  });

  it('lets only a reviewer reverse a posted entry', async () => {
    const entry = await ledger.approveJournalEntry({ ...S, ...reviewer, entryId: (await draft('To reverse')).entryId });
    await expect(ledger.reverseJournalEntry({ ...S, ...preparer, entryId: entry.entryId, reason: 'synthetic reason' })).rejects.toMatchObject({ code: 'REVIEWER_REQUIRED', status: 403 });
    await ledger.reverseJournalEntry({ ...S, ...reviewer, entryId: entry.entryId, reason: 'synthetic reason' });
  });

  it('finalizes a balanced reconciliation only by a second person', async () => {
    const rec = { ...S, ...preparer, taxYear: 2025, category: 'Synthetic bank', statementBalance: 100, bookBalance: 100 };
    await expect(ledger.createOrFinalizeReconciliation({ ...rec, finalize: true })).rejects.toMatchObject({ code: 'SECOND_PERSON_REQUIRED', status: 409 });
    const balanced = await ledger.createOrFinalizeReconciliation(rec);
    expect(balanced.status).toBe('BALANCED');
    await expect(ledger.finalizeReconciliation({ ...S, ...preparer, reconciliationId: balanced.reconciliationId })).rejects.toMatchObject({ code: 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN' });
    expect(await ledger.finalizeReconciliation({ ...S, ...reviewer, reconciliationId: balanced.reconciliationId })).toMatchObject({ status: 'FINALIZED', finalizedBy: 'usr-reviewer-01' });
    const off = await ledger.createOrFinalizeReconciliation({ ...rec, bookBalance: 90 });
    await expect(ledger.finalizeReconciliation({ ...S, ...reviewer, reconciliationId: off.reconciliationId })).rejects.toMatchObject({ code: 'RECONCILIATION_VARIANCE_OPEN' });
  });
});
