import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA26EstimatedTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

function run(extra: Record<string, unknown>, evidence = true) {
  return runA26EstimatedTax({ evidence: evidence ? [{ source_id: 'worksheet' }] : [] } as unknown as Parameters<typeof runA26EstimatedTax>[0], {
    prior_year_tax_cents: 200001, prior_year_agi_cents: 7500000, projected_current_tax_cents: 400000,
    expected_withholding_cents: 0, estimated_payments_cents: 0, prior_return_full_year: true,
    married_filing_separately: true, ...extra,
  }).structured_data!;
}

test('credits payments against earliest periods without excess rounding', () => {
  assert.deepEqual(run({ estimated_payments_cents: 60000 }).installments_cents, [0, 40001, 50000, 50000]);
});
test('preserves zero targets and excludes short prior returns', () => {
  assert.equal(run({ prior_year_tax_cents: 0 }).remaining_due_cents, 0);
  assert.equal(run({ projected_current_tax_cents: 0 }).safe_harbor_target_cents, 0);
  assert.equal(run({ prior_return_full_year: false }).remaining_due_cents, 360000);
});
test('applies separate filer and withholding thresholds', () => {
  assert.equal(run({ prior_year_agi_cents: 7500001 }).remaining_due_cents, 220002);
  assert.equal(run({ projected_current_tax_cents: 99999 }).remaining_due_cents, 0);
  assert.equal(run({ projected_current_tax_cents: 100000 }).remaining_due_cents, 90000);
});
test('withholds proposals on gaps and rejects malformed values', () => {
  assert.deepEqual(run({}, false).installments_cents, []);
  assert.equal(run({ estimated_payments_cents: undefined }).remaining_due_cents, null);
  for (const value of [-1, 1.5, '0', Number.MAX_SAFE_INTEGER])
    assert.throws(() => run({ estimated_payments_cents: value }), /ESTIMATED_TAX_INVALID_AMOUNT/);
});
