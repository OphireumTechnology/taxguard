import { test } from 'vitest';
import assert from 'node:assert/strict';
import { readA09Review } from '../shared/a09Review';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2026 };
const row = { requirement_id: 'W2', level: 'REQUIRED', status: 'NEEDS_REVIEW', category: 'pending' };
function read(snapshot = {}, changes = {}) {
  return readA09Review({ scope, agent_id: 'A09', workflow_stage: 2, human_review_required: true,
    authoritative_mutation: false, external_submission_allowed: false, status: 'REVIEW_REQUIRED',
    structured_data: { collection_snapshot: { manifest_id: 'm', manifest_version: 9, mandatory_open: 1,
      outstanding_evidence: false, requirements: [row], ...snapshot } }, ...changes
  } as unknown as Parameters<typeof readA09Review>[0], scope);
}
test('exposes validated requirement details and revision', () => {
  assert.equal(read()?.version, 9);
  assert.equal(read()?.rows[0].category, 'pending');
  assert.equal(read({ requirements: [], mandatory_open: 0 })?.rows.length, 0);
});
test('rejects wrong scope and substituted advisory states', () => {
  for (const key of Object.keys(scope)) assert.equal(read({}, { scope: { ...scope, [key]: 'other' } }), null);
  assert.equal(read({}, { status: 'ADVISORY' }), null);
  assert.equal(read({}, { authoritative_mutation: true }), null);
});
test('rejects inconsistent counts, categories and duplicate IDs', () => {
  for (const patch of [{ mandatory_open: 0 }, { outstanding_evidence: true }, { manifest_version: 0 },
    { requirements: [row, { ...row, requirement_id: 'w2' }] },
    { requirements: [{ ...row, status: 'REJECTED' }] }]) assert.equal(read(patch), null);
});
