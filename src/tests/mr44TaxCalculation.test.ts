import { beforeAll, describe, expect, it } from 'vitest';
import { LedgerService } from '../server/accounting/ledgerService';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { TaxCalculationEngine, type FilingStatus } from '../server/tax/taxCalculationEngine';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';

const S = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001' };
const preparer = { actorUid: 'usr-staff-01', actorRole: 'accountant' }, reviewer = { actorUid: 'usr-reviewer-01', actorRole: 'reviewer' };
let db: DbClient; let tax: TaxCalculationEngine; let ledger: LedgerService; let cash = '', sales = '', rent = '';
beforeAll(async () => {
  db = await createPgAdapter({ pgliteDir: 'memory://' }); await ensureSchema(db); await seedDatabase(db);
  tax = new TaxCalculationEngine(db); ledger = new LedgerService(db);
  await new LiveWorkflowRepository(db).getOrCreateCase(S.tenantId, S.clientId, 2025);
  const account = async (accountCode: string, accountType: any) => (await ledger.createAccount({ ...S, accountCode, accountName: `Synthetic ${accountCode}`, accountType, actorUid: preparer.actorUid })).accountId;
  cash = await account('Z100', 'ASSET'); sales = await account('Z400', 'REVENUE'); rent = await account('Z600', 'EXPENSE');
});
const draft = (taxYear: number, amount: number, debit = cash, credit = sales) => ledger.postJournalEntry({ ...S, ...preparer, taxYear, entryDate: `${taxYear}-06-10`, memo: 'Synthetic entry',
  lines: [{ accountId: debit, debitAmount: amount, creditAmount: 0 }, { accountId: credit, debitAmount: 0, creditAmount: amount }] as any });
const post = async (...args: Parameters<typeof draft>) => { const entry = await draft(...args); await ledger.approveJournalEntry({ ...S, ...reviewer, entryId: entry.entryId }); return entry.entryId as string; };

describe.each(['1120-S', '1065'] as const)('company return %s from the ledger', formType => {
  const income = async () => { const { calculation: c } = await tax.calculateFromCertifiedRecords({ ...S, ...preparer, taxYear: 2025, formType }) as any; return [c.grossReceipts, c.totalExpenses, c.ordinaryBusinessIncome, c.calculationStatus]; };
  it('counts posted entries of the year only: no draft, no other year, and a reversed entry cancels', async () => {
    const [g, e] = (await income()) as number[];
    await post(2025, 1000); await post(2025, 300, rent, cash);
    expect(await income()).toEqual([g + 1000, e + 300, g - e + 700, 'CALCULATED']);
    await draft(2025, 50_000); await post(2024, 70_000);
    expect(await income()).toEqual([g + 1000, e + 300, g - e + 700, 'CALCULATED']);
    const wrong = await post(2025, 9000);
    expect((await income())[0]).toBe(g + 10_000);
    await ledger.reverseJournalEntry({ ...S, ...reviewer, entryId: wrong, reason: 'Synthetic wrong entry' } as any);
    expect(await income()).toEqual([g + 1000, e + 300, g - e + 700, 'CALCULATED']);
    // The same figures as the trial balance of the year.
    const books = await ledger.getTrialBalanceAndStatements(S.tenantId, S.clientId, 2025) as any;
    expect(JSON.stringify(books)).toContain(String(g - e + 700));
  });
});

describe('a person\'s return that may owe a tax that is not worked out is not finished', () => {
  const reasons = async (filingStatus: FilingStatus, amounts: Record<string, number>) => {
    const { calculation: c } = await tax.calculateFromCertifiedRecords({ ...S, ...preparer, taxYear: 2025, filingStatus, ...amounts }) as any;
    expect(c.calculationStatus).toBe('PROVISIONAL'); return c.provisionalReasons.filter((r: string) => r !== 'AMOUNTS_WITHOUT_CERTIFIED_EVIDENCE');
  };
  it.each([['SINGLE', 200_000], ['HEAD_OF_HOUSEHOLD', 200_000], ['MARRIED_FILING_JOINTLY', 250_000], ['MARRIED_FILING_SEPARATELY', 125_000]] as const)('%s above %i', async (status, limit) => {
    expect(await reasons(status, { wagesSalariesTips: limit })).toEqual([]);
    expect(await reasons(status, { wagesSalariesTips: limit + 0.01 })).toEqual(['ADDITIONAL_MEDICARE_TAX_NOT_COMPUTED']);
    expect(await reasons(status, { wagesSalariesTips: limit - 100, taxableInterest: 100 })).toEqual([]);
    expect(await reasons(status, { wagesSalariesTips: limit - 100, taxableInterest: 100.01 })).toEqual(['NET_INVESTMENT_INCOME_TAX_NOT_COMPUTED']);
  });
  it('a profit just above $400 whose net earnings are below $400', async () => {
    expect(await reasons('SINGLE', { businessIncome: 400 })).toEqual([]);
    expect(await reasons('SINGLE', { businessIncome: 433.12 })).toEqual(['SELF_EMPLOYMENT_THRESHOLD_NOT_VERIFIED']);
    expect(await reasons('SINGLE', { businessIncome: 433.14 })).toEqual([]);
  });
});
