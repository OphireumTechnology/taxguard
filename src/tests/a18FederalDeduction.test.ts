import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA18FederalTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (tax_year: number, filing_status: unknown, fields: Record<string, unknown> = {}) =>
  runA18FederalTax({ evidence: [], scope: { tax_year } } as unknown as Parameters<typeof runA18FederalTax>[0],
    { gross_income_cents: 5000000, filing_status, ...fields });

test('A18 uses IRS base amounts by case year and filing status', () => {
  for (const [year, ...amounts] of [[2024,14600,29200,14600,21900],
    [2025,15750,31500,15750,23625], [2026,16100,32200,16100,24150]]) {
    ['SINGLE','MFJ','MFS','HOH'].forEach((status, index) =>
      assert.equal(run(year, status).structured_data.standard_deduction_cents, amounts[index] * 100));
  }
});
test('A18 compares both scenarios and preserves negative AGI', () => {
  const data = run(2026, 'single', { itemized_deductions_cents: 1600000 }).structured_data;
  assert.equal(data.recommended_method, 'STANDARD');
  assert.equal(data.standard_taxable_income_cents, 3390000);
  assert.equal(data.itemized_taxable_income_cents, 3400000);
  const loss = run(2025, 'MFJ', { above_the_line_adjustments_cents: 5000001 }).structured_data;
  assert.equal(loss.agi_cents, -1);
  assert.equal(loss.taxable_income_cents, 0);
});
test('A18 routes missing status to review and rejects invalid amounts', () => {
  assert.equal(run(2025, undefined).status, 'REVIEW_REQUIRED');
  for (const value of [-1, 0.5, '10', null]) {
    assert.throws(() => run(2026, 'HOH', { itemized_deductions_cents: value }), /INVALID_DEDUCTION/);
  }
});
