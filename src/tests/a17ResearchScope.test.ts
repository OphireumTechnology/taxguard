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
