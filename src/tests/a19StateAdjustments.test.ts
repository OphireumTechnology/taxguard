import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA19StateTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>) => runA19StateTax(
  { scope: { tax_year: 2026 }, evidence: [{ source_id: 'doc' }] } as unknown as Parameters<typeof runA19StateTax>[0],
  { resident_state: ' ca ', income_source_states: ['CA', ' ny ', 'NY'], ...fields },
);
const row = { adjustment_id: 'a', state: 'NY', kind: 'ADDITION', amount_cents: 50, source_id: 'doc' };

test('A19 groups signed adjustments and deduplicates jurisdictions', () => {
  const result = run({ state_adjustments: [row, { ...row, adjustment_id: 'b', kind: 'SUBTRACTION', amount_cents: 80 }] });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.deepEqual(data.non_resident_states, ['NY']);
  assert.equal(data.checklist[1].net_adjustment_cents, -30);
  assert.equal(data.checklist[0].net_adjustment_cents, 0);
  assert.equal(data.filing_determined, false);
  assert.equal(result.status, 'REVIEW_REQUIRED');
});
test('A19 leaves residency unresolved and rejects invalid jurisdictions', () => {
  const result = run({ resident_state: ' ' });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.non_resident_states, []);
  assert.throws(() => run({ income_source_states: ['ZZ'] }), /INVALID_JURISDICTION/);
});
test('A19 rejects unauthorized evidence, duplicates, unrelated states and overflow', () => {
  assert.throws(() => run({ state_adjustments: [{ ...row, source_id: 'other' }] }), /INVALID_EVIDENCE/);
  assert.throws(() => run({ state_adjustments: [row, row] }), /INVALID_ADJUSTMENT/);
  assert.throws(() => run({ state_adjustments: [{ ...row, state: 'TX' }] }), /INVALID_ADJUSTMENT/);
  assert.throws(() => run({ state_adjustments: [row, { ...row, adjustment_id: 'b', amount_cents: Number.MAX_SAFE_INTEGER }] }), /OVERFLOW/);
});

test('A19 keeps offsetting amounts visible only in the affected jurisdiction', () => {
  const result = run({ state_adjustments: [row, { ...row, adjustment_id: 'b', kind: 'SUBTRACTION' }] });
  const [ca, ny] = JSON.parse(JSON.stringify(result.structured_data.checklist));
  assert.equal(ny.additions_cents, 50);
  assert.equal(ny.subtractions_cents, 50);
  assert.equal(ny.net_adjustment_cents, 0);
  assert.ok(ny.review_items.includes('RECONCILE_OFFSETTING_ADJUSTMENTS'));
  assert.equal(ca.additions_cents, 0);
  assert.ok(!ca.review_items.includes('RECONCILE_OFFSETTING_ADJUSTMENTS'));
});

test('A19 rejects gross overflow even when an offset keeps the net safe', () => {
  assert.throws(() => run({ state_adjustments: [
    row, { ...row, adjustment_id: 'b', kind: 'SUBTRACTION' },
    { ...row, adjustment_id: 'c', amount_cents: Number.MAX_SAFE_INTEGER },
  ] }), /STATE_ADJUSTMENT_OVERFLOW/);
});
