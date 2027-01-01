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

test('A32 preserves critical A31 findings through both routes despite downgraded input', () => {
  for (const code of ['diag_w2_wage_mismatch', 'DIAG_W2_MISMATCH', 'DIAG_MISSING_SCHEDULE_C',
    'DIAG_WITHHOLDING_WITHOUT_W2', 'DIAG_MFJ_MISSING_SPOUSE', 'DIAG_INCOMPLETE']) {
    const exceptions = [{ ...row, code, severity: 'info' }];
    const result = dispatchSpecializedAgent({ agentId: 'A32', payload: { exceptions } } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
    assert.equal(result.riskLevel, 'CRITICAL');
    const scoped = run(exceptions);
    assert.equal(scoped.structured_data.critical_count, 1);
    const [draft] = JSON.parse(JSON.stringify(scoped.structured_data.routed_exceptions));
    assert.equal(draft.reported_severity, 'INFO');
    assert.equal(draft.routed_to_role, 'CPA_EA');
    assert.equal(draft.auto_resolved, false);
  }
});
test('A32 leaves ordinary diagnostic warnings nonblocking', () => {
  assert.equal(run([{ ...row, code: 'DIAG_ZERO_TAX_ON_POSITIVE_INCOME', severity: 'warning' }]).structured_data.critical_count, 0);
});
