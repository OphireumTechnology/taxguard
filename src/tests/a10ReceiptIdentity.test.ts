import { test } from 'vitest';
import assert from 'node:assert/strict';
import { confirmedA10Review, matchesA10DecisionReceipt } from '../services/aiWorkforceService';

const intent = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026,
  advisory_id: 'advisory', decision: 'ACKNOWLEDGE', evidence_fingerprint: 'a'.repeat(64) };
const receipt = { ...intent, decision_id: 'decision', reviewer_uid: 'staff', agent_id: 'A10',
  bound_evidence_fingerprint: intent.evidence_fingerprint, recorded_at: '2026-12-23T10:00:00Z',
  reviewer_role: 'reviewer', rationale: 'Verified against selected evidence', synthetic_staging_gate_used: true,
  authoritative_mutation: false };

test('accept recognizable historical staff roles', () => {
  for (const reviewer_role of ['reviewer', 'senior_reviewer', 'ea', 'cpa'])
    assert.equal(matchesA10DecisionReceipt({ ...receipt, reviewer_role }, intent), true);
});
test('reject unknown or malformed reviewer roles', () => {
  for (const reviewer_role of ['client', 'unknown', ' reviewer', 'reviewer\u200b'])
    assert.equal(matchesA10DecisionReceipt({ ...receipt, reviewer_role }, intent), false);
});
test('reject noncanonical decision identifiers', () => {
  for (const decision_id of [' decision', 'decision\n', 'dec\u200bision'])
    assert.equal(matchesA10DecisionReceipt({ ...receipt, decision_id }, intent), false);
});

// A confirmation needs the whole stored advice, not only its number.
const pin = { source_id: '00000000-0000-4000-8000-000000000001', document_record_id: '00000000-0000-4000-8000-000000000002',
  source_hash: 'b'.repeat(64), document_version: 1 };
const bound = { ...receipt, decision: 'ESCALATE', bound_evidence_versions: [pin] };
const advisory = { agent_id: 'A10', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', output_audience: 'STAFF_REVIEWER', workflow_stage: 3, status: 'ADVISORY',
  job_id: 'job', advisory_id: intent.advisory_id, requested_by: 'maker', created_at: '2026-12-23T09:00:00Z',
  scope: { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026 },
  required_reviewer_role: 'PENDING_OWNER_APPROVAL', permitted_decisions: ['ESCALATE', 'DISMISS'],
  human_review_required: true, authoritative_mutation: false, external_submission_allowed: false,
  evidence_fingerprint: intent.evidence_fingerprint, evidence_pins: [pin],
  structured_data: { coverage: 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY', fraud_assessed: false, authoritative_mutation: false,
    document_deletion_performed: false, tax_record_altered: false, duplicate_group_count: 0, duplicate_groups: [] } };
function confirm(changes: object) {
  const items = [{ advisory, decisions: [bound],
    stale_evidence: false, stale_reason: null, live_decision_available: false, live_decision_block_reason: 'CONCURRENT_DECISION_CONFLICT' }];
  return confirmedA10Review(items as any, intent.advisory_id, { ...bound, ...changes } as any);
}

test('confirmation accepts the same instant with a different offset', () => {
  assert.equal(confirm({ recorded_at: '2026-12-23T18:00:00+08:00' }), bound);
});
test('matching IDs cannot conceal changed review intent', () => {
  for (const change of [{ decision: 'DISMISS' }, { rationale: 'Different review rationale' }])
    assert.equal(confirm(change), undefined);
});
test('reject a receipt from another tenant, advisory or agent', () => {
  for (const change of [{ tenant_id: 'other' }, { advisory_id: 'other' }, { agent_id: 'A11' }])
    assert.equal(confirm(change), undefined);
});
