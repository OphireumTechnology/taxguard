import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA28CalculationVerification as verify } from '../server/ai/workforce/batches/batch3TaxPreparation';

function run(extra: Record<string, unknown> = {}) {
  return verify({ evidence: [{ source_id: 'snapshot' }] } as unknown as Parameters<typeof verify>[0], {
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
    reported_balance_due_cents: 10, reported_refund_cents: 0 }).status, 'ADVISORY');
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
