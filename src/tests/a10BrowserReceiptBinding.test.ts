import { it, expect } from 'vitest';
import { matchesA10DecisionReceipt, type ClientWorkforceAdvisory } from '../services/aiWorkforceService';

const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
const pins = [1, 2].map(n => ({
  source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-00000000000' + n,
  document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-00000000000' + n,
  document_version: 2, source_hash: 'b'.repeat(64)
}));
const advisory = {
  evidence_pins: pins,
  advisory_id: 'a', requested_by: 'staff', created_at: '2026-12-15T08:00:00Z',
  permitted_decisions: ['ESCALATE'], evidence_fingerprint: 'a'.repeat(64)
} as ClientWorkforceAdvisory;
const expected = { ...scope, advisory, advisory_id: 'a', decision: 'ESCALATE', evidence_fingerprint: advisory.evidence_fingerprint };
const receipt = {
  bound_evidence_versions: [...pins].reverse(),
  ...scope, decision_id: 'd', advisory_id: 'a', agent_id: 'A10', decision: 'ESCALATE',
  reviewer_uid: 'other', reviewer_role: 'reviewer', rationale: 'Review both uploads',
  recorded_at: '2026-12-15T16:00:00+08:00', synthetic_staging_gate_used: true,
  authoritative_mutation: false, bound_evidence_fingerprint: advisory.evidence_fingerprint
};

it('accepts an independent reviewer at the same instant', () => {
  expect(matchesA10DecisionReceipt(receipt, expected)).toBe(true);
});
it('rejects unrelated, earlier and self-reviewed receipts', () => {
  for (const patch of [{ tenant_id: 'other' }, { recorded_at: '2026-12-15T07:59:59Z' }, { reviewer_uid: ' STAFF ' }]) {
    expect(matchesA10DecisionReceipt({ ...receipt, ...patch }, expected)).toBe(false);
  }
});
it('rejects an unavailable decision or invalid advisory clock', () => {
  for (const patch of [{ permitted_decisions: [] }, { created_at: 'invalid' }]) {
    expect(matchesA10DecisionReceipt(receipt, { ...expected, advisory: { ...advisory, ...patch } })).toBe(false);
  }
});

it('rejects changed pins even when the receipt repeats the expected fingerprint', () => {
  const first = pins[0]!;
  for (const versions of [
    undefined, [], [first], [first, first], [null, first],
    [first, { ...pins[1], document_version: 1 }],
    [first, { ...pins[1], document_record_id: first.document_record_id }],
    [first, { ...pins[1], source_hash: 'c'.repeat(64) }]
  ]) {
    expect(matchesA10DecisionReceipt({ ...receipt, bound_evidence_versions: versions }, expected)).toBe(false);
  }
});
