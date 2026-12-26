import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA32Exception } from '../server/ai/workforce/batches/batch4ReviewRelease';

const row = { code: 'W2_MISMATCH', severity: 'critical', task_id: 't1', source_id: 's1' };
const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
function run(exceptions: unknown, tenant_id = 'tenant') {
  const evidence = [{ ...scope, tenant_id, source_id: 's1', document_version: 2, document_status: 'VERIFIED', quarantine_status: 'CLEAN' }];
  return runA32Exception({ scope, evidence } as unknown as Parameters<typeof runA32Exception>[0], { exceptions });
}
test('dispatcher proposes individual routes without claiming evidence verification', () => {
  const exceptions = [row, { code: 'MISSING_FORM', severity: 'warning' }];
  const result = dispatchSpecializedAgent({ agentId: 'A32', payload: { exceptions } } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
  const drafts = result.structuredResult.drafts as Array<Record<string, unknown>>;
  assert.deepEqual(drafts.map(d => d.routed_to_role), ['CPA_EA', 'REVIEWER']);
  assert.deepEqual(drafts.map(d => d.category), ['RECONCILIATION', 'DOCUMENTATION']);
  assert.equal(drafts[0]?.evidence_verified, false);
});
test('binds verified evidence and rejects another tenant', () => {
  assert.deepEqual(run([row]).findings[0]?.evidence_source_ids, ['s1']);
  assert.throws(() => run([row], 'other'));
  assert.equal(run([{ ...row, source_id: undefined }]).status, 'EVIDENCE_REQUIRED');
});
test('invalid lists and duplicate failures cannot silently clear', () => {
  for (const input of [null, [row, row], [null], [{ ...row, severity: 'typo' }]]) assert.throws(() => run(input));
});
