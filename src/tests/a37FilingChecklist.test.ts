import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA37FilingReadiness as readiness } from '../server/ai/workforce/batches/batch4ReviewRelease';

const scope = { tenant_id: 't', tax_case_id: 'case', client_id: 'client', tax_year: 2025 };
const actor = { uid: 'staff', tenant_id: 't', role: 'reviewer', status: 'active' };
const facts = { open_points: 0, serious_diagnostics: 0, approved_calculations: 1,
  returns: { current: 1, approved: 1, quality_passed: 1, authorized: 1, released: 1, signed: 1 } };
const caseRecord = { ...scope, status: 'READY', client_uid: 'client-user', preparationFacts: facts };
const evidence = ['return', 'signature', 'release', 'authorization', 'validation'].map((source_id, i) => ({
  ...scope, source_id, document_record_id: source_id, source_hash: String(i + 1).repeat(64), document_version: 2, document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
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

test('filing requires a valid principal and rejects revoked sessions', () => {
  for (const patch of [{ session_revoked: true }, { uid: '' }, { uid: ' staff' }])
    assert.throws(() => run({}, { actor: { ...actor, ...patch } }), { code: 'FILING_SCOPE_DENIED' });
});
test('conflicting authorization sources cannot clear filing checks', () => {
  for (const patch of [{ source_id: 'AUTHORIZATION' }, { tenant_id: 'foreign' }, { tax_year: 2024 }])
    assert.throws(() => run({}, { evidence: [...evidence, { ...evidence[3], ...patch }] }),
      { code: 'FILING_SOURCE_UNAVAILABLE' });
});
test('release and filing authorization cannot reuse one document under different IDs', () => {
  const rows = evidence.map(d => ({ ...d, document_record_id: d.source_id }));
  assert.equal(run({}, { evidence: rows }).status, 'ADVISORY');
  assert.throws(() => run({}, { evidence: rows.map(d => d.source_id === 'authorization'
    ? { ...d, document_record_id: 'RELEASE' } : d) }), { code: 'FILING_SOURCE_UNAVAILABLE' });
});

test('typed signatures, release and zero diagnostics cannot supersede missing or inconsistent server records', () => {
  for (const preparationFacts of [undefined, { ...facts, open_points: null },
    { ...facts, open_points: 1 }, { ...facts, serious_diagnostics: null }, { ...facts, serious_diagnostics: 1 },
    { ...facts, returns: null }, { ...facts, returns: { ...facts.returns, signed: null } },
    { ...facts, returns: { ...facts.returns, signed: 0 } }, { ...facts, returns: { ...facts.returns, released: 0 } },
    { ...facts, returns: { ...facts.returns, approved: 0 } }, { ...facts, returns: { ...facts.returns, quality_passed: 0 } },
    { ...facts, returns: { ...facts.returns, authorized: 0 } }, { ...facts, returns: { ...facts.returns, current: 2 } },
    { ...facts, returns: { ...facts.returns, current: 0 } }, { ...facts, returns: { ...facts.returns, signed: 2 } }]) {
    const result = run({}, { caseRecord: { ...caseRecord, preparationFacts } });
    assert.equal(result.status, 'REVIEW_REQUIRED');
    assert.equal(result.structured_data.filing_authorized, false);
  }
  const result = run();
  assert.equal(result.structured_data.recorded_filing_counts_complete, true);
  assert.equal(result.structured_data.exact_package_attested, false);
  assert.equal(result.structured_data.signatures_independently_verified, false);
});
test('a missing role-specific hash or record blocks filing readiness', () => {
  for (const patch of [{ source_hash: 'invalid' }, { document_record_id: undefined }]) {
    const result = run({}, { evidence: evidence.map(d => d.source_id === 'signature' ? { ...d, ...patch } : d) });
    assert.equal(result.status, 'REVIEW_REQUIRED');
    assert.ok((result.structured_data.unmet_gates as string[]).includes('filing_evidence_pins_complete'));
  }
});
test('a client cannot act as a filing reviewer even with a staff role', () => {
  assert.throws(() => run({}, { actor: { ...actor, uid: 'CLIENT-USER' } }), { code: 'FILING_SCOPE_DENIED' });
});
