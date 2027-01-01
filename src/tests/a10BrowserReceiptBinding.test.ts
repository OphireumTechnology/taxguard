import { it, expect } from 'vitest';
import { confirmedA10Advisory, verifiedA10Groups, confirmedA10Review, matchesA10DecisionReceipt, type ClientWorkforceAdvisory } from '../services/aiWorkforceService';

const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
const pins = [1, 2].map(n => ({
  source_id: 'aaaaaaaa-aaaa-4aaa-8aaa-00000000000' + n,
  document_record_id: 'bbbbbbbb-bbbb-4bbb-8bbb-00000000000' + n,
  document_version: 2, source_hash: 'b'.repeat(64)
}));
const advisory = {
  scope, job_id: 'job-a', agent_id: 'A10', batch_id: 'BATCH_1_FOUNDATION_COLLECTION', output_audience: 'STAFF_REVIEWER',
  status: 'ADVISORY', workflow_stage: 3, human_review_required: true,
  authoritative_mutation: false, external_submission_allowed: false,
  structured_data: { coverage: 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY', fraud_assessed: false,
    authoritative_mutation: false, document_deletion_performed: false, tax_record_altered: false,
    duplicate_group_count: 1, duplicate_groups: [{ source_hash: pins[0]!.source_hash,
      document_record_ids: pins.map(pin => pin.document_record_id) }] },
  required_reviewer_role: 'PENDING_OWNER_APPROVAL', evidence_pins: pins,
  advisory_id: 'a', requested_by: 'staff', created_at: '2026-12-15T08:00:00Z',
  permitted_decisions: ['ESCALATE'], evidence_fingerprint: 'a'.repeat(64)
} as unknown as ClientWorkforceAdvisory;
const expected = { ...scope, advisory, advisory_id: 'a', decision: 'ESCALATE', evidence_fingerprint: advisory.evidence_fingerprint };
const receipt = {
  bound_evidence_versions: [...pins].reverse(),
  ...scope, decision_id: 'd', advisory_id: 'a', agent_id: 'A10' as const, decision: 'ESCALATE',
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

it('requires one current saved review matching the write receipt', () => {
  const item = { advisory, decisions: [receipt], stale_evidence: false, stale_reason: null,
    live_decision_available: false, live_decision_block_reason: 'CONCURRENT_DECISION_CONFLICT' };
  expect(confirmedA10Review([item], 'a', receipt)).toBe(receipt);
  expect(confirmedA10Review([item], 'a')).toBe(receipt);
  for (const rows of [undefined, [], [item, item], [{ ...item, decisions: [] }],
    [{ ...item, decisions: [receipt, receipt] }], [{ ...item, stale_evidence: true }],
    [{ ...item, live_decision_available: true }]]) {
    expect(confirmedA10Review(rows, 'a', receipt)).toBe(undefined);
  }
  for (const patch of [{ decision_id: 'different' }, { reviewer_uid: 'another' },
    { reviewer_role: 'other' }, { synthetic_staging_gate_used: false },
    { recorded_at: '2026-12-15T16:01:00+08:00' }]) {
    expect(confirmedA10Review([item], 'a', { ...receipt, ...patch })).toBe(undefined);
  }
});

it('requires explicit synthetic provenance while the production role is pending', () => {
  for (const flag of [false, undefined, null, 'true', 1]) {
    expect(matchesA10DecisionReceipt({ ...receipt, synthetic_staging_gate_used: flag }, expected)).toBe(false);
  }
  expect(matchesA10DecisionReceipt(receipt, {
    ...expected, advisory: { ...advisory, required_reviewer_role: 'UNASSIGNED' }
  })).toBe(false);
});

it('recomputes additional matches from distinct records and supports legacy snapshots', () => {
  const evidence_pins = [...pins, { ...pins[0], source_id: pins[0].source_id.slice(0, -1) + '3' }];
  const check = (extra: Record<string, unknown>) => verifiedA10Groups({
    ...advisory, evidence_pins, batch_id: 'BATCH_1_FOUNDATION_COLLECTION', output_audience: 'STAFF_REVIEWER',
    agent_id: 'A10', status: 'ADVISORY', workflow_stage: 3, human_review_required: true,
    authoritative_mutation: false, external_submission_allowed: false,
    structured_data: { coverage: 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY', fraud_assessed: false,
      authoritative_mutation: false, document_deletion_performed: false, tax_record_altered: false,
      duplicate_group_count: 1, duplicate_groups: [{ source_hash: pins[0].source_hash,
        document_record_ids: pins.map(pin => pin.document_record_id) }], ...extra },
  });
  const counts = { selected_source_count: 3, distinct_document_count: 2, duplicate_document_count: 2 };
  expect(check({})?.length).toBe(1);
  expect(check(counts)?.length).toBe(1);
  expect(check({ ...counts, additional_matching_record_count: 1 })?.length).toBe(1);
  expect(check({ additional_matching_record_count: 1 })).toBe(null);
  for (const value of [0, 2, '1', null]) {
    expect(check({ ...counts, additional_matching_record_count: value })).toBe(null);
  }
});

it('rejects canonically equivalent maker and reviewer identities', () => {
  expect(matchesA10DecisionReceipt({ ...receipt, reviewer_uid: 'Jose\u0301' },
    { ...expected, advisory: { ...advisory, requested_by: 'JOSÉ' } })).toBe(false);
});
it('requires both saved and returned evidence versions to match the advisory', () => {
  const item = { advisory, decisions: [receipt], stale_evidence: false, stale_reason: null,
    live_decision_available: false, live_decision_block_reason: 'CONCURRENT_DECISION_CONFLICT' };
  const changed = { ...receipt, bound_evidence_versions: pins.map(pin => ({ ...pin, document_version: 3 })) };
  expect(confirmedA10Review([item], 'a', changed)).toBe(undefined);
  expect(confirmedA10Review([{ ...item, decisions: [changed] }], 'a')).toBe(undefined);
});

it('withholds confirmation for contradictory inspection status and colliding history', () => {
  const item = { advisory, decisions: [receipt], stale_evidence: false, stale_reason: null,
    live_decision_available: false, live_decision_block_reason: 'CONCURRENT_DECISION_CONFLICT' };
  for (const reason of [null, 'WORKFORCE_DECISION_HISTORY_CONFLICT', 'WORKFORCE_DECISION_BINDING_MISMATCH']) {
    expect(confirmedA10Review([{ ...item, live_decision_block_reason: reason }], 'a')).toBe(undefined);
  }
  expect(confirmedA10Review([{ ...item, stale_reason: 'STALE_EVIDENCE_CONFLICT' }], 'a')).toBe(undefined);
  const other = { ...item, advisory: { ...advisory, advisory_id: 'b', job_id: 'job-b' },
    decisions: [{ ...receipt, advisory_id: 'b', decision_id: 'D' }] };
  expect(confirmedA10Review([item, other], 'a', receipt)).toBe(undefined);
  expect(confirmedA10Review([item, { ...other, decisions: [],
    advisory: { ...other.advisory, job_id: 'JOB-A' } }], 'a')).toBe(undefined);
});

it('requires a valid matching submission fingerprint and fresh evidence for A10 confirmation', () => {
  const withFingerprint = (submission_request_fingerprint: unknown) => ({
    ...advisory, structured_data: { ...advisory.structured_data, submission_request_fingerprint }
  });
  const submitted = withFingerprint('c'.repeat(64));
  const row = { advisory: submitted, decisions: [], stale_evidence: false, stale_reason: null,
    live_decision_available: false, live_decision_block_reason: null };
  expect(confirmedA10Advisory([row], submitted)).toBe(true);
  expect(confirmedA10Advisory([row], withFingerprint('d'.repeat(64)))).toBe(false);
  expect(confirmedA10Advisory([{ ...row, stale_reason: 'STALE_EVIDENCE_CONFLICT' }], submitted)).toBe(false);
  for (const value of [undefined, null, '', 'a'.repeat(63), 'Z'.repeat(64), 42]) {
    const invalid = withFingerprint(value);
    expect(confirmedA10Advisory([{ ...row, advisory: invalid }], invalid)).toBe(false);
  }
});

it('rejects ambiguous submission history while allowing unrelated jobs', () => {
  const submitted = { ...advisory, structured_data: { ...advisory.structured_data,
    submission_request_fingerprint: 'c'.repeat(64) } };
  const row = { advisory: submitted, decisions: [], stale_evidence: false, stale_reason: null,
    live_decision_available: false, live_decision_block_reason: null };
  const other = { ...submitted, advisory_id: 'b', job_id: 'job-b' };
  expect(confirmedA10Advisory([row, { ...row, advisory: other }], submitted)).toBe(true);
  for (const collision of [{ job_id: 'JOB-A' }, { advisory_id: 'A' }]) {
    expect(confirmedA10Advisory([row, { ...row, advisory: { ...other, ...collision } }], submitted)).toBe(false);
  }
});

it('rejects identical malformed evidence fingerprints even with a valid submission', () => {
  for (const evidence_fingerprint of ['', 'a'.repeat(63), 'z'.repeat(64)]) {
    const invalid = { ...advisory, evidence_fingerprint, structured_data: { ...advisory.structured_data,
      submission_request_fingerprint: 'c'.repeat(64) } };
    expect(confirmedA10Advisory([{ advisory: invalid, decisions: [], stale_evidence: false,
      stale_reason: null, live_decision_available: false, live_decision_block_reason: null }], invalid)).toBe(false);
  }
});

it('rejects mixed case histories even when the selected advisory and receipt match', () => {
  const submitted = { ...advisory, structured_data: { ...advisory.structured_data,
    submission_request_fingerprint: 'c'.repeat(64) } };
  const row = { advisory: submitted, decisions: [receipt], stale_evidence: false, stale_reason: null,
    live_decision_available: false, live_decision_block_reason: 'CONCURRENT_DECISION_CONFLICT' };
  const other = { ...submitted, advisory_id: 'b', job_id: 'job-b' };
  for (const patch of [{ tenant_id: 'other' }, { client_id: 'other' }, { tax_case_id: 'other' }, { tax_year: 2025 }]) {
    const foreign = { ...scope, ...patch };
    for (const extra of [
      { ...row, advisory: { ...other, scope: foreign }, decisions: [] },
      { ...row, advisory: other, decisions: [{ ...receipt, ...foreign, advisory_id: 'b', decision_id: 'e' }] },
    ]) {
      expect(confirmedA10Advisory([row, extra], submitted)).toBe(false);
      expect(confirmedA10Review([row, extra], 'a', receipt)).toBe(undefined);
    }
  }
});

it('binds every same-case decision to its own advisory, evidence and independent reviewer', () => {
  const submitted = { ...advisory, structured_data: { ...advisory.structured_data,
    submission_request_fingerprint: 'c'.repeat(64) } };
  const row = { advisory: submitted, decisions: [receipt], stale_evidence: false, stale_reason: null,
    live_decision_available: false, live_decision_block_reason: 'CONCURRENT_DECISION_CONFLICT' };
  const other = { ...submitted, advisory_id: 'b', job_id: 'job-b' };
  const second = { ...receipt, advisory_id: 'b', decision_id: 'e' };
  const history = (decision: typeof second) => [row, { ...row, advisory: other, decisions: [decision] }];
  expect(confirmedA10Advisory(history(second), submitted)).toBe(true);
  expect(confirmedA10Review(history(second), 'a', receipt)).toBe(receipt);
  for (const patch of [{ advisory_id: 'a' }, { bound_evidence_fingerprint: 'd'.repeat(64) },
    { reviewer_uid: 'staff' }, { bound_evidence_versions: [] }, { decision: 'UNLISTED' }]) {
    const items = history({ ...second, ...patch });
    expect(confirmedA10Advisory(items, submitted)).toBe(false);
    expect(confirmedA10Review(items, 'a', receipt)).toBe(undefined);
  }
});

it('withholds submission confirmation for reopened or inconsistent decision history', () => {
  const submitted = { ...advisory, structured_data: { ...advisory.structured_data,
    submission_request_fingerprint: 'c'.repeat(64) } };
  const closed = { advisory: submitted, decisions: [receipt], stale_evidence: false, stale_reason: null,
    live_decision_available: false, live_decision_block_reason: 'CONCURRENT_DECISION_CONFLICT' };
  expect(confirmedA10Advisory([closed], submitted)).toBe(true);
  for (const patch of [
    { live_decision_available: true },
    { live_decision_available: true, live_decision_block_reason: null },
    { live_decision_block_reason: 'A10_LIVE_DECISION_PENDING_OWNER_APPROVAL' },
    { decisions: [] },
    { decisions: [], live_decision_block_reason: 'WORKFORCE_DECISION_HISTORY_CONFLICT' },
    { decisions: [], live_decision_block_reason: 'WORKFORCE_DECISION_BINDING_MISMATCH' },
  ]) {
    expect(confirmedA10Advisory([{ ...closed, ...patch }], submitted)).toBe(false);
  }
});

it('reconciles duplicate reports and reviewer permissions before confirming a submission', () => {
  const submitted = { ...advisory, permitted_decisions: ['ESCALATE', 'DISMISS'],
    structured_data: { ...advisory.structured_data, submission_request_fingerprint: 'c'.repeat(64) } };
  const row = { advisory: { ...submitted, permitted_decisions: ['DISMISS', 'ESCALATE'] },
    decisions: [], stale_evidence: false, stale_reason: null, live_decision_available: false,
    live_decision_block_reason: 'A10_LIVE_DECISION_PENDING_OWNER_APPROVAL' };
  expect(confirmedA10Advisory([row], submitted)).toBe(true);
  for (const patch of [
    { structured_data: { ...submitted.structured_data, duplicate_group_count: 0, duplicate_groups: [] } },
    { structured_data: { ...submitted.structured_data, fraud_assessed: true } },
    { required_reviewer_role: 'UNASSIGNED' },
    { permitted_decisions: ['ESCALATE', 'ACKNOWLEDGE'] },
    { permitted_decisions: ['ESCALATE', 'ESCALATE'] },
  ]) {
    const changed = { ...submitted, ...patch };
    expect(confirmedA10Advisory([row], changed)).toBe(false);
    expect(confirmedA10Advisory([{ ...row, advisory: changed }], submitted)).toBe(false);
  }
});

it('reconciles A10 finding sources and severity with duplicate and distinct records', () => {
  const finding = { code: 'EXACT_BYTE_DUPLICATE_DETECTED', severity: 'WARNING' as const,
    summary: 'Match', recommended_human_action: 'Inspect', evidence_source_ids: pins.map(p => p.source_id) };
  const report = { ...advisory, findings: [finding] };
  expect(verifiedA10Groups(report)?.length).toBe(1);
  for (const findings of [[], [finding, finding], [{ ...finding, severity: 'INFO' as const }],
    [{ ...finding, code: 'NO_EXACT_BYTE_DUPLICATE' }],
    [{ ...finding, evidence_source_ids: [pins[0]!.source_id, pins[0]!.source_id] }]]) {
    expect(verifiedA10Groups({ ...report, findings })).toBe(null);
  }
  const distinct = { ...report, evidence_pins: pins.map((pin, i) =>
    i ? { ...pin, source_hash: 'c'.repeat(64) } : pin),
    structured_data: { ...report.structured_data, duplicate_group_count: 0, duplicate_groups: [] } };
  expect(verifiedA10Groups(distinct)).toBe(null);
  expect(verifiedA10Groups({ ...distinct, findings: [{ ...finding,
    code: 'NO_EXACT_BYTE_DUPLICATE', severity: 'INFO' }] })?.length).toBe(0);
});
