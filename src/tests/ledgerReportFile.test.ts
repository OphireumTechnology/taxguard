import { describe, expect, it } from 'vitest';
import { ledgerReportFile } from '../server/taxguard/bookkeeping/ledgerReportFile';
import { financialStatements, trialBalanceReport, type TrialBalanceRow } from '../server/taxguard/bookkeeping/ledgerReports';
import type { SavedReport } from '../server/taxguard/bookkeeping/sqlLedgerStore';

const row = (accountNumber: string, accountName: string, accountType: TrialBalanceRow['accountType'], debit: number, credit: number): TrialBalanceRow =>
  ({ accountId: accountNumber, accountNumber, accountName, accountType, beginningDebitCents: 0, beginningCreditCents: 0, periodDebitCents: debit, periodCreditCents: credit });
const report = (rows: TrialBalanceRow[], over: Partial<SavedReport> = {}): SavedReport => ({ reportId: 'r', taxYear: 2025, asOf: '2025-12-31', version: 4, postedEntries: 2, waitingEntries: 1, checksum: 'a'.repeat(64),
  createdBy: 'writer', createdRole: 'bookkeeper', createdAt: '2026-01-02T03:04:05Z', intact: true, trialBalance: trialBalanceReport('t', 'c', 2025, rows, '2026-01-02T03:04:05Z'), statements: financialStatements(rows), ...over });
const lines = (r: SavedReport) => ledgerReportFile('client-1', r).content.split('\r\n');

describe('stored ledger report as a file', () => {
  it('has the stored figures with two decimals, their checksum, and what was left out', () => {
    const rows = [row('1010', 'Cash', 'ASSET', 15025, 0), row('4010', 'Sales', 'REVENUE', 0, 20000), row('6070', 'Rent, office', 'EXPENSE', 4975, 0)], out = lines(report(rows));
    for (const l of ['Client,client-1', 'Version,4', 'Posted entries,2', '"Entries waiting for review, not included",1', 'Revenue,200.00', 'Net income,150.25', 'Total assets,150.25', 'Balance sheet balanced,Yes',
      '6070,"Rent, office",EXPENSE,0.00,0.00,49.75,0.00,49.75,0.00', 'Total,,,0.00,0.00,200.00,200.00,200.00,200.00', 'Checksum of the stored figures,' + 'a'.repeat(64)]) expect(out).toContain(l);
    expect(out.at(-1)).toBe(''); expect(ledgerReportFile('client-1', report(rows)).name).toBe('ledger-report-2025-version-4.csv');
  });
  it('is the same file every time', () => { const r = report([row('1010', 'Cash', 'ASSET', 1, 1)]); expect(ledgerReportFile('c', r)).toEqual(ledgerReportFile('c', r)); });
  it('never lets a name or note run as a formula, and keeps quotes and line breaks inside their cell', () => {
    const out = ledgerReportFile('c', report([row('1010', '=HYPERLINK("http://x.test")', 'ASSET', 0, 0), row('6000', '@SUM(1)', 'EXPENSE', 0, 0)], { note: '+1\n"quoted"' })).content;
    expect(out).toContain(`1010,"'=HYPERLINK(""http://x.test"")",ASSET`); expect(out).toContain(`Note,"'+1\n""quoted"""`);
    // Names are indented in the statements; a spreadsheet may drop that space.
    expect(out).toContain("'  @SUM(1),0.00"); expect(out).not.toMatch(/(^|,|\r\n)"?\s*[=+@]/);
  });
  it('writes a loss as a negative number, not as text', () => { expect(lines(report([row('1010', 'Cash', 'ASSET', 0, 5000), row('6070', 'Rent', 'EXPENSE', 5000, 0)]))).toContain('Net income,-50.00'); });
});
