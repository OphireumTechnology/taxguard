import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA22Deduction } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (year: number, fields: Record<string, unknown>) => runA22Deduction(
  { scope: { tax_year: year }, evidence: [{ source_id: 'doc' }] } as unknown as Parameters<typeof runA22Deduction>[0],
  { filing_status: 'SINGLE', state_local_tax_paid_cents: 6000000, ...fields },
);
test('A22 uses year-specific SALT thresholds and floors', () => {
  assert.equal(run(2024, {}).structured_data.salt_cap_cents, 1000000);
  assert.equal(run(2025, { modified_agi_cents: 50000000 }).structured_data.salt_cap_cents, 4000000);
  assert.equal(run(2026, { modified_agi_cents: 50500000 }).structured_data.salt_cap_cents, 4040000);
  assert.equal(run(2026, { modified_agi_cents: 70000000 }).structured_data.salt_cap_cents, 1000000);
});
test('A22 halves the phased cap for separate filers', () => {
  const result = run(2025, { filing_status: 'MFS', modified_agi_cents: 26000000,
    deduction_evidence: { state_local_tax_paid_cents: 'doc' } });
  assert.equal(result.structured_data.total_itemized_cents, 1850000);
  assert.equal(result.status, 'REVIEW_REQUIRED');
});
test('A22 withholds unresolved totals and rejects invalid evidence and cents', () => {
  assert.equal(run(2026, {}).structured_data.total_itemized_cents, null);
  assert.equal(run(2027, {}).structured_data.total_itemized_cents, null);
  assert.equal(run(2024, {}).status, 'EVIDENCE_REQUIRED');
  assert.throws(() => run(2024, { deduction_evidence: { state_local_tax_paid_cents: 'other' } }), /INVALID_EVIDENCE/);
  assert.throws(() => run(2024, { mortgage_interest_cents: -1 }), /INVALID_AMOUNT/);
  assert.throws(() => run(2024, { mortgage_interest_cents: Number.MAX_SAFE_INTEGER }), /OVERFLOW/);
});

test('A22 separates linked and missing evidence after applying the cap', () => {
  const result = run(2024, { mortgage_interest_cents: 250,
    deduction_evidence: { mortgage_interest_cents: 'doc' } });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.equal(data.linked_candidate_subtotal_cents, 250);
  assert.equal(data.unlinked_candidate_subtotal_cents, 1000000);
  assert.deepEqual(data.candidates[0].review_reasons, ['MISSING_EVIDENCE', 'SALT_CAP_APPLIED']);
  assert.equal(data.filing_authorized, false);
  assert.equal(result.status, 'EVIDENCE_REQUIRED');
});
test('A22 keeps unresolved amounts out of subtotals and omits unrelated evidence', () => {
  const result = run(2026, { charitable_contributions_cents: 300 });
  assert.deepEqual(result.findings[0].evidence_source_ids, []);
  assert.equal(result.structured_data.candidate_amounts_complete, false);
  assert.equal(result.structured_data.unlinked_candidate_subtotal_cents, 300);
  assert.equal(result.structured_data.total_itemized_cents, null);
});
