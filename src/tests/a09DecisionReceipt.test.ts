import { prepareWorkforceRationale } from '../shared/a10ReviewHistory';
import { sha256Json } from '../server/ai/workforce/authority';
import { assertCollectionReview, collectionSnapshot } from '../server/ai/workforce/collectionSnapshot';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { confirmsWorkforceDecision, readA09Review } from '../shared/a09Review';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2026 };
const row = { requirement_id: 'W2', level: 'REQUIRED', status: 'NEEDS_REVIEW', category: 'pending' };
function read(snapshot = {}, changes = {}, expected = scope) {
  return readA09Review({ scope, agent_id: 'A09', workflow_stage: 3, human_review_required: true,
    authoritative_mutation: false, external_submission_allowed: false, status: 'REVIEW_REQUIRED',
    structured_data: { collection_snapshot: { manifest_id: 'm', manifest_version: 9, mandatory_open: 1,
      outstanding_evidence: false, requirements: [row], ...snapshot } }, ...changes
  } as unknown as Parameters<typeof readA09Review>[0], expected);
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

test('matching invalid scopes cannot expose collection details', () => {
  for (const key of ['tenant_id', 'client_id', 'tax_case_id']) {
    for (const value of [undefined, '', ' ', 't\u200b', ' c']) {
      const invalid = { ...scope, [key]: value };
      assert.equal(read({}, { scope: invalid }, invalid), null);
    }
  }
  for (const tax_year of [0, 2026.5, 10000, Infinity]) {
    const invalid = { ...scope, tax_year };
    assert.equal(read({}, { scope: invalid }, invalid), null);
  }
});
test('missing advisory and scope fail closed', () => {
  assert.equal(readA09Review(null as never, scope), null);
  assert.equal(read({}, { scope: null }), null);
});

test('splits mandatory work without counting optional or resolved evidence', () => {
  const requirements = [row,
    { ...row, requirement_id: 'B', status: 'REQUESTED', category: 'missing' },
    { ...row, requirement_id: 'C', status: 'WRONG_YEAR', category: 'correction' },
    { ...row, requirement_id: 'D', status: 'WAIVED', category: 'resolved' },
    { ...row, requirement_id: 'E', level: 'OPTIONAL' },
  ];
  const snapshot = { requirements, mandatory_open: 3, outstanding_evidence: true };
  const result = read(snapshot, { status: 'EVIDENCE_REQUIRED' });
  assert.deepEqual(result?.counts, { missing: 1, correction: 1, pending: 1 });
  assert.equal(result?.rows.length, 5);
  assert.equal(read(snapshot), null);
});

test('pending uploads require review without a missing-document request', () => {
  assert.deepEqual(read()?.counts, { missing: 0, correction: 0, pending: 1 });
  assert.equal(read({ outstanding_evidence: true }, { status: 'EVIDENCE_REQUIRED' }), null);
});

test('A09 confirms only matching live decisions for this tenant and advisory', () => {
  const advisory = { scope, evidence_fingerprint: 'fp', advisory_id: 'a', created_at: '2026-12-01T00:00:00.123001Z',
    requested_by: 'maker', required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE'] };
  const receipt = { ...scope, bound_evidence_fingerprint: 'fp', agent_id: 'A09', advisory_id: 'a', decision_id: 'd',
    authoritative_mutation: false,
    reviewer_uid: 'staff', reviewer_role: 'reviewer', synthetic_staging_gate_used: false,
    decision: 'ACKNOWLEDGE', rationale: 'Reviewed documents', recorded_at: '2026-12-01T00:00:00.124Z' } as const;
  const check = (value: typeof receipt | undefined) =>
    confirmsWorkforceDecision('A09', value, advisory, receipt.decision, receipt.rationale);
  assert.equal(check(receipt), true);
  const confirmAction = (decision: string, permitted_decisions: string[]) =>
    confirmsWorkforceDecision('A09', { ...receipt, decision }, { ...advisory, permitted_decisions },
      decision, receipt.rationale);
  const allowed = ['ACKNOWLEDGE', 'DISMISS', 'RETURN_FOR_CORRECTION'];
  for (const action of allowed) {
    assert.equal(confirmAction(action, allowed), true);
    assert.equal(confirmAction(action, [action]), true);
    assert.equal(confirmAction(action, [action, action]), false);
  }
  for (const action of ['APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'ESCALATE', '']) {
    assert.equal(confirmAction(action, [action]), false);
    assert.equal(confirmAction('ACKNOWLEDGE', ['ACKNOWLEDGE', action]), false);
  }
  const pins = ['s1', 's2'].map(source_id => ({ source_id, document_record_id: 'doc-' + source_id,
    document_version: 1, source_hash: 'b'.repeat(64) }));
  const verify = (bound_evidence_versions: unknown) => confirmsWorkforceDecision('A09',
    { ...receipt, bound_evidence_versions }, { ...advisory, evidence_pins: pins },
    receipt.decision, receipt.rationale);
  assert.equal(verify([...pins].reverse()), true);
  for (const versions of [undefined, [], [pins[0], pins[0]], [null, pins[1]],
    [{ ...pins[0], document_version: 2 }, pins[1]],
    [{ ...pins[0], source_hash: 'c'.repeat(64) }, pins[1]],
    [{ ...pins[0], document_record_id: 'other' }, pins[1]]]) assert.equal(verify(versions), false);
  assert.equal(check(undefined), false);
  for (const reviewer_role of ['admin', 'compliance', 'practice_manager']) {
    assert.equal(confirmsWorkforceDecision('A09', { ...receipt, reviewer_role }, advisory, receipt.decision, receipt.rationale), true);
  }
  assert.equal(confirmsWorkforceDecision('A09', receipt, { ...advisory, permitted_decisions: [] },
    receipt.decision, receipt.rationale), false);
  for (const patch of [{ reviewer_role: 'client' }, { reviewer_uid: 'MAKER' }, { authoritative_mutation: true },
    { agent_id: 'A10' }, { advisory_id: 'b' }, { tenant_id: undefined },
    { tenant_id: 'other' }, { client_id: 'other' }, { tax_case_id: 'other' }, { tax_year: 2025 },
    { bound_evidence_fingerprint: 'old' }, { synthetic_staging_gate_used: true }, { decision_id: '' },
    { reviewer_uid: ' ' }, { reviewer_role: '' }, { decision: 'RETURN_FOR_CORRECTION' },
    { rationale: 'Different note' }, { recorded_at: '2026-12-01T00:00:00.123Z' }]) {
    assert.equal(check({ ...receipt, ...patch } as typeof receipt), false);
  }
});

test('collection and reviewer notes follow the locked store rules before submission', () => {
  for (const agent of ['A09', 'A34']) {
    for (const draft of [undefined, 'short', '\u200b'.repeat(15), 'a         b', 'a'.repeat(2001), 'review\u202etext']) {
      assert.equal(prepareWorkforceRationale(agent, draft), null);
    }
    assert.equal(prepareWorkforceRationale(agent, '  Checked records  '), 'Checked records');
    assert.equal(prepareWorkforceRationale(agent, 'a'.repeat(2000))?.length, 2000);
  }
  assert.equal(prepareWorkforceRationale('A11', 'a         b'), 'a         b');
});

test('A34 confirms only independent, authorized, non-mutating checklist decisions', () => {
  const advisory = { scope, evidence_fingerprint: 'fp', advisory_id: 'a', created_at: '2026-12-01T00:00:00.000Z',
    requested_by: 'maker', required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE'] };
  const receipt = { ...scope, bound_evidence_fingerprint: 'fp', agent_id: 'A34' as const, advisory_id: 'a',
    decision_id: 'd', reviewer_uid: 'staff', reviewer_role: 'cpa', synthetic_staging_gate_used: false,
    authoritative_mutation: false, decision: 'ACKNOWLEDGE', rationale: 'Checked evidence', recorded_at: advisory.created_at };
  const check = (patch = {}, policy = {}) => confirmsWorkforceDecision('A34', { ...receipt, ...patch },
    { ...advisory, ...policy }, receipt.decision, receipt.rationale);
  assert.equal(check(), true);
  const pin = { source_id: 'one', document_record_id: 'doc', document_version: 1, source_hash: 'b'.repeat(64) };
  const other = { ...pin, source_id: 'two' };
  const policy = { evidence_pins: [pin, other] };
  assert.equal(check({ bound_evidence_versions: [other, pin] }, policy), true);
  assert.equal(check({}, policy), false);
  assert.equal(check({ bound_evidence_versions: [pin] }), false);
  for (const versions of [[pin, pin], [pin], [pin, { ...other, document_record_id: 'different' }],
    [pin, { ...other, document_version: 2 }], [pin, { ...other, source_hash: 'a'.repeat(64) }]]) {
    assert.equal(check({ bound_evidence_versions: versions }, policy), false);
  }
  for (const change of [{ document_version: 2 }, { source_hash: 'a'.repeat(64) }]) {
    const versions = [pin, { ...other, document_record_id: 'DOC', ...change }];
    assert.equal(check({ bound_evidence_versions: versions }, { evidence_pins: versions }), false);
  }
  for (const patch of [{ reviewer_uid: 'MAKER' }, { reviewer_role: 'admin' }, { tenant_id: 'other' },
    { authoritative_mutation: true }, { agent_id: 'A09' }, { bound_evidence_fingerprint: 'old' }]) {
    assert.equal(check(patch), false);
  }
  assert.equal(check({}, { permitted_decisions: [] }), false);
});

test('rejects canonically equivalent requirement IDs without changing stored IDs', () => {
  const ids = ['CAFÉ', 'cafe\u0301'];
  const snapshot = (keys: string[]) => collectionSnapshot({
    engagement_id: 'e', client_id: 'c', tax_year: 2026,
    stageTwoManifest: { engagementId: 'e', clientId: 'c', taxYear: 2026,
      manifestId: 'm', manifestVersion: 9, requirements: keys.map(requirementId => ({
        requirementId, engagementId: 'e', taxYear: 2026, requirementLevel: 'REQUIRED', status: 'NEEDS_REVIEW'
      })) }
  } as unknown as Parameters<typeof collectionSnapshot>[0]);
  assert.equal(snapshot(ids.slice(1))?.requirements[0]?.requirement_id, ids[1]);
  assert.equal(read({ requirements: ids.map(requirement_id => ({ ...row, requirement_id })), mandatory_open: 2 }), null);
  assert.throws(() => snapshot(ids), { code: 'INVALID_COLLECTION_MANIFEST' });
});

test('A09 checks scope independently of a matching snapshot and fingerprint', () => {
  function review(current: typeof scope) {
    const record = { ...current, status: 'ACTIVE', engagement_id: 'e', active_stage: 3,
      stageTwoManifest: { engagementId: 'e', clientId: current.client_id, taxYear: current.tax_year,
        manifestId: 'm', manifestVersion: 1, requirements: [{ engagementId: 'e', taxYear: current.tax_year,
          requirementId: 'W2', requirementLevel: 'REQUIRED', status: 'MISSING' }] }
    } as unknown as Parameters<typeof collectionSnapshot>[0];
    const collection = collectionSnapshot(record);
    assertCollectionReview(record, { scope: current, agent_id: 'A09', workflow_stage: 3,
      status: 'EVIDENCE_REQUIRED', evidence_pins: [], human_review_required: true,
      authoritative_mutation: false, external_submission_allowed: false,
      structured_data: { collection_snapshot: collection },
      evidence_fingerprint: sha256Json({ scope: current, collection, fingerprint: sha256Json([]) })
    } as unknown as Parameters<typeof assertCollectionReview>[1]);
  }
  review(scope);
  for (const patch of [{ client_id: ' ' }, { tax_year: 0 }, { tax_year: 2026.5 }])
    assert.throws(() => review({ ...scope, ...patch }), { code: 'INVALID_COLLECTION_MANIFEST' });
  for (const patch of [{ tenant_id: '' }, { tax_case_id: ' case' }])
    assert.throws(() => review({ ...scope, ...patch }), { code: 'COLLECTION_REVIEW_UNAVAILABLE' });
});

test('A09 and A34 confirm only the dispatcher-prepared audit note and valid identifiers', () => {
  for (const agent of ['A09', 'A34'] as const) {
    const advisory = { scope, advisory_id: 'a', requested_by: 'maker', evidence_fingerprint: 'fp',
      created_at: '2026-12-01T00:00:00Z', required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE'] };
    const check = (draft: string, rationale: string, decision_id = 'd', advisory_id = 'a') =>
      confirmsWorkforceDecision(agent, { ...scope, agent_id: agent, decision_id, advisory_id,
        bound_evidence_fingerprint: 'fp', reviewer_uid: 'staff', reviewer_role: 'reviewer',
        recorded_at: advisory.created_at, synthetic_staging_gate_used: false, authoritative_mutation: false,
        decision: 'ACKNOWLEDGE', rationale }, { ...advisory, advisory_id }, 'ACKNOWLEDGE', draft);
    const note = 'Reviewed source documents';
    assert.equal(check('  ' + note + '  ', note), true);
    assert.equal(check(note, note + ' '), false);
    for (const invalid of ['', 'short', 'a         b', 'a'.repeat(2001), note + '\u202e'])
      assert.equal(check(invalid, invalid), false);
    assert.equal(check(note, note, ' d'), false);
    assert.equal(check(note, note, 'd', 'a\u200b'), false);
  }
});
