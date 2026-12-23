import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2026 };
const id = (n: number) => '00000000-0000-4000-8000-' + String(n).padStart(12, '0');
const doc = { ...scope, source_id: id(1), document_record_id: id(2), document_version: 1,
  source_hash: 'a'.repeat(64), quarantine_status: 'CLEAN', document_status: 'RELEASED' };
const ctx: any = { agentId: 'A10', actorUid: 'staff', actorRole: 'reviewer', workflowStage: 3,
  tenantId: 't', clientId: 'c', taxCaseId: 'case', taxYear: 2026, payload: { documents: [] } };
const authorized: any = { scope, caseRecord: { ...scope, active_stage: 3 }, workflow_stage: 3,
  actor: { uid: 'staff', role: 'reviewer', status: 'active', tenant_id: 't' },
  evidence: [doc, { ...doc, source_id: id(3), document_record_id: id(4) }] };

test('A10 requires a separate server projection', () => {
  assert.throws(() => dispatchSpecializedAgent({ ...ctx, payload: { authorized } }), /A10_SCOPE_DENIED/);
});
test('A10 ignores payload and refers authorized duplicates', () => {
  const report = dispatchSpecializedAgent(ctx, authorized);
  assert.equal(report.status, 'REVIEW_REQUIRED');
  assert.deepEqual(report.structuredResult.duplicateGroups, [{ sha256: doc.source_hash, documentIds: [id(2), id(4)] }]);
});
test('A10 rejects mismatched identity or scope', () => {
  for (const key of ['actorUid', 'actorRole', 'tenantId', 'clientId', 'taxCaseId', 'taxYear', 'workflowStage'])
    assert.throws(() => dispatchSpecializedAgent({ ...ctx, [key]: 'other' }, authorized), /A10_SCOPE_DENIED/);
});
test('A10 enforces quarantine and record distinctness', () => {
  assert.throws(() => dispatchSpecializedAgent(ctx, { ...authorized, evidence: [{ ...doc, quarantine_status: 'PENDING' }] }));
  assert.deepEqual(dispatchSpecializedAgent(ctx, { ...authorized, evidence: [doc, { ...doc, source_id: id(3) }] }).structuredResult.duplicateGroups, []);
});
