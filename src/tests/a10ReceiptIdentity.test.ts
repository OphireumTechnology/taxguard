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

function confirm(changes: object) {
  const items = [{ advisory: { advisory_id: intent.advisory_id }, decisions: [receipt],
    stale_evidence: false, live_decision_available: false }];
  return confirmedA10Review(items as any, intent.advisory_id, { ...receipt, ...changes } as any);
}

test('confirmation accepts the same instant with a different offset', () => {
  assert.equal(confirm({ recorded_at: '2026-12-23T18:00:00+08:00' }), receipt);
});
test('matching IDs cannot conceal changed review intent', () => {
  for (const change of [{ decision: 'ESCALATE' }, { rationale: 'Different review rationale' }])
    assert.equal(confirm(change), undefined);
});
test('reject a receipt from another tenant, advisory or agent', () => {
  for (const change of [{ tenant_id: 'other' }, { advisory_id: 'other' }, { agent_id: 'A11' }])
    assert.equal(confirm(change), undefined);
});
