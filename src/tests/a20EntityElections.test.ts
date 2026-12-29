import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA20EntityTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>) => runA20EntityTax(
  { scope: { tax_year: 2026 }, evidence: [{ source_id: 'doc' }] } as unknown as Parameters<typeof runA20EntityTax>[0],
  { entity_type: 'LLC', ...fields },
);
test('A20 leaves unspecified LLC classification unresolved', () => {
  assert.equal(run({}).structured_data.proposed_return_family, null);
  assert.equal(run({}).status, 'REVIEW_REQUIRED');
  assert.equal(run({ entity_type: 'PARTNERSHIP', owner_count: 2 }).structured_data.proposed_return_family, '1065');
});
test('A20 applies S corporation checks to LLCs and never infers election approval', () => {
  const result = run({ llc_tax_classification: 'S_CORP', election_source_id: 'doc',
    owner_count: 101, distributions_cents: 100, election_verified: true });
  assert.equal(result.structured_data.proposed_return_family, '1120-S');
  assert.equal(result.structured_data.election_verified, false);
  assert.match(result.findings[0].summary, /SHAREHOLDER_LIMIT/);
  assert.match(result.findings[0].summary, /VERIFY_ELECTION_EFFECTIVE_DATE/);
  assert.match(run({ entity_type: 'S_CORP' }).findings[0].summary, /ELECTION_EVIDENCE_REQUIRED/);
});
test('A20 rejects invalid amounts, owner counts, classifications and evidence', () => {
  for (const fields of [{ owner_count: 0 }, { owner_count: 2.5 }, { distributions_cents: -1 },
    { llc_tax_classification: 'invalid' }, { election_source_id: 'unrelated' }]) {
    assert.throws(() => run(fields), /ENTITY_INVALID/);
  }
});

const election = { llc_tax_classification: 'S_CORP', election_source_id: 'doc', owner_count: 2 };
test('A20 withholds future election proposals and flags period boundaries', () => {
  const future = run({ ...election, election_effective_date: '2027-01-01' });
  assert.equal(future.structured_data.proposed_return_family, null);
  assert.match(future.findings[0].summary, /AFTER_TAX_YEAR/);
  assert.match(run(election).findings[0].summary, /EFFECTIVE_DATE_REQUIRED/);
  const current = run({ ...election, election_effective_date: '2026-07-01' });
  assert.match(current.findings[0].summary, /PERIOD_BOUNDARIES/);
  assert.equal(current.structured_data.filing_authorized, false);
  const prior = run({ ...election, election_effective_date: '2024-02-29' });
  assert.equal(prior.structured_data.election_calendar_timing, 'BEFORE_YEAR');
  assert.equal(prior.structured_data.election_verified, false);
});
test('A20 requires a real calendar date and linked election evidence', () => {
  for (const value of ['2026-02-29', '2026-04-31', '2026-1-1', null, 2026]) {
    assert.throws(() => run({ ...election, election_effective_date: value }), /INVALID_ELECTION_DATE/);
  }
  assert.throws(() => run({ entity_type: 'S_CORP', election_effective_date: '2026-01-01' }), /INVALID_ELECTION_DATE/);
});
