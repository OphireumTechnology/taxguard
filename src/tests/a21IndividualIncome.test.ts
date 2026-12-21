import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA21IndividualTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>, tax_year = 2026) => runA21IndividualTax(
  { scope: { tax_year }, evidence: [] } as unknown as Parameters<typeof runA21IndividualTax>[0],
  { w2_wages_cents: 20000, schedule_c_net_cents: 40000, investment_income_cents: -100, ...fields },
);
test('Schedule C alone cannot establish Schedule SE applicability', () => {
  assert.equal(run({}).structured_data.schedule_se_required, null);
  assert.equal(run({}).status, 'REVIEW_REQUIRED');
  assert.equal(run({ schedule_se_line_4c_cents: 40000 }, 2027).structured_data.schedule_se_required, null);
});
test('A21 checks each 2026 threshold without counting income twice', () => {
  const below = { schedule_se_line_4c_cents: 39999, church_employee_income_cents: 10827 };
  assert.equal(run(below).structured_data.schedule_se_required, false);
  for (const fields of [{ schedule_se_line_4c_cents: 40000 }, { church_employee_income_cents: 10828 }]) {
    const result = run(fields);
    assert.equal(result.structured_data.schedule_se_required, true);
    assert.equal(result.structured_data.total_income_cents, 59900);
  }
});
test('A21 rejects malformed amounts and unsafe totals', () => {
  for (const value of [-1, null, '0', 1.5]) assert.throws(() => run({ w2_wages_cents: value }), /INVALID_CENTS/);
  assert.throws(() => run({ w2_wages_cents: Number.MAX_SAFE_INTEGER }), /OVERFLOW/);
});
