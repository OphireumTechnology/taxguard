import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA38FilingManifest as manifest } from '../server/ai/workforce/batches/batch4ReviewRelease';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2025 };
const actor = { tenant_id: 't', status: 'active', role: 'ea' };
const caseRecord = { ...scope, status: 'READY' };
const doc = { ...scope, source_id: 'pkg', document_version: 2, document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
const payload = { included_forms: ['Form 1040', 'Schedule C'], package_source_id: 'pkg', package_version: 2, readiness_passed: true };
function run(extra = {}, changes = {}) {
  return manifest({ scope, actor, caseRecord, evidence: [{ ...doc, ...changes }] } as unknown as Parameters<typeof manifest>[0],
    { ...payload, ...extra }).structured_data;
}
function dispatch(extra = {}, tenantId = 't') {
  return dispatchSpecializedAgent({ agentId: 'A38', tenantId, clientId: 'c', taxCaseId: 'case', taxYear: 2025,
    payload: { ...payload, ...extra } } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]).structuredResult;
}
test('retries produce the same checksum across handlers and form order', () => {
  assert.equal(run().manifest_sha256, dispatch({ included_forms: ['Schedule C', 'FORM  1040'] }).manifestSha256);
  assert.notEqual(run().manifest_sha256, dispatch({}, 'other').manifestSha256);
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
