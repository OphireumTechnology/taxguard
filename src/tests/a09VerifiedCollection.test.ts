import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA09MissingDocument as review } from '../server/ai/workforce/batches/batch1FoundationCollection';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2026 };
const row = { ...scope, source_id: 's', document_type: 'w2', document_status: 'VERIFIED',
  quarantine_status: 'CLEAN', document_version: 1 };
const run = (evidence: unknown[], expected: unknown = [' W2 ', 'w2'], received: string[] = []) =>
  review({ scope, evidence } as unknown as Parameters<typeof review>[0],
    { expected_document_types: expected, received_document_types: received });

test('caller reports cannot establish verification', () => {
  const result = run([], ['W2', '1099'], ['w2']);
  assert.equal(result.status, 'EVIDENCE_REQUIRED');
  assert.deepEqual(result.structured_data?.pending_review_documents, ['W2']);
  assert.deepEqual(result.structured_data?.unreported_documents, ['1099']);
});
test('only verified scoped rows satisfy a type', () => {
  for (const patch of [{ tenant_id: 'x' }, { client_id: 'x' }, { tax_case_id: 'x' }, { tax_year: 2025 },
    { quarantine_status: 'PENDING' }, { document_status: 'SUPERSEDED' }, { document_version: 0 }]) {
    const result = run([{ ...row, ...patch }]);
    assert.equal(result.status, 'EVIDENCE_REQUIRED');
    assert.deepEqual(result.findings[0].evidence_source_ids, []);
  }
  assert.equal(run([row]).status, 'ADVISORY');
});
test('released evidence awaits review and equivalent labels collapse', () => {
  assert.deepEqual(run([{ ...row, document_status: 'RELEASED' }]).structured_data?.pending_review_documents, ['W2']);
});
test('empty or malformed expectations never establish completeness', () => {
  assert.equal(run([], []).status, 'REVIEW_REQUIRED');
  assert.throws(() => run([], ['W2', null]));
});

function assess(status: string, level = 'REQUIRED', patch = {}) {
  const item = { requirementId: 'item', engagementId: 'eng', taxYear: 2026, requirementLevel: level, status };
  const stageTwoManifest = { manifestId: 'm', manifestVersion: 3, engagementId: 'eng', clientId: 'c',
    taxYear: 2026, requirements: [item], ...patch };
  const caseRecord = { ...scope, active_stage: 2, engagement_id: 'eng', stageTwoManifest };
  return review({ scope, caseRecord, evidence: [] } as unknown as Parameters<typeof review>[0],
    { received_document_types: ['W2'], stageTwoManifest: {} });
}
test('manifest separates pending, correction and optional requirements', () => {
  assert.equal(assess('MATCHED').status, 'REVIEW_REQUIRED');
  assert.equal(assess('WRONG_YEAR').status, 'EVIDENCE_REQUIRED');
  assert.equal(assess('MISSING', 'OPTIONAL').status, 'ADVISORY');
  assert.equal(assess('SATISFIED').status, 'ADVISORY');
  assert.equal(assess('EXPECTED', 'REQUIRED', { requirements: [] }).status, 'REVIEW_REQUIRED');
});
test('rejects unknown status, foreign engagement and invalid revision', () => {
  assert.throws(() => assess('UNKNOWN'));
  assert.throws(() => assess('MATCHED', 'REQUIRED', { engagementId: 'other' }));
  assert.throws(() => assess('MATCHED', 'REQUIRED', { manifestVersion: 0 }));
});
