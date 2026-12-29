import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA17TaxResearch } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>) => runA17TaxResearch(
  { evidence: [], scope: { tax_year: 2024 } } as unknown as Parameters<typeof runA17TaxResearch>[0],
  { tax_issue: 'Expense review', ...fields },
);
test('A17 never trusts caller approval and deduplicates citations', () => {
  const result = run({ authority_citations: [' A ', 'A'], authority_verified: true,
    position_approved: true, jurisdiction: 'US', research_date: '2024-02-29' });
  assert.deepEqual(result.authority_citations, ['A']);
  assert.equal(result.structured_data.authority_verified, false);
  assert.equal(result.structured_data.position_approved, false);
  assert.deepEqual(result.structured_data.review_gaps, ['AUTHORITY_VERSION_UNVERIFIED']);
});
test('A17 rejects bad dates, scope conflicts and malformed citations', () => {
  for (const research_date of ['2024-02-30', '2025-01-01', null]) assert.throws(() => run({ research_date }), /INVALID_DATE/);
  assert.throws(() => run({ authority_citations: ['A', false] }), /INVALID_CITATIONS/);
  assert.throws(() => run({ jurisdiction: ' ' }), /INVALID_JURISDICTION/);
});
test('A17 requests missing sources', () => {
  assert.equal(run({}).status, 'EVIDENCE_REQUIRED');
  assert.equal(run({ authority_citations: ['A'] }).status, 'REVIEW_REQUIRED');
});

const candidate = { citation: 'A', jurisdiction: 'US', effective_from: '2023-01-01', effective_through: '2024-02-29' };
const scoped = { jurisdiction: 'US', research_date: '2024-02-29', authority_citations: ['A'] };
test('A17 checks inclusive dates and jurisdiction without approving candidate metadata', () => {
  const check = (patch: Record<string, unknown>) => run({ ...scoped, candidate_versions: [{ ...candidate, ...patch }] }).structured_data;
  assert.deepEqual(check({}).review_gaps, ['AUTHORITY_VERSION_UNVERIFIED']);
  assert.equal(check({}).authority_verified, false);
  assert.deepEqual(check({ jurisdiction: 'CA', effective_through: '2024-02-28' }).review_gaps,
    ['AUTHORITY_VERSION_UNVERIFIED', 'AUTHORITY_JURISDICTION_MISMATCH', 'AUTHORITY_EXPIRED']);
  assert.deepEqual(check({ effective_from: '2024-03-01', effective_through: null }).review_gaps,
    ['AUTHORITY_VERSION_UNVERIFIED', 'AUTHORITY_NOT_YET_EFFECTIVE']);
});
test('A17 rejects ambiguous, unlinked or invalid version windows', () => {
  for (const candidate_versions of [[candidate, candidate], [{ ...candidate, citation: 'B' }],
    [{ ...candidate, effective_from: '2024-02-30' }], [{ ...candidate, effective_through: '2022-12-31' }]])
    assert.throws(() => run({ ...scoped, candidate_versions }), /INVALID_VERSION/);
  assert.throws(() => run({ authority_citations: Array(1) }), /INVALID_CITATIONS/);
});
