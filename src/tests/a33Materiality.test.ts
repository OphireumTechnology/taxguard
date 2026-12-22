import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA33RiskMateriality as risk } from '../server/ai/workforce/batches/batch4ReviewRelease';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const input = { gross_income_cents: 1000000, disputed_position_cents: 50000, open_exceptions: 0, has_foreign_reporting: false };
function dispatch(payload: Record<string, unknown>) {
  return dispatchSpecializedAgent({ agentId: 'A33', payload } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
}
const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'a', tax_year: 2025 };
const evidence = ['t', 'other'].map(tenant_id => ({ ...scope, tenant_id, source_id: tenant_id,
  document_version: 1, quarantine_status: 'CLEAN', document_status: 'VERIFIED' }));
const ctx = { scope, evidence } as unknown as Parameters<typeof risk>[0];
test('both screens expose disagreement and citations stay scoped', () => {
  const result = risk(ctx, input);
  assert.deepEqual(result.findings[0]?.evidence_source_ids, ['t']);
  assert.deepEqual(result.structured_data.rationale, dispatch(input).structuredResult.rationale);
  assert.equal((result.structured_data.rationale as Record<string, unknown>).requires_reconciliation, true);
  assert.equal(result.structured_data.auto_approval_permitted, false);
});
test('rounds at the half basis point and caps extreme counts', () => {
  assert.equal(dispatch({ ...input, disputed_position_cents: 49949 }).structuredResult.score, 25);
  assert.equal(dispatch({ ...input, disputed_position_cents: 49950 }).structuredResult.score, 45);
  assert.equal(dispatch({ ...input, open_exceptions: Number.MAX_SAFE_INTEGER }).structuredResult.score, 100);
});
test('missing signals and zero denominator require human intervention', () => {
  assert.equal(risk(ctx, {}).status, 'EVIDENCE_REQUIRED');
  assert.equal(dispatch({ ...input, gross_income_cents: 0 }).status, 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
});
test('rejects malformed or conflicting signals', () => {
  for (const patch of [{ open_exceptions: -1 }, { gross_income_cents: '1' }, { foreign_reporting: true }])
    assert.throws(() => risk(ctx, { ...input, ...patch }));
});
