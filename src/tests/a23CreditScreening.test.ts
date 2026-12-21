import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA23Credit } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (year: number, fields: Record<string, unknown>) => runA23Credit(
  { scope: { tax_year: year }, evidence: [] } as unknown as Parameters<typeof runA23Credit>[0],
  { qualifying_children_under_17: 1, filing_status: 'SINGLE', modified_agi_cents: 20000000, ...fields },
);
test('A23 applies the annual amount and rounds excess income upward by step', () => {
  assert.equal(run(2024, {}).structured_data.advisory_ctc_cents, 200000);
  assert.equal(run(2025, {}).structured_data.advisory_ctc_cents, 220000);
  for (const [excess, expected] of [[0,220000],[1,215000],[100000,215000],[100001,210000],[5000000,0]]) {
    assert.equal(run(2026, { filing_status: 'MFJ', modified_agi_cents: 40000000 + excess }).structured_data.advisory_ctc_cents, expected);
  }
});
test('A23 withholds unsupported and incomplete estimates', () => {
  for (const result of [run(2027, {}), run(2025, { modified_agi_cents: undefined, agi_cents: 0 }),
    run(2026, { filing_status: '' }), run(2025, { qualifying_children_under_17: undefined })]) {
    assert.equal(result.status, 'EVIDENCE_REQUIRED');
    assert.equal(result.structured_data.advisory_ctc_cents, null);
  }
});
test('A23 rejects invalid counts, overflow and malformed income', () => {
  for (const count of [-1, 0.5, Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => run(2025, { qualifying_children_under_17: count }), /CREDIT_/);
  }
  assert.throws(() => run(2026, { modified_agi_cents: '0' }), /INVALID_INCOME/);
});
