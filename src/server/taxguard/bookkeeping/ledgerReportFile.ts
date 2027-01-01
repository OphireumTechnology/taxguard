import type { SavedReport } from './sqlLedgerStore';

/**
 * A stored report version as a spreadsheet file (CSV). It is written from the stored figures after their checksum was
 * verified, never from the current ledger, and it has no time of download: the same version always gives the same file.
 */
export interface LedgerReportFile { name: string; mediaType: 'text/csv'; content: string }
type Cell = string | number | undefined;

/** A spreadsheet would run a text such as "=1+1" as a formula, so such text gets an apostrophe in front. */
const cell = (value: Cell): string => {
  if (value === undefined) return '';
  if (typeof value === 'number') return value.toFixed(2);
  const text = /^\s*[=+\-@]|^[\t\r\n]/.test(value) ? "'" + value : value;
  return /[",\r\n;]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};
const count = (n: number) => String(n);

export function ledgerReportFile(clientId: string, r: SavedReport): LedgerReportFile {
  const p = r.statements.profitAndLoss, b = r.statements.balanceSheet, list = (items: { accountName: string; amount: number }[]): Cell[][] => items.map(i => ['  ' + i.accountName, i.amount]);
  const rows: Cell[][] = [
    ['Stored ledger report'], ['Client', clientId], ['Tax year', count(r.taxYear)], ['Version', count(r.version)], ['Up to', r.asOf], ['Saved', r.createdAt], ['Saved by', r.createdBy], ['Note', r.note ?? ''],
    ['Posted entries', count(r.postedEntries)], ['Entries waiting for review, not included', count(r.waitingEntries)], ['Checksum of the stored figures', r.checksum],
    ['Prepared from the books. Not audited and not a tax return.'], [],
    ['Profit and loss', 'Amount'], ['Revenue', p.grossRevenue], ['Cost of goods sold', p.costOfGoodsSold], ['Gross profit', p.grossProfit], ...list(p.operatingExpenses), ['Total operating expenses', p.totalOperatingExpenses],
    ['Operating income', p.operatingIncome], ['Other income and expenses', p.otherIncomeAndExpenses], ['Net income', p.netIncome], [],
    ['Balance sheet', 'Amount'], ...list(b.assets.currentAssets), ['Total current assets', b.assets.totalCurrentAssets], ...list(b.assets.fixedAssets), ['Total fixed assets', b.assets.totalFixedAssets], ['Total assets', b.assets.totalAssets],
    ...list(b.liabilities.currentLiabilities), ['Total current liabilities', b.liabilities.totalCurrentLiabilities], ...list(b.liabilities.longTermLiabilities), ['Total long-term liabilities', b.liabilities.totalLongTermLiabilities],
    ['Total liabilities', b.liabilities.totalLiabilities], ...list(b.equity.items), ['Net income of the year', b.equity.netIncomeCurrentPeriod], ['Total equity', b.equity.totalEquity], ['Balance sheet balanced', b.isBalanced ? 'Yes' : 'No'], [],
    ['Trial balance'], ['Account number', 'Account', 'Type', 'Beginning debit', 'Beginning credit', 'Period debit', 'Period credit', 'Ending debit', 'Ending credit'],
    ...r.trialBalance.items.map((i): Cell[] => [i.accountNumber, i.accountName, i.accountType, i.beginningDebit, i.beginningCredit, i.periodDebit, i.periodCredit, i.endingDebit, i.endingCredit]),
    ['Total', '', '', r.trialBalance.totalBeginningDebit, r.trialBalance.totalBeginningCredit, r.trialBalance.totalPeriodDebit, r.trialBalance.totalPeriodCredit, r.trialBalance.totalEndingDebit, r.trialBalance.totalEndingCredit],
    ['Trial balance balanced', r.trialBalance.isBalanced ? 'Yes' : 'No'],
  ];
  // The mark at the start makes spreadsheet programs read the names of accounts as UTF-8.
  return { name: `ledger-report-${r.taxYear}-version-${r.version}.csv`, mediaType: 'text/csv', content: '\uFEFF' + rows.map(row => row.map(cell).join(',')).join('\r\n') + '\r\n' };
}
