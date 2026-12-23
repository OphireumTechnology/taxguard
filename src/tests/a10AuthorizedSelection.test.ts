import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA10DuplicateIndicator } from '../server/ai/workforce/batches/batch1FoundationCollection';

const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const doc = { ...scope, source_id: id(1), document_record_id: id(2), document_version: 1,
  source_hash: 'a'.repeat(64), quarantine_status: 'CLEAN', document_status: 'RELEASED' };
const run = (changes: object, overrides = {}) => runA10DuplicateIndicator({
  scope, caseRecord: scope, workflow_stage: 3, actor: { tenant_id: 'tenant', role: 'reviewer', status: 'active' },
  evidence: [doc, { ...doc, source_id: id(3), document_record_id: id(4), ...changes }], ...overrides,
} as any, {});

test('A10 compares only distinct authorized records', () => {
  assert.equal(run({}).findings[0].code, 'EXACT_BYTE_DUPLICATE_DETECTED');
  assert.equal(run({ document_record_id: id(2) }).findings[0].code, 'NO_EXACT_BYTE_DUPLICATE');
});
test('A10 rejects unsafe or missing quarantine state', () => {
  for (const quarantine_status of ['PENDING', 'QUARANTINED', 'INFECTED', undefined]) {
    assert.throws(() => run({ quarantine_status }));
  }
});
test('A10 rejects superseded and mixed-scope selections', () => {
  for (const change of [{ document_status: 'SUPERSEDED' }, { tenant_id: 'other' },
    { client_id: 'other' }, { tax_case_id: 'other' }, { tax_year: 2025 }]) assert.throws(() => run(change));
});
test('A10 requires authorized stage, case and actor', () => {
  for (const override of [{ workflow_stage: 2 }, { caseRecord: null }, { caseRecord: { ...scope, tax_year: 2025 } },
    { actor: { role: 'client', status: 'active', tenant_id: 'tenant' } }]) assert.throws(() => run({}, override));
});
