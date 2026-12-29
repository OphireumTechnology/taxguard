import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA25PayrollTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>) => runA25PayrollTax(
  { scope: { tax_year: 2026 }, evidence: [{ source_id: '941' }, { source_id: 'register' }] } as unknown as Parameters<typeof runA25PayrollTax>[0],
  { form_941_total_wages_cents: 400, form_w3_total_wages_cents: 400,
    form_w3_federal_withholding_cents: 40, ...fields },
);
const rows = [1, 2, 3, 4].map(quarter => ({
  tax_year: 2026, quarter, form_941_source_id: '941', payroll_source_id: 'register',
  form_941_wages_cents: 100, payroll_wages_cents: 100,
  form_941_federal_withholding_cents: 10, payroll_federal_withholding_cents: 10,
}));
test('A25 catches offsetting quarter errors even when annual totals match', () => {
  assert.equal(run({ quarterly_payroll: rows }).status, 'ADVISORY');
  const result = run({ quarterly_payroll: rows.map(row => ({ ...row,
    payroll_federal_withholding_cents: row.quarter === 1 ? 9 : row.quarter === 2 ? 11 : 10 })) });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.affected_quarters, [1, 2]);
});
test('A25 separates incomplete coverage from annual discrepancies', () => {
  assert.equal(run({}).status, 'EVIDENCE_REQUIRED');
  assert.equal(run({ quarterly_payroll: rows.slice(1) }).structured_data.federal_withholding_variance_cents, null);
  const result = run({ quarterly_payroll: rows, form_w3_federal_withholding_cents: 42 });
  assert.equal(result.structured_data.federal_withholding_variance_cents, -2);
  assert.equal(result.status, 'REVIEW_REQUIRED');
});
test('A25 rejects duplicate quarters, other years, invalid evidence and unsafe cents', () => {
  for (const patch of [{ quarter: 1 }, { tax_year: 2025 }, { payroll_source_id: 'other' },
    { payroll_wages_cents: 0.1 }, { form_941_wages_cents: Number.MAX_SAFE_INTEGER }]) {
    assert.throws(() => run({ quarterly_payroll: [rows[0], { ...rows[1], ...patch }] }), /PAYROLL_INVALID/);
  }
});

test('A25 quantifies opposing differences and compares register totals directly with W-3', () => {
  const data = run({ quarterly_payroll: rows.map(row => ({ ...row,
    payroll_wages_cents: [110, 93, 100, 100][row.quarter - 1],
    payroll_federal_withholding_cents: row.quarter === 2 ? 8 : 10 })) }).structured_data;
  assert.equal(data.register_minus_w3_wages_cents, 3);
  assert.equal(data.register_minus_w3_withholding_cents, -2);
  assert.equal(data.observed_absolute_wage_variance_cents, 17);
  assert.equal(data.observed_absolute_withholding_variance_cents, 2);
  assert.equal(data.offsetting_quarter_variances, true);
});
test('A25 withholds incomplete register comparisons and rejects unsafe register totals', () => {
  const partial = run({ quarterly_payroll: rows.slice(1) }).structured_data;
  assert.equal(partial.register_minus_w3_wages_cents, null);
  assert.equal(partial.register_minus_w3_withholding_cents, null);
  assert.throws(() => run({ quarterly_payroll: rows.map(row => ({
    ...row, payroll_wages_cents: Number.MAX_SAFE_INTEGER,
  })) }), /INVALID_CENTS/);
});
