import { describe, expect, it } from 'vitest';
import { MAX_BANK_ROWS, parseBankRows } from '../services/bankStatementRows';

const HEAD = 'Date,Description,Amount,Reference\n';
describe('bank export rows', () => {
  it('reads quoted fields, both date orders, thousands, brackets for money out and optional references', () => {
    expect(parseBankRows('\uFEFF' + HEAD + '2025-03-01,"Rent, ""north"" office",-1,250.00\r\n'.replace('-1,250.00', '"-1,250.00"') + '3/9/2025,Deposit,$90.5,B-7\n\n2025-03-10,Fee,(12.00),\n').rows).toEqual([
      { transactionDate: '2025-03-01', description: 'Rent, "north" office', amount: -1250 }, { transactionDate: '2025-03-09', description: 'Deposit', amount: 90.5, externalTransactionId: 'B-7' },
      { transactionDate: '2025-03-10', description: 'Fee', amount: -12 }]);
    expect(parseBankRows('Transaction ID;Amount;Memo;Date\nx1;5;Synthetic;2025-01-02').rows).toEqual([{ transactionDate: '2025-01-02', description: 'Synthetic', amount: 5, externalTransactionId: 'x1' }]);
  });
  it.each(['2025-02-30,A,1', '13/01/2025,A,1', '01.02.2025,A,1', ',A,1', '2025-01-01,,1', '2025-01-01,A,', '2025-01-01,A,0', '2025-01-01,A,1.005', '2025-01-01,A,1e3', '2025-01-01,A,"1,23"', '2025-01-01,A,(5', '2025-01-01,A,-(5)',
    `2025-01-01,${'x'.repeat(501)},1`, '2025-01-01,A,1,' + 'r'.repeat(129)])('refuses the whole file for a wrong line: %s', line => {
    const result = parseBankRows(HEAD + '2025-01-01,Good,1,ok\n' + line);
    expect(result.rows).toEqual([]); expect(result.errors).toEqual([expect.stringMatching(/^Transaction 2: /)]);
  });
  it('explains missing columns, no rows, an open quotation, a repeated reference and too many rows', () => {
    const error = (text: string) => { const r = parseBankRows(text); expect(r.rows).toEqual([]); return r.errors.join(' '); };
    expect(error('')).toMatch(/must name the columns/); expect(error('Date,Debit,Credit\n2025-01-01,1,')).toMatch(/must name the columns/);
    expect(error(HEAD)).toMatch(/no transactions/); expect(error(HEAD + '2025-01-01,"open,1')).toMatch(/not closed/);
    expect(error(HEAD + '2025-01-01,A,1,r\n2025-01-02,B,2,r')).toMatch(/Transaction 2: the reference appears twice/);
    expect(error(HEAD + '2025-01-01,A,1\n'.repeat(MAX_BANK_ROWS + 1))).toMatch(/at most 1000/);
  });
});
