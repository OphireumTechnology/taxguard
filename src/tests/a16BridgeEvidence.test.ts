import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA16BookToTax } from '../server/ai/workforce/batches/batch2Accounting';

const run = (fields: Record<string, unknown>) => runA16BookToTax(
  { evidence: [{ source_id: 'books' }] } as unknown as Parameters<typeof runA16BookToTax>[0],
  { book_net_income_cents: -100, ...fields },
);

test('A16 reconciles signed timing effects and retains per-input evidence', () => {
  const result = run({ business_meals_cents: 5, penalties_cents: 7, book_depreciation_cents: 20,
    tax_depreciation_cents: 50, adjustment_evidence: {
      book_net_income_cents: ['books'], book_depreciation_cents: ['books', 'books'],
    } });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(data.adjustment_bridge.map((x: { running_income_cents: number }) => x.running_income_cents),
    [-97, -90, -120]);
  assert.deepEqual(data.adjustment_bridge[2].inputs[0].evidence_source_ids, ['books']);
  assert.deepEqual(data.inputs_without_evidence, ['business_meals_cents', 'penalties_cents', 'tax_depreciation_cents']);
  assert.equal(data.advisory_taxable_income_cents, -120);
  assert.equal(data.authoritative_return_updated, false);
});
test('A16 rejects unknown sources, unknown fields and links to absent inputs', () => {
  for (const adjustment_evidence of [{ book_net_income_cents: ['other'] }, { fake: ['books'] },
    { penalties_cents: ['books'] }, null]) {
    assert.throws(() => run({ adjustment_evidence }), /INVALID_EVIDENCE/);
  }
});
test('A16 distinguishes omitted values from invalid cents and rejects unsafe running totals', () => {
  assert.equal(run({}).structured_data.advisory_taxable_income_cents, -100);
  for (const penalties_cents of [null, -1, 0.5, '1']) assert.throws(() => run({ penalties_cents }), /INVALID_ADJUSTMENT/);
  assert.throws(() => run({ book_net_income_cents: Number.MAX_SAFE_INTEGER, penalties_cents: 1,
    tax_depreciation_cents: 1 }), /OVERFLOW/);
});
