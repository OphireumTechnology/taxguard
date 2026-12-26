import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA31ReturnDiagnostics as diagnose } from '../server/ai/workforce/batches/batch3TaxPreparation';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'a', tax_year: 2025 };
const evidence = ['snapshot', 'w2', 'unused'].map(source_id => ({ ...scope, source_id, document_version: 2,
  document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
const ctx = { scope, evidence } as unknown as Parameters<typeof diagnose>[0];
const row = { source_id: 'w2', withholding_cents: 32 };
function run(extra: Record<string, unknown> = {}) {
  return diagnose(ctx, { filing_status: 'SINGLE', taxable_income_cents: 100, total_tax_cents: 10,
    has_schedule_c_income: false, has_w2_withholding: true, w2_count: 1, snapshot_source_id: 'snapshot',
    w2_workpapers: [row], reported_w2_withholding_cents: 32, ...extra });
}
test('ties out supported withholding and cites only used evidence', () => {
  assert.equal(run().status, 'ADVISORY');
  assert.deepEqual(run().findings[0]?.evidence_source_ids, ['snapshot', 'w2']);
  assert.equal(run().structured_data.w2_withholding_sum_cents, 32);
});
test('missing inputs cannot yield clear diagnostics', () => {
  assert.equal(diagnose(ctx, {}).status, 'REVIEW_REQUIRED');
  assert.deepEqual(run({ filing_status: 'MFJ', has_schedule_c_income: true }).structured_data.missing_inputs,
    ['schedule_c_attached', 'spouse_present']);
});
test('groups discrepancies separately from warnings', () => {
  const data = run({ reported_w2_withholding_cents: 31, total_tax_cents: 0 }).structured_data;
  assert.deepEqual(data.blocking_codes, ['DIAG_W2_MISMATCH']);
  assert.deepEqual(data.warning_codes, ['DIAG_ZERO_TAX_ON_POSITIVE_INCOME']);
});
test('rejects duplicate and unauthorized sources and malformed inputs', () => {
  for (const extra of [{ w2_workpapers: [row, row] }, { snapshot_source_id: 'other' },
    { w2_count: -1 }, { has_w2_withholding: 'false' }, { total_tax_cents: 0.5 }])
    assert.throws(() => run(extra));
});
