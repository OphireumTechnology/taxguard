import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA37FilingReadiness as readiness } from '../server/ai/workforce/batches/batch4ReviewRelease';

const scope = { tenant_id: 't', tax_case_id: 'case', client_id: 'client', tax_year: 2025 };
const actor = { tenant_id: 't', role: 'reviewer', status: 'active' };
const caseRecord = { ...scope, status: 'READY' };
const evidence = ['return', 'signature', 'release', 'authorization', 'validation'].map(source_id => ({
  ...scope, source_id, document_version: 2, document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
const payload = { form_8879_signed: true, cpa_release_recorded: true, blocking_diagnostics: 0,
  filing_authorization_confirmed: true, package_validated: true, return_version: 2,
  signature_return_version: 2, release_return_version: 2, authorization_return_version: 2, validation_return_version: 2,
  return_source_id: 'return', signature_source_id: 'signature', release_source_id: 'release',
  authorization_source_id: 'authorization', validation_source_id: 'validation' };
function run(extra = {}, changes = {}) {
  return readiness({ scope, actor, caseRecord, evidence, ...changes } as unknown as Parameters<typeof readiness>[0], { ...payload, ...extra });
}
test('matching metadata never authorizes transmission', () => {
  assert.equal(run().status, 'ADVISORY');
  assert.equal(run().structured_data.filing_authorized, false);
  assert.equal(run().structured_data.filing_transmitted, false);
  const result = dispatchSpecializedAgent({ agentId: 'A37', payload } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
  assert.equal(result.structuredResult.readyForAuthorizedFiler, false);
  assert.equal(result.structuredResult.liveTransmissionEnabled, false);
});
test('missing counts, stale versions and failed validation block filing', () => {
  for (const patch of [{ blocking_diagnostics: undefined }, { signature_return_version: 1 }, { release_return_version: 1 },
    { authorization_return_version: 3 }, { validation_return_version: 1 }, { package_validated: false }])
    assert.equal(run(patch).status, 'REVIEW_REQUIRED');
});
test('already filed or revised returns cannot clear the checklist', () => {
  assert.equal(run({}, { caseRecord: { ...caseRecord, status: 'FILED' } }).status, 'REVIEW_REQUIRED');
  assert.equal(run({}, { evidence: evidence.map(e => ({ ...e, document_version: 3 })) }).status, 'REVIEW_REQUIRED');
});
test('rejects malformed flags, counts, reused references and foreign documents', () => {
  for (const patch of [{ form_8879_signed: 'false' }, { blocking_diagnostics: -1 }, { signature_source_id: 'return' }])
    assert.throws(() => run(patch));
  assert.throws(() => run({}, { evidence: evidence.map(e => ({ ...e, tenant_id: 'other' })) }));
});
