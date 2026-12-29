import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA26EstimatedTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

function run(extra: Record<string, unknown>, evidence = true) {
  return runA26EstimatedTax({ scope: { tax_year: 2026 }, evidence: evidence ? [{ source_id: 'worksheet' }] : [] } as unknown as Parameters<typeof runA26EstimatedTax>[0], {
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

const receipt = { source_id: 'worksheet', amount_cents: 60000, tax_year: 2026 };
test('A26 reconciles receipts without crediting payments twice', () => {
  const data = run({ estimated_payments_cents: 60000, payment_receipts: [receipt] });
  assert.equal(data.receipt_minus_reported_cents, 0);
  assert.equal(data.remaining_due_cents, 140001);
  const conflict = run({ estimated_payments_cents: 60001, payment_receipts: [receipt] });
  assert.equal(conflict.receipt_minus_reported_cents, -1);
  assert.deepEqual(conflict.installments_cents, []);
  assert.equal(conflict.payment_authorized, false);
});
test('A26 rejects reused, unrelated, wrong-year and malformed receipts', () => {
  for (const patch of [{ source_id: 'other' }, { tax_year: 2025 }, { amount_cents: 0 }, { amount_cents: 1.2 }])
    assert.throws(() => run({ payment_receipts: [{ ...receipt, ...patch }] }), /INVALID_RECEIPT/);
  assert.throws(() => run({ payment_receipts: [receipt, receipt] }), /INVALID_RECEIPT/);
});
