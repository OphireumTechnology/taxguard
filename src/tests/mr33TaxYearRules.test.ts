import { describe, expect, it } from 'vitest';
import type { DbClient } from '../server/db/postgres';
import { TaxCalculationEngine } from '../server/tax/taxCalculationEngine';

/** The engine only reads facts and writes the result, so a recording stand-in for the database is enough here. */
function engine(facts: Array<{ category: string; normalized_value: string }>) {
  const query = async (sql: string) => ({ rows: sql.includes('FROM taxguard_reviewed_facts') ? facts.map((f, i) => ({ record_id: String(i), ...f })) : sql.includes('RETURNING calculation_id') ? [{ calculation_id: 'calc_1' }] : [], rowCount: 0 });
  return new TaxCalculationEngine({ engine: 'pglite', query, withTransaction: async (fn: any) => fn({ query }) } as unknown as DbClient);
}
const base = { tenantId: 't', clientId: 'c', actorUid: 'u', actorRole: 'accountant' };

describe('Form 1040 year rules', () => {
  it('uses the 2025 standard deduction as raised by Public Law 119-21', async () => {
    const one = async (filingStatus: any) => (await engine([{ category: 'wages', normalized_value: '50000' }]).calculateFromCertifiedRecords({ ...base, taxYear: 2025, filingStatus })).calculation as any;
    expect((await one('SINGLE')).deductionAmount).toBe(15750);
    expect((await one('MARRIED_FILING_JOINTLY')).deductionAmount).toBe(31500);
    expect((await one('HEAD_OF_HOUSEHOLD')).deductionAmount).toBe(23625);
    // 34,250 taxable: 1,192.50 + 12% of 22,325
    expect(await one('SINGLE')).toMatchObject({ taxableIncome: 34250, taxCalculated: 3871.5, calculationStatus: 'CALCULATED' });
  });
  it.each([2024, 2026])('refuses %i instead of applying 2025 brackets', async (taxYear) => {
    await expect(engine([]).calculateFromCertifiedRecords({ ...base, taxYear })).rejects.toMatchObject({ code: 'TAX_YEAR_UNSUPPORTED', status: 422 });
  });
  it('marks typed-in amounts as provisional', async () => {
    const r = await engine([]).calculateFromCertifiedRecords({ ...base, taxYear: 2025, filingStatus: 'SINGLE', wagesSalariesTips: 50000 });
    expect(r.calculation).toMatchObject({ calculationStatus: 'PROVISIONAL', provisionalReasons: ['AMOUNTS_WITHOUT_CERTIFIED_EVIDENCE'] });
  });

  it.each([['wagesSalariesTips', -1], ['taxableInterest', 'abc'], ['totalWithholding', Infinity], ['totalCredits', -5], ['itemizedDeductions', 1e13], ['businessIncome', Number.NaN]])(
    'refuses %s = %s instead of calculating with it', async (key, value) => {
      await expect(engine([]).calculateFromCertifiedRecords({ ...base, taxYear: 2025, filingStatus: 'SINGLE', [key]: value } as any)).rejects.toMatchObject({ code: 'INVALID_TAX_AMOUNT', status: 400 });
    });
});
