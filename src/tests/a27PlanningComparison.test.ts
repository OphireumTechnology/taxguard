import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA27TaxPlanning } from '../server/ai/workforce/batches/batch3TaxPreparation';

function run(extra: Record<string, unknown>, evidence = true) {
  return runA27TaxPlanning({ evidence: evidence ? [{ source_id: 'baseline', document_record_id: 'doc', document_version: 1, source_hash: '1'.repeat(64) }] : [], scope: { tax_year: 2025 } } as unknown as Parameters<typeof runA27TaxPlanning>[0],
    { baseline_tax_cents: 100, scenario_tax_cents: 80, strategy_name: 'First', ...extra });
}

test('compares costs independently against one baseline', () => {
  const result = run({ implementation_cost_cents: 25, rule_set: 'v1', assumptions: 'Same income',
    alternatives: [{ strategy_name: 'Second', scenario_tax_cents: 0 }] });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.findings[0]?.evidence_source_ids, []);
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

const context = { rule_set: 'v1', assumptions: 'Same income', implementation_cost_cents: 10 };
function links(cost: number, alternatives: { strategy_name: string; scenario_tax_cents: number; implementation_cost_cents: number }[] = []) {
  const calc = (calculation_ref: string, total_tax_cents: number) =>
    ({ source_id: 'baseline', tax_year: 2025, calculation_ref, rule_set: 'v1', total_tax_cents });
  return { baseline: calc('base', 100), assumptions_source_id: 'baseline', rule_set_source_id: 'baseline',
    scenarios: [
      { ...calc('first', 80), strategy_name: 'First', cost_evidence: { source_id: 'baseline', amount_cents: cost } },
      ...alternatives.map((row, i) => ({ ...calc('alternative-' + i, row.scenario_tax_cents), strategy_name: row.strategy_name,
        cost_evidence: { source_id: 'baseline', amount_cents: row.implementation_cost_cents } })),
    ] };
}
test('A27 retains tied strategies and the unchanged baseline when appropriate', () => {
  const alternatives = [
    { strategy_name: 'Second', scenario_tax_cents: 50, implementation_cost_cents: 40 },
    { strategy_name: 'Third', scenario_tax_cents: 0, implementation_cost_cents: 110 },
  ];
  const data = run({ ...context, alternatives, planning_evidence: links(10, alternatives) }).structured_data;
  assert.deepEqual(data.lowest_cost_strategies, ['First', 'Second']);
  assert.equal(data.maximum_net_benefit_cents, 10);
  assert.equal(data.baseline_among_lowest, false);
  const loss = run({ ...context, implementation_cost_cents: 21, planning_evidence: links(21) }).structured_data;
  assert.equal(loss.baseline_among_lowest, true);
  assert.deepEqual(loss.lowest_cost_strategies, []);
  assert.equal(loss.maximum_net_benefit_cents, 0);
});
test('A27 withholds rankings on missing costs or baseline evidence', () => {
  const result = run({ ...context, alternatives: [{ strategy_name: 'Other', scenario_tax_cents: 1 }] });
  assert.deepEqual(result.structured_data.missing_costs_for, ['Other']);
  assert.equal(result.structured_data.lowest_total_cost_cents, null);
  assert.equal(run(context, false).structured_data.maximum_net_benefit_cents, null);
  assert.equal(run({ ...context, implementation_cost_cents: 0, planning_evidence: links(0) }).structured_data.lowest_total_cost_cents, 80);
});
