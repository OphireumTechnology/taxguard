import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA36SignatureReadiness as readiness } from '../server/ai/workforce/batches/batch4ReviewRelease';
import { signatureChecklist } from '../server/ai/workforce/signatureChecklist';

const scope = { tenant_id: 't', tax_case_id: 'case', client_id: 'client', tax_year: 2025 };
const actor = { uid: 'staff', tenant_id: 't', role: 'reviewer', status: 'active' };
const facts = { open_points: 0, serious_diagnostics: 0, approved_calculations: 1,
  returns: { current: 1, approved: 1, quality_passed: 1, authorized: 1, released: 1, signed: null } };
const caseRecord = { ...scope, status: 'READY', client_uid: 'client-user', preparationFacts: facts };
const evidence = ['return', 'package', 'consent'].map((source_id, i) => ({ ...scope, source_id, document_record_id: source_id, source_hash: String(i + 1).repeat(64), document_version: 2,
  document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
const payload = { qc_approved: true, identity_verified: true, open_exceptions: 0, final_return_locked: true,
  consent_active: true, approved_return_version: 2, package_return_version: 2, consent_return_version: 2,
  package_issued_at_ms: Date.now() - 1000, package_expires_at_ms: Date.now() + 60000,
  return_source_id: 'return', package_source_id: 'package', consent_source_id: 'consent' };
function run(extra = {}, changes = {}) {
  return readiness({ scope, actor, caseRecord, evidence, ...changes } as unknown as Parameters<typeof readiness>[0], { ...payload, ...extra });
}
test('matching evidence never grants routing or signing authority', () => {
  assert.equal(run().status, 'ADVISORY');
  assert.equal(run().structured_data.routing_authorized, false);
  assert.equal(run().structured_data.signature_applied, false);
  const result = dispatchSpecializedAgent({ agentId: 'A36', payload } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
  assert.equal(result.structuredResult.signatureReady, false);
});
test('checks issue and expiry boundaries', () => {
  const data = { ...payload, package_issued_at_ms: 10, package_expires_at_ms: 20 };
  for (const now of [9, 10, 19, 20]) assert.equal(signatureChecklist(data, now).checks.package_in_window, now >= 10 && now < 20);
});
test('missing counts, stale versions and withdrawn consent block readiness', () => {
  for (const patch of [{ open_exceptions: undefined }, { package_return_version: 1 }, { consent_return_version: 1 },
    { consent_active: false }, { approved_return_version: 3, package_return_version: 3, consent_return_version: 3 }])
    assert.equal(run(patch).status, 'EVIDENCE_REQUIRED');
});
test('rejects ambiguous identity, invalid counts, reused and foreign evidence', () => {
  assert.throws(() => run({ taxpayer_identity_verified: false }));
  assert.throws(() => run({ open_exceptions: '0' }));
  assert.throws(() => run({ consent_source_id: 'package' }));
  assert.throws(() => run({}, { evidence: evidence.map(d => ({ ...d, tenant_id: 'other' })) }));
});

test('signature evidence requires a valid active principal', () => {
  for (const patch of [{ session_revoked: true }, { uid: '' }])
    assert.throws(() => run({}, { actor: { ...actor, ...patch } }), { code: 'SIGNATURE_SCOPE_DENIED' });
});
test('rejects ambiguous consent and reuse of a document across signature roles', () => {
  for (const patch of [{ quarantine_status: 'BLOCKED' }, { source_id: 'CONSENT' }, { tenant_id: 'foreign' }])
    assert.throws(() => run({}, { evidence: [...evidence, { ...evidence[2], ...patch }] }),
      { code: 'SIGNATURE_SOURCE_UNAVAILABLE' });
  const rows = evidence.map(d => ({ ...d, document_record_id: d.source_id }));
  assert.equal(run({}, { evidence: rows }).status, 'ADVISORY');
  assert.throws(() => run({}, { evidence: rows.map(d => d.source_id === 'consent'
    ? { ...d, document_record_id: 'PACKAGE' } : d) }), { code: 'SIGNATURE_SOURCE_UNAVAILABLE' });
});

test('typed assertions cannot substitute for complete server return counts and diagnostics', () => {
  for (const preparationFacts of [undefined, { ...facts, open_points: null },
    { ...facts, serious_diagnostics: null }, { ...facts, serious_diagnostics: 1 },
    { ...facts, returns: null }, { ...facts, returns: { ...facts.returns, current: 2 } },
    { ...facts, returns: { ...facts.returns, released: 0 } }]) {
    const result = run({}, { caseRecord: { ...caseRecord, preparationFacts } });
    assert.equal(result.status, 'EVIDENCE_REQUIRED');
    assert.equal(result.structured_data.routing_authorized, false);
  }
  const result = run();
  assert.equal(result.structured_data.recorded_signature_counts_complete, true);
  assert.equal(result.structured_data.taxpayer_identity_attested, false);
  assert.equal(result.structured_data.consent_contents_verified, false);
});
test('missing role-specific durable pins block readiness and client aliases cannot execute', () => {
  const result = run({}, { evidence: evidence.map(d => d.source_id === 'package'
    ? { ...d, source_hash: 'invalid' } : d) });
  assert.equal(result.status, 'EVIDENCE_REQUIRED');
  assert.ok((result.structured_data.unmet_prerequisites as string[]).includes('signature_evidence_pins_complete'));
  assert.throws(() => run({}, { actor: { ...actor, uid: 'CLIENT-USER' } }), { code: 'SIGNATURE_SCOPE_DENIED' });
});
