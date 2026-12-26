import { test } from 'vitest';
import assert from 'node:assert/strict';
import { matchesA10AdvisoryEvidence, parseA10EvidenceSelection } from '../services/aiWorkforceService';

const id = (n: number) => 'abcdef00-0000-4000-8000-' + String(n).padStart(12, '0');
const ids = [id(1), id(2)];
const advisory: any = {
  batch_id: 'BATCH_1_FOUNDATION_COLLECTION', output_audience: 'STAFF_REVIEWER', requested_by: 'staff',
  agent_id: 'A10', status: 'ADVISORY', workflow_stage: 3, human_review_required: true,
  authoritative_mutation: false, external_submission_allowed: false, evidence_fingerprint: 'f'.repeat(64),
  evidence_pins: ids.map((source_id, i) => ({ source_id, document_record_id: id(i + 3),
    document_version: 1, source_hash: String(i).repeat(64) })),
  structured_data: { coverage: 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY', fraud_assessed: false,
    authoritative_mutation: false, document_deletion_performed: false, tax_record_altered: false,
    duplicate_groups: [], duplicate_group_count: 0 },
};

test('A10 compares UUIDs regardless of case or selection order', () => {
  assert.ok(matchesA10AdvisoryEvidence(advisory, [id(2).toUpperCase(), id(1)]));
});
test('A10 rejects repeated, omitted and unrelated source selections', () => {
  for (const selection of [[id(1), id(1)], [id(1), id(1).toUpperCase()], [id(1)], [id(1), id(9)], new Array<string>(2)])
    assert.equal(matchesA10AdvisoryEvidence(advisory, selection), false);
});
test('staff selection rejects UUID versions and variants outside document capability', () => {
  assert.deepEqual(parseA10EvidenceSelection(ids.join(',')), ids);
  for (const bad of [id(1).replace('-4000-', '-8000-'), id(1).replace('-8000-', '-0000-')])
    assert.equal(parseA10EvidenceSelection(bad), null);
});
test('invalid record IDs invalidate otherwise matching pins', () => {
  const copy = structuredClone(advisory);
  copy.evidence_pins[0].document_record_id = '00000000-0000-0000-0000-000000000000';
  assert.equal(matchesA10AdvisoryEvidence(copy, ids), false);
});
