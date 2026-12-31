import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA34ReviewerSupport as review } from '../server/ai/workforce/batches/batch4ReviewRelease';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2025 };
const actor = { uid: 'r', role: 'reviewer', status: 'active', tenant_id: 't' };
const caseRecord = { ...scope, active_stage: 6, client_uid: 'client', preparer_uid: 'p', reviewer_uid: 'r', status: 'IN_REVIEW' };
const evidence = ['doc','other'].map(source_id => ({ ...scope, source_id, document_version: 1,
  quarantine_status: 'CLEAN', document_status: 'VERIFIED' }));
const run = (extra = {}, changes = {}) => review({ scope, actor, caseRecord, evidence, ...changes } as unknown as Parameters<typeof review>[0],
  { workpapers_complete: true, unresolved_diagnostics: 0, evidence_source_ids: ['doc'], ...extra });

test('dispatcher never assumes missing checks passed', () => {
  const result = dispatchSpecializedAgent({ agentId: 'A34', payload: {} } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
  assert.equal(result.riskLevel, 'HIGH');
  assert.equal(result.structuredResult.unresolvedDiagnostics, null);
  assert.equal(result.structuredResult.workpapersComplete, false);
});
test('limits evidence and never records attestation', () => {
  assert.deepEqual(run().findings[0]?.evidence_source_ids, ['doc']);
  assert.equal(run().structured_data.attestation_recorded, false);
  assert.equal(run({ unresolved_diagnostics: 1 }).status, 'REVIEW_REQUIRED');
});
test('rejects self-review, closed cases and scope mismatch', () => {
  for (const patch of [{ preparer_uid: 'r' }, { reviewer_uid: 'other' }, { status: 'CLOSED' }, { tenant_id: 'x' }])
    assert.throws(() => run({}, { caseRecord: { ...caseRecord, ...patch } }));
  assert.throws(() => run({}, { evidence: [{ ...evidence[0], client_id: 'other' }] }));
});
test('rejects invalid counts, flags and question lists', () => {
  for (const patch of [{ unresolved_diagnostics: -1 }, { unresolved_diagnostics: '0' }, { workpapers_complete: 1 }, { review_questions: [null] }])
    assert.throws(() => run(patch));
});

test('A34 denies revoked sessions before evidence review', () => {
  assert.throws(() => run({}, { actor: { ...actor, session_revoked: true } }), { code: 'INDEPENDENT_REVIEW_REQUIRED' });
});
for (const patch of [{ preparer_uid: 'R' }, { client_uid: 'R' }, { client_uid: '' }, { active_stage: 3 }]) {
  test('A34 rejects ' + JSON.stringify(patch), () => {
    assert.throws(() => run({}, { caseRecord: { ...caseRecord, ...patch } }), { code: 'INDEPENDENT_REVIEW_REQUIRED' });
  });
}
for (const stage of [6, 10, 12, 13, 14]) test('independent support without advancement at stage ' + stage, () => {
  const result = run({}, { caseRecord: { ...caseRecord, active_stage: stage } });
  assert.equal(result.structured_data.workflow_advanced, false);
  assert.equal(result.structured_data.attestation_recorded, false);
});

test('partial verification cannot complete a whole-selection review', () => {
  const result = run({ evidence_source_ids: [] }, { evidence: [
    evidence[0], { ...evidence[1], document_status: 'RELEASED' },
  ] });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.findings[0]?.severity, 'HIGH');
  assert.deepEqual(result.findings[0]?.evidence_source_ids, ['doc']);
  assert.equal(result.structured_data.unverified_count, 1);
  assert.equal(result.structured_data.verified_count, 1);
});

for (const patch of [{ tenant_id: 'foreign' }, { source_id: 'doc', document_version: 0 }, { source_id: '' }]) {
  test('rejects inconsistent review evidence ' + JSON.stringify(patch), () => {
    assert.throws(() => run({}, { evidence: [evidence[0], { ...evidence[1], ...patch }] }),
      { code: 'REVIEW_SOURCE_UNAVAILABLE' });
  });
}

test('A34 separates verified sources from distinct records and rejects conflicting aliases', () => {
  const rows = evidence.map(e => ({ ...e, document_record_id: 'record', source_hash: 'a'.repeat(64) }));
  const all = { evidence_source_ids: [] };
  const result = run(all, { evidence: rows });
  assert.equal(result.structured_data.verified_count, 2);
  assert.equal(result.structured_data.distinct_verified_document_count, 1);
  assert.equal(run(all).structured_data.distinct_verified_document_count, null);
  for (const patch of [{ document_version: 2 }, { source_hash: 'b'.repeat(64) },
    { source_id: 'DOC' }, { document_status: 'RELEASED' }, { quarantine_status: 'BLOCKED' }])
    assert.throws(() => run({}, { evidence: [rows[0], { ...rows[1], document_record_id: 'RECORD', ...patch }] }),
      { code: 'REVIEW_SOURCE_UNAVAILABLE' });
});

test('A34 enforces the dispatcher selection boundary', () => {
  const rows = Array.from({ length: 51 }, (_, i) => ({ ...evidence[0], source_id: 'doc' + i }));
  const ids = rows.map(row => row.source_id);
  assert.equal(run({ evidence_source_ids: ids.slice(0, 50) }, { evidence: rows.slice(0, 50) }).structured_data.verified_count, 50);
  assert.throws(() => run({ evidence_source_ids: ids }, { evidence: rows }), { code: 'INVALID_REVIEW_CHECKLIST' });
});

test('A34 rejects duplicate selections and invisible questions', () => {
  for (const ids of [['doc', 'doc'], ['doc', 'DOC'], ['é', 'e\u0301']])
    assert.throws(() => run({ evidence_source_ids: ids }), { code: 'INVALID_REVIEW_CHECKLIST' });
  for (const question of [' \u200b ', 'first\u2028second', '\0'])
    assert.throws(() => run({ review_questions: [question] }), { code: 'INVALID_REVIEW_CHECKLIST' });
});

test('A34 assigns each blocked source one remediation without citing blocked IDs', () => {
  const result = run({ evidence_source_ids: [] }, { evidence: [
    evidence[0],
    { ...evidence[1], quarantine_status: 'BLOCKED', document_status: 'RELEASED', document_version: 0 },
    { ...evidence[1], source_id: 'pending', document_status: 'RELEASED', document_version: 0 },
    { ...evidence[1], source_id: 'stale', document_version: 0 },
  ] });
  assert.deepEqual(result.structured_data.evidence_blockers, { quarantine: 1, verification: 1, invalid_version: 1 });
  assert.equal(result.structured_data.unverified_count, 3);
  assert.deepEqual(result.findings[0]?.evidence_source_ids, ['doc']);
  assert.match(result.findings[0]!.summary, /quarantine review.*verification status.*valid document version/);
  assert.equal(result.status, 'REVIEW_REQUIRED');
});

test('both A34 paths require exact source IDs and visible review questions', () => {
  for (const payload of [
    { evidence_source_ids: [' doc '] },
    { evidence_source_ids: ['d\u200boc'] },
    { review_questions: ['\ufe0f'] },
    { review_questions: ['bad\ud800'] },
  ]) {
    assert.throws(() => run(payload), { code: 'INVALID_REVIEW_CHECKLIST' });
    assert.throws(() => dispatchSpecializedAgent({ agentId: 'A34', payload } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]), TypeError);
  }
});
