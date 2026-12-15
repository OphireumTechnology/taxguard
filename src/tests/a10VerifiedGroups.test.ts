import { it, expect } from 'vitest';
import { verifiedA10GroupCount, type ClientWorkforceAdvisory } from '../services/aiWorkforceService';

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
  agent_id: 'A10', workflow_stage: 3, status: 'ADVISORY', human_review_required: true,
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
