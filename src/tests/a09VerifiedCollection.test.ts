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
