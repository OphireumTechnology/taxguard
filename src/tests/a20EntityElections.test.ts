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
