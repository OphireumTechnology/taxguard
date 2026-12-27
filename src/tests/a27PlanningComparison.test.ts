import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA27TaxPlanning } from '../server/ai/workforce/batches/batch3TaxPreparation';

function run(extra: Record<string, unknown>, evidence = true) {
  return runA27TaxPlanning({ evidence: evidence ? [{ source_id: 'baseline' }] : [] } as unknown as Parameters<typeof runA27TaxPlanning>[0],
    { baseline_tax_cents: 100, scenario_tax_cents: 80, strategy_name: 'First', ...extra });
}

test('compares costs independently against one baseline', () => {
  const result = run({ implementation_cost_cents: 25, rule_set: 'v1', assumptions: 'Same income',
    alternatives: [{ strategy_name: 'Second', scenario_tax_cents: 0 }] });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.findings[0]?.evidence_source_ids, ['baseline']);
  assert.deepEqual(result.structured_data.missing_inputs, []);
  assert.deepEqual(result.structured_data.comparisons, [
    { strategy_name: 'First', scenario_tax_cents: 80, estimated_savings_cents: 20, implementation_cost_cents: 25, net_benefit_cents: -5, tax_change: 'DECREASE' },
    { strategy_name: 'Second', scenario_tax_cents: 0, estimated_savings_cents: 100, implementation_cost_cents: null, net_benefit_cents: null, tax_change: 'DECREASE' },
  ]);
});
test('flags missing context and reports increases accurately', () => {
  const result = run({ scenario_tax_cents: 110 }, false);
  assert.match(result.summary, /10 cents higher/);
  assert.deepEqual(result.structured_data.missing_inputs, ['rule_set', 'assumptions', 'baseline_evidence']);
  assert.equal(result.structured_data.presentation_authorized, false);
  assert.match(run({ scenario_tax_cents: 100 }).summary, /unchanged/);
});
test('rejects ambiguous names, baseline overrides and malformed totals', () => {
  for (const row of [{ strategy_name: ' FIRST ' }, { baseline_tax_cents: 1 }, { scenario_tax_cents: 0.1 },
    { implementation_cost_cents: -1 }, { implementation_cost_cents: Number.MAX_SAFE_INTEGER }])
    assert.throws(() => run({ alternatives: [{ strategy_name: 'Other', scenario_tax_cents: 1, ...row }] }));
});
