import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA38FilingManifest as manifest } from '../server/ai/workforce/batches/batch4ReviewRelease';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2025 };
const actor = { uid: 'staff', tenant_id: 't', status: 'active', role: 'ea' };
const caseRecord = { ...scope, status: 'READY', client_uid: 'client-identity',
  preparationFacts: { open_points: 0, approved_calculations: 1, serious_diagnostics: 0,
    returns: { current: 1, approved: 1, quality_passed: 1, authorized: 1, released: 1, signed: 1 } } };
const proof = { advisory_id: 'a37-advisory', decision_id: 'a37-ack', evidence_fingerprint: 'a'.repeat(64) };
const doc = { ...scope, source_id: 'pkg', document_version: 2, document_record_id: 'doc-pkg', source_hash: 'a'.repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
const payload = { included_forms: ['Form 1040', 'Schedule C'], package_source_id: 'pkg', package_version: 2, readiness_passed: true };
function run(extra = {}, changes = {}, readinessProof: typeof proof | null = proof) {
  return manifest({ scope, actor, caseRecord, evidence: [{ ...doc, ...changes }] } as unknown as Parameters<typeof manifest>[0],
    { ...payload, ...extra }, readinessProof).structured_data;
}
function dispatch(extra = {}, tenantId = 't') {
  return dispatchSpecializedAgent({ agentId: 'A38', tenantId, clientId: 'c', taxCaseId: 'case', taxYear: 2025,
    payload: { ...payload, ...extra } } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]).structuredResult;
}
test('v3 checksum is stable across form order and bound to server pin, unlike the experimental metadata draft', () => {
  assert.equal(run().manifest_sha256, run({ included_forms: ['Schedule C', 'FORM  1040'] }).manifest_sha256);
  assert.notEqual(run().manifest_sha256, dispatch().manifestSha256);
  assert.notEqual(run().manifest_sha256, run({}, { source_hash: 'b'.repeat(64) }).manifest_sha256);
  assert.notEqual(run().manifest_sha256, run({ package_version: 3 }).manifest_sha256);
});
test('rejects absent, malformed and duplicate forms', () => {
  for (const included_forms of [undefined, [], [null], ['1040', '1040 '], ['1040', 1]]) assert.throws(() => dispatch({ included_forms }));
});
test('rejects foreign or quarantined evidence and reports stale packages', () => {
  assert.throws(() => run({}, { tenant_id: 'other' }));
  assert.throws(() => run({}, { quarantine_status: 'PENDING' }));
  assert.deepEqual(run({ package_version: 1 }).blockers, ['STALE_PACKAGE', 'EXPLICIT_FILER_AUTHORIZATION_REQUIRED']);
});
test('never authorizes filing or transmits', () => {
  assert.equal(run().filing_authorized, false);
  assert.equal(dispatch().transmitted, false);
  assert.deepEqual(run({ readiness_passed: false }).blockers, ['A37_READINESS_REQUIRED', 'EXPLICIT_FILER_AUTHORIZATION_REQUIRED']);
});

test('missing version requires correction without claiming the package is stale', () => {
  const result = run({ package_version: undefined });
  assert.deepEqual(result.blockers, ['PACKAGE_REFERENCE_REQUIRED', 'EXPLICIT_FILER_AUTHORIZATION_REQUIRED']);
  assert.equal(result.handoff_status, 'CORRECTION_REQUIRED');
  assert.equal(run().handoff_status, 'AWAITING_FILER_REVIEW');
  assert.equal(run({}, {}, null).handoff_status, 'CORRECTION_REQUIRED');
  assert.equal(run({ readiness_passed: false }).handoff_status, 'CORRECTION_REQUIRED');
});
test('handoff rejects revoked sessions and conflicting package records', () => {
  const invoke = (changes: object) => manifest({ actor, scope, caseRecord, evidence: [doc], ...changes } as unknown as Parameters<typeof manifest>[0], payload);
  for (const patch of [{ session_revoked: true }, { uid: '' }])
    assert.throws(() => invoke({ actor: { ...actor, ...patch } }), { code: 'HANDOFF_SCOPE_DENIED' });
  for (const patch of [{ tenant_id: 'other' }, { source_id: 'PKG' }])
    assert.throws(() => invoke({ evidence: [doc, { ...doc, ...patch }] }), { code: 'HANDOFF_SOURCE_UNAVAILABLE' });
});
