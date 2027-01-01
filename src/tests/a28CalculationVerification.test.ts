import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA28CalculationVerification as verify } from '../server/ai/workforce/batches/batch3TaxPreparation';

function run(extra: Record<string, unknown> = {}) {
  return verify({ scope: { tax_year: 2025 }, evidence: [{ source_id: 'snapshot', document_record_id: 'snapshot-doc', document_version: 1, source_hash: '1'.repeat(64) }, { source_id: 'output', document_record_id: 'output-doc', document_version: 1, source_hash: '2'.repeat(64) }] } as unknown as Parameters<typeof verify>[0], {
    snapshot_source_id: 'snapshot', engine_version: 'v1', rule_set_id: 'annual',
    computed_total_tax_cents: 100, total_payments_and_credits_cents: 120,
    reported_balance_due_cents: 0, reported_refund_cents: 20,
    tax_components_cents: [70, 30], payment_components_cents: [120], ...extra,
  });
}

test('ties refund and balance to supplied components without claiming replay', () => {
  assert.equal(run().structured_data.components_and_balances_match, true);
  assert.equal(run().structured_data.engine_replayed, false);
  assert.deepEqual(run().findings[0]?.evidence_source_ids, ['snapshot']);
  assert.equal(run({ computed_total_tax_cents: 130, tax_components_cents: [130],
    reported_balance_due_cents: 10, reported_refund_cents: 0 }).status, 'REVIEW_REQUIRED');
});
test('detects offsetting discrepancies despite matching net refund', () => {
  const result = run({ tax_components_cents: [101], payment_components_cents: [121] });
  assert.equal(result.findings[0]?.severity, 'CRITICAL');
  assert.deepEqual(result.structured_data.discrepancies, ['tax_components_cents', 'payment_components_cents']);
});
test('missing zero and missing provenance require review', () => {
  for (const key of ['reported_balance_due_cents', 'snapshot_source_id', 'engine_version', 'rule_set_id', 'tax_components_cents']) {
    const result = run({ [key]: undefined });
    assert.equal(result.status, 'REVIEW_REQUIRED');
    assert.deepEqual(result.structured_data.missing_inputs, [key]);
  }
});
test('rejects unknown sources, malformed amounts and overflow', () => {
  assert.throws(() => run({ snapshot_source_id: 'other' }));
  for (const value of [null, -1, 0.5, '0']) assert.throws(() => run({ reported_balance_due_cents: value }));
  assert.throws(() => run({ tax_components_cents: [Number.MAX_SAFE_INTEGER, 1] }));
});

const output = { source_id: 'output', snapshot_source_id: 'snapshot', engine_version: 'v1', rule_set_id: 'annual',
  computed_total_tax_cents: 100, total_payments_and_credits_cents: 120, balance_due_cents: 0, refund_cents: 20 };
test('A28 detects equal shifts in comparison tax and payments despite identical refund', () => {
  const result = run({ comparison_output: { ...output, computed_total_tax_cents: 101, total_payments_and_credits_cents: 121 } });
  assert.equal(result.findings[0]?.severity, 'CRITICAL');
  assert.deepEqual(result.structured_data.discrepancies, [
    'comparison_output.computed_total_tax_cents', 'comparison_output.total_payments_and_credits_cents']);
  const match = run({ comparison_output: output });
  assert.deepEqual(match.findings[0]?.evidence_source_ids, ['output', 'snapshot']);
  assert.equal(match.structured_data.evidence_linked_comparison_match, false);
  assert.equal(match.status, 'REVIEW_REQUIRED');
  assert.equal(match.structured_data.engine_replayed, false);
});
test('A28 rejects unrelated comparison evidence, inconsistent versions and missing amounts', () => {
  for (const patch of [{ source_id: 'outside' }, { source_id: 'snapshot' }, { engine_version: 'v2' },
    { rule_set_id: 'other' }, { snapshot_source_id: 'other' }, { balance_due_cents: undefined }])
    assert.throws(() => run({ comparison_output: { ...output, ...patch } }), /CALC_/);
});
