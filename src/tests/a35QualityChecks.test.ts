import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA35QualityControl as qc } from '../server/ai/workforce/batches/batch4ReviewRelease';

const scope = { tenant_id: 't', tax_case_id: 'case', client_id: 'client', tax_year: 2025 };
const actor = { tenant_id: 't', uid: 'r', role: 'reviewer', status: 'active' };
const caseRecord = { ...scope, reviewer_uid: 'r', preparer_uid: 'p', status: 'READY' };
const doc = { ...scope, source_id: 'return', document_version: 2, document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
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
