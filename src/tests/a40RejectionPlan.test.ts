import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA40RejectionResolution as resolve } from '../server/ai/workforce/batches/batch4ReviewRelease';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2025 };
const actor = { uid: 'staff', tenant_id: 't', status: 'active', role: 'accountant' };
const evidence = ['notice', 'return', 'unused'].map(source_id => ({ ...scope, source_id, document_version: 2,
  document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
const payload = { rejection_code: 'ind-517-01', rejection_source_id: 'notice', return_source_id: 'return', rejected_return_version: 2 };
function run(extra = {}, changes = {}) {
  return resolve({ scope, actor, caseRecord: scope, evidence, ...changes } as unknown as Parameters<typeof resolve>[0], { ...payload, ...extra });
}
test('both paths propose the same steps without resubmission', () => {
  const result = dispatchSpecializedAgent({ agentId: 'A40', payload } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
  assert.deepEqual(run().structured_data.correction_steps, result.structuredResult.correctionSteps);
  assert.equal(run().structured_data.diagnosis_category, 'DEPENDENCY_STATUS_CONFLICT');
  assert.equal(result.structuredResult.resubmissionAuthorized, false);
  assert.deepEqual(run().findings[0]?.evidence_source_ids, ['notice', 'return']);
});
test('missing notice and stale snapshot require evidence', () => {
  assert.equal(run({ rejection_source_id: undefined }).status, 'EVIDENCE_REQUIRED');
  assert.deepEqual(run({ rejected_return_version: 1 }).structured_data.evidence_gaps, ['RETURN_VERSION_MISMATCH']);
});
test('rejects foreign or reused sources and invalid codes', () => {
  assert.throws(() => run({}, { evidence: evidence.map(e => ({ ...e, tenant_id: 'other' })) }));
  assert.throws(() => run({ return_source_id: 'notice' }));
  assert.throws(() => run({ rejection_code: 'free text' }));
});
test('unknown rule routes to manual review', () => {
  assert.equal(run({ rejection_code: 'ZZ-999' }).structured_data.diagnosis_category, 'UNMAPPED_MEF_RULE');
});

test('evidence gaps precede routing to the correct human reviewer', () => {
  assert.equal(run().structured_data.next_action, 'PREPARER_REVIEW');
  assert.equal(run({ rejection_code: 'ZZ-999' }).structured_data.next_action, 'CPA_EA_ESCALATION');
  assert.equal(run({ rejection_code: 'ZZ-999', rejected_return_version: 1 }).structured_data.next_action, 'COLLECT_EVIDENCE');
});
test('denies revoked staff and ambiguous or reused rejection documents', () => {
  assert.throws(() => run({}, { actor: { ...actor, session_revoked: true } }), { code: 'REJECTION_SCOPE_DENIED' });
  for (const rows of [
    [...evidence, { ...evidence[0], source_id: 'NOTICE' }],
    [...evidence, { ...evidence[0], tenant_id: 'other' }],
    evidence.map(e => ({ ...e, document_record_id: 'same' })),
  ]) assert.throws(() => run({}, { evidence: rows }), { code: 'REJECTION_SOURCE_UNAVAILABLE' });
});
