import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA35QualityControl as qc } from '../server/ai/workforce/batches/batch4ReviewRelease';

const scope = { tenant_id: 't', tax_case_id: 'case', client_id: 'client', tax_year: 2025 };
const actor = { tenant_id: 't', uid: 'r', role: 'reviewer', status: 'active' };
const facts = { open_points: 0, serious_diagnostics: 0, approved_calculations: 1,
  returns: { current: 1, approved: 1, quality_passed: 0, authorized: 0, released: 0, signed: null } };
const caseRecord = { ...scope, reviewer_uid: 'r', preparer_uid: 'p', client_uid: 'client-user', status: 'READY', preparationFacts: facts };
const doc = { ...scope, source_id: 'return', document_record_id: 'ret-record', source_hash: 'a'.repeat(64),
  document_version: 2, document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
const payload = { second_level_review_signed: true, reconciliations_tied: true, citations_verified: true,
  critical_diagnostics: 0, open_exceptions: 0, reviewed_version: 2, return_source_id: 'return' };
function run(extra = {}, changes = {}) {
  return qc({ scope, actor, caseRecord, evidence: [doc], ...changes } as unknown as Parameters<typeof qc>[0], { ...payload, ...extra });
}
test('matched snapshot is advisory and never approves release', () => {
  assert.deepEqual(run().structured_data.failed_checks, []);
  assert.equal(run().structured_data.qc_approved, false);
  assert.equal(run().structured_data.release_authorized, false);
});
test('stale versions, missing inputs and open exceptions block QC', () => {
  for (const patch of [{ reviewed_version: 1 }, { critical_diagnostics: undefined }, { open_exceptions: 1 }, { citations_verified: undefined }])
    assert.equal(run(patch).status, 'REVIEW_REQUIRED');
});
test('rejects invalid inputs, self-review and foreign documents', () => {
  assert.throws(() => run({ second_level_review_signed: 'false' }));
  assert.throws(() => run({ critical_diagnostics: -1 }));
  assert.throws(() => run({}, { actor: { ...actor, uid: 'p' } }));
  assert.throws(() => run({}, { evidence: [{ ...doc, tenant_id: 'other' }] }));
});
test('dispatcher cannot assert readiness from supplied flags alone', () => {
  const result = dispatchSpecializedAgent({ agentId: 'A35', payload } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
  assert.equal(result.structuredResult.qcReady, false);
  assert.equal(result.structuredResult.evidencePending, true);
});

test('QC denies revoked, unassigned and case-aliased preparer sessions', () => {
  for (const patch of [{ session_revoked: true }, { uid: 'other' }, { uid: 'P', role: 'cpa' }])
    assert.throws(() => run({}, { actor: { ...actor, ...patch } }), { code: 'QC_INDEPENDENT_ACCESS_REQUIRED' });
  assert.equal(run({}, { actor: { ...actor, uid: 'independent', role: 'ea' } }).status, 'ADVISORY');
});
test('QC rejects conflicting return references before filtering eligibility', () => {
  for (const patch of [{ quarantine_status: 'BLOCKED' }, { tenant_id: 'other' }, { source_id: 'RETURN' }])
    assert.throws(() => run({}, { evidence: [doc, { ...doc, ...patch }] }), { code: 'QC_SOURCE_UNAVAILABLE' });
  assert.throws(() => run({}, { evidence: [{ ...doc, document_version: 0 }] }), { code: 'QC_SOURCE_UNAVAILABLE' });
});

test('recorded counts are required independently of entered flags and version metadata', () => {
  for (const [patch, gate] of [
    [{ open_points: null }, 'recorded_open_point_count_available'],
    [{ serious_diagnostics: undefined }, 'recorded_serious_diagnostic_count_available'],
    [{ serious_diagnostics: -1 }, 'recorded_serious_diagnostic_count_available'],
    [{ returns: null }, 'recorded_return_approval_counts_available'],
    [{ returns: { ...facts.returns, approved: 2 } }, 'recorded_return_approval_counts_available'],
    [{ returns: { ...facts.returns, current: 0, approved: 0 } }, 'recorded_current_returns_approved'],
    [{ returns: { ...facts.returns, approved: 0 } }, 'recorded_current_returns_approved'],
  ] as const) {
    const result = run({}, { caseRecord: { ...caseRecord, preparationFacts: { ...facts, ...patch } } });
    assert.equal(result.status, 'REVIEW_REQUIRED');
    assert.ok((result.structured_data.failed_checks as string[]).includes(gate));
  }
  const noFacts = run({}, { caseRecord: { ...caseRecord, preparationFacts: undefined } });
  assert.equal(noFacts.status, 'REVIEW_REQUIRED');
  assert.equal(noFacts.structured_data.recorded_qc_counts_complete, false);
  const enteredMissing = run({ critical_diagnostics: undefined, second_level_review_signed: undefined });
  assert.equal(enteredMissing.status, 'REVIEW_REQUIRED');
  assert.equal(enteredMissing.structured_data.critical_diagnostics, null);
});

test('QC evidence pin is complete but never attests identity, contents or signoff', () => {
  const result = run();
  assert.equal(result.status, 'ADVISORY');
  assert.deepEqual(result.structured_data.return_evidence_pin, {
    source_id: 'return', document_record_id: 'ret-record', document_version: 2, source_hash: 'a'.repeat(64),
  });
  assert.deepEqual(result.structured_data.recorded_qc_counts, { open_points: 0, serious_diagnostics: 0, current_returns: 1, approved_returns: 1 });
  assert.equal(result.structured_data.reviewed_return_identity_verified, false);
  assert.equal(result.structured_data.return_contents_verified, false);
  assert.equal(result.structured_data.formal_qc_attestation_recorded, false);
  assert.equal(run({}, { evidence: [{ ...doc, source_hash: undefined }] }).status, 'REVIEW_REQUIRED');
});

test('QC denies a client alias even with an independent CPA role', () => {
  assert.throws(() => run({}, { actor: { ...actor, uid: 'CLIENT-USER', role: 'cpa' } }),
    { code: 'QC_INDEPENDENT_ACCESS_REQUIRED' });
  assert.equal(run({}, { caseRecord: { ...caseRecord, reviewer_uid: 'CLIENT-USER' },
    actor: { ...actor, uid: 'legitimate', role: 'cpa' } }).status, 'REVIEW_REQUIRED');
});
