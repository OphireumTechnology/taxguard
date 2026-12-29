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

const compareCredit = (amount: unknown, extra: Record<string, unknown> = {}) => runA23Credit(
  { scope: { tax_year: 2026 }, evidence: [{ source_id: 'calc' }] } as unknown as Parameters<typeof runA23Credit>[0],
  { qualifying_children_under_17: 1, filing_status: 'SINGLE', modified_agi_cents: 20000001,
    engine_source_id: 'calc', engine_pre_limit_ctc_cents: amount, ...extra },
);
test('A23 compares after phaseout without authorizing matched claims', () => {
  const result = compareCredit(215001);
  assert.equal(result.findings[0].code, 'CTC_ENGINE_MISMATCH');
  assert.equal(result.structured_data.screening_minus_engine_cents, -1);
  const match = compareCredit(215000);
  assert.equal(match.structured_data.reconciliation, 'MATCH');
  assert.equal(match.status, 'REVIEW_REQUIRED');
  assert.equal(match.structured_data.filing_authorized, false);
});
test('A23 rejects unlinked comparisons and never treats missing facts as zero', () => {
  assert.throws(() => compareCredit(0, { engine_source_id: 'other' }), /INVALID_ENGINE_SOURCE/);
  for (const value of [undefined, -1, 1.1, '0']) assert.throws(() => compareCredit(value), /INVALID_ENGINE_AMOUNT/);
  const partial = compareCredit(0, { modified_agi_cents: undefined });
  assert.equal(partial.structured_data.reconciliation, 'UNRESOLVED');
  assert.equal(partial.status, 'EVIDENCE_REQUIRED');
});
