import { it, expect } from 'vitest';
import { verifiedA10Groups, confirmedA10Advisory, verifiedA10GroupCount, type ClientWorkforceAdvisory } from '../services/aiWorkforceService';

const hash = 'a'.repeat(64);
const pins = [1, 2].map(n => ({
  source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-00000000000' + n,
  document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-00000000000' + n,
  document_version: 1, source_hash: hash
}));
const ids = pins.map(p => p.document_record_id);
const group = { source_hash: hash, document_record_ids: [...ids].reverse() };
const data = {
  coverage: 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY', fraud_assessed: false,
  authoritative_mutation: false, document_deletion_performed: false, tax_record_altered: false,
  duplicate_group_count: 1, duplicate_groups: [group]
};
const advisory = {
  agent_id: 'A10', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', output_audience: 'STAFF_REVIEWER', requested_by: 'staff',
  workflow_stage: 3, status: 'ADVISORY', human_review_required: true,
  authoritative_mutation: false, external_submission_allowed: false, evidence_pins: pins,
  structured_data: data
} as unknown as ClientWorkforceAdvisory;

it('counts distinct records independently of group order', () => {
  expect(verifiedA10GroupCount(advisory)).toBe(1);
  const aliases = pins.map(p => ({ ...p, document_record_id: ids[0]! }));
  expect(verifiedA10GroupCount({ ...advisory, evidence_pins: aliases })).toBe(null);
  expect(verifiedA10GroupCount({ ...advisory, evidence_pins: aliases,
    structured_data: { ...data, duplicate_group_count: 0, duplicate_groups: [] } })).toBe(0);
});
it('refuses inconsistent group evidence and claims of fraud assessment', () => {
  for (const patch of [{ fraud_assessed: true }, { duplicate_group_count: 0 },
    { duplicate_groups: [] }, { duplicate_groups: [{ ...group, source_hash: 'c'.repeat(64) }] },
    { duplicate_groups: [{ ...group, document_record_ids: [ids[0], ids[0]] }] }]) {
    expect(verifiedA10GroupCount({ ...advisory, structured_data: { ...data, ...patch } })).toBe(null);
  }
});

it('confirms only a unique current advisory from the same job and case', () => {
  const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2026 };
  const expected = { ...advisory, scope, job_id: 'j', advisory_id: 'a', requested_by: 'staff',
    created_at: '2026-12-15T00:00:00Z', evidence_fingerprint: 'b'.repeat(64),
    required_reviewer_role: 'PENDING_OWNER_APPROVAL', permitted_decisions: ['ESCALATE', 'DISMISS'],
    structured_data: { ...data, submission_request_fingerprint: 'd'.repeat(64) } } as unknown as ClientWorkforceAdvisory;
  const row = { advisory: expected, stale_evidence: false, stale_reason: null, decisions: [],
    live_decision_available: false, live_decision_block_reason: null };
  expect(confirmedA10Advisory([row], expected)).toBe(true);
  for (const items of [undefined, [], [row, row], [{ ...row, stale_evidence: true }]]) {
    expect(confirmedA10Advisory(items, expected)).toBe(false);
  }
  for (const patch of [{ job_id: 'other' }, { advisory_id: 'other' }, { requested_by: 'other' },
    { scope: { ...scope, tenant_id: 'other' } }, { evidence_fingerprint: 'c'.repeat(64) },
    { evidence_pins: pins.map(pin => ({ ...pin, document_version: 2 })) }]) {
    expect(confirmedA10Advisory([{ ...row, advisory: { ...expected, ...patch } }], expected)).toBe(false);
  }
});

it('shows matched versions once with every source and omits unrelated documents', () => {
  const alias = { ...pins[0]!, source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000003' };
  const unique = { ...alias, source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-000000000004',
    document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-000000000004', source_hash: 'f'.repeat(64) };
  const mixed = { ...advisory, evidence_pins: [unique, alias, { ...pins[1]!, document_version: 7 }, pins[0]!] };
  const groups = verifiedA10Groups(mixed);
  expect(groups?.length).toBe(1);
  expect(groups?.[0]?.length).toBe(2);
  expect(groups?.[0]?.[0]?.id).toBe(ids[0]);
  expect(groups?.[0]?.[0]?.sources.join(',')).toBe([pins[0]!.source_id, alias.source_id].join(','));
  expect(groups?.[0]?.[1]?.version).toBe(7);
  expect(verifiedA10Groups({ ...mixed, structured_data: { ...data, duplicate_groups: [] } })).toBe(null);
});
