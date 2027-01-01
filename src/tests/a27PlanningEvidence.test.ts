import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { Json } from '../ai/types';
import { AGENT_INPUT_FIELDS } from '../ai/agentInputFields';
import { createPerAgentHarness, DOC_1, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const spec = getWorkforceAgentSpec('A27');
const create = () => createPerAgentHarness(spec);
function payload(cost = 10) {
  return { baseline_tax_cents: 100, scenario_tax_cents: 80, strategy_name: 'First',
    rule_set: 'rule-v1', assumptions: 'Comparable income', implementation_cost_cents: cost,
    alternatives: [{ strategy_name: 'Second', scenario_tax_cents: 50, implementation_cost_cents: 40 }],
    planning_evidence: {
      baseline: { source_id: DOC_1, tax_year: 2025, calculation_ref: 'calc-base', rule_set: 'rule-v1', total_tax_cents: 100 },
      scenarios: [
        { source_id: DOC_1, tax_year: 2025, calculation_ref: 'calc-first', rule_set: 'rule-v1', total_tax_cents: 80,
          strategy_name: 'First', cost_evidence: { source_id: DOC_2, amount_cents: cost } },
        { source_id: DOC_1, tax_year: 2025, calculation_ref: 'calc-second', rule_set: 'rule-v1', total_tax_cents: 50,
          strategy_name: 'Second', cost_evidence: { source_id: DOC_2, amount_cents: 40 } },
      ], assumptions_source_id: DOC_2, rule_set_source_id: DOC_1,
    } };
}
type Harness = ReturnType<typeof create>;
const execute = (h: Harness, p: Record<string, unknown> = payload()) =>
  h.dispatcher.executeAgent('executor', h.input({ evidence_source_ids: [DOC_1, DOC_2], payload: p }));
type Advisory = Awaited<ReturnType<typeof execute>>;
const approval = (a: Advisory) => ({ request_id: 'a27-independent-review', scope: SCOPE,
  advisory_id: a.advisory_id, expected_evidence_fingerprint: a.evidence_fingerprint,
  decision: 'APPROVE_PROPOSAL' as const, rationale: 'Independent comparison advisory review only.' });

test('A27 contract is discoverable and records linked comparison, exact pins and tied strategies', async () => {
  assert.ok(AGENT_INPUT_FIELDS.A27?.includes('planning_evidence'));
  assert.deepEqual(spec.authorized_inputs.filter(k => k !== 'scope'), AGENT_INPUT_FIELDS.A27);
  const h = create();
  const a = await execute(h);
  assert.equal(a.structured_data.comparison_status, 'EVIDENCE_LINKED_REPORTED_COMPARISON');
  assert.deepEqual(a.structured_data.lowest_cost_strategies, ['First', 'Second']);
  assert.equal(a.structured_data.lowest_total_cost_cents, 90);
  assert.match(a.summary, /First: tax 80, cost 10; Second: tax 50, cost 40/);
  assert.equal(a.structured_data.maximum_net_benefit_cents, 10);
  assert.deepEqual(a.structured_data.linked_evidence_pins, a.evidence_pins);
  assert.deepEqual(a.findings[0].evidence_source_ids, [DOC_1, DOC_2]);
  assert.equal(a.structured_data.baseline_approval_verified, false);
  assert.equal(a.structured_data.scenario_calculations_verified, false);
  assert.equal(a.structured_data.rule_set_approved, false);
  assert.equal(a.structured_data.presentation_authorized, false);
  assert.equal(a.structured_data.filing_authorized, false);
  assert.equal(a.structured_data.return_use, 'BLOCKED');
  assert.equal(a.external_submission_allowed, false);
  assert.deepEqual(h.store.advisories.get(a.advisory_id), a);
  assert.ok(a.permitted_decisions.includes('APPROVE_PROPOSAL'));
});
test('A27 generic selected documents are not calculation links; legacy advisory cannot approve', async () => {
  const h = create();
  const { planning_evidence: _omit, ...p } = payload();
  const a = await execute(h, p);
  assert.equal(a.structured_data.comparison_status, 'PROVISIONAL');
  assert.equal(a.structured_data.lowest_total_cost_cents, null);
  assert.deepEqual(a.findings[0].evidence_source_ids, []);
  assert.ok(!a.permitted_decisions.includes('APPROVE_PROPOSAL'));
  // Also guard historical persisted advisories that advertised approval.
  h.store.advisories.set(a.advisory_id, { ...a, permitted_decisions: spec.permitted_decisions });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', approval(a)), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
});
test('A27 flags independently mismatched baseline, scenario, cost and rule set', async () => {
  const p = payload();
  p.planning_evidence.baseline.total_tax_cents = 101;
  p.planning_evidence.scenarios[0].total_tax_cents = 81;
  p.planning_evidence.scenarios[1].cost_evidence.amount_cents = 41;
  p.planning_evidence.scenarios[1].rule_set = 'rule-v2';
  const a = await execute(create(), p);
  assert.deepEqual(a.structured_data.evidence_review_blockers, [
    'baseline:tax_mismatch', 'First:tax_mismatch', 'Second:rule_set_mismatch', 'Second:cost_mismatch',
  ]);
  assert.equal(a.structured_data.lowest_total_cost_cents, null);
  assert.ok(!a.permitted_decisions.includes('APPROVE_PROPOSAL'));
});
test('A27 distinguishes explicit zero cost from missing cost and cost proof', async () => {
  const p = payload(0);
  const complete = await execute(create(), p);
  assert.equal(complete.structured_data.lowest_total_cost_cents, 80);
  const { cost_evidence: _remove, ...withoutCostProof } = p.planning_evidence.scenarios[0];
  const incomplete = await execute(create(), { ...p, planning_evidence: { ...p.planning_evidence,
    scenarios: [withoutCostProof, p.planning_evidence.scenarios[1]] } });
  assert.equal(incomplete.structured_data.lowest_total_cost_cents, null);
  assert.ok((incomplete.structured_data.evidence_review_blockers as string[]).includes('First:missing_cost_link'));
  const { implementation_cost_cents: _cost, ...withoutCost } = p;
  const missing = await execute(create(), withoutCost);
  assert.deepEqual(missing.structured_data.missing_costs_for, ['First']);
  assert.ok(!missing.permitted_decisions.includes('APPROVE_PROPOSAL'));
});
test('A27 requires separate assumptions and rule set references', async () => {
  const p = payload();
  const { rule_set_source_id: _rules, assumptions_source_id: _assumptions, ...links } = p.planning_evidence;
  const a = await execute(create(), { ...p, planning_evidence: links });
  assert.ok((a.structured_data.evidence_review_blockers as string[]).includes('missing_assumptions_link'));
  assert.ok((a.structured_data.evidence_review_blockers as string[]).includes('missing_rule_set_link'));
  assert.ok(!a.permitted_decisions.includes('APPROVE_PROPOSAL'));
});
test('A27 rejects references outside selected evidence, including a foreign source', async () => {
  const p = payload();
  p.planning_evidence.baseline.source_id = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
  const h = create();
  await assert.rejects(execute(h, p), { code: 'TAX_PLANNING_SOURCE_OUT_OF_SCOPE', status: 403 });
  assert.equal(h.store.advisories.size, 0);
});
test('A27 rejects wrong-year, reused calculation references, unknown or duplicate strategy links', async () => {
  for (const [mutate, code] of [
    [(p: ReturnType<typeof payload>) => { p.planning_evidence.baseline.tax_year = 2024; }, 'TAX_PLANNING_EVIDENCE_YEAR_MISMATCH'],
    [(p: ReturnType<typeof payload>) => { p.planning_evidence.scenarios[0].calculation_ref = 'CALC-BASE'; }, 'TAX_PLANNING_DUPLICATE_CALCULATION_REFERENCE'],
    [(p: ReturnType<typeof payload>) => { p.planning_evidence.scenarios[0].strategy_name = 'Unknown'; }, 'TAX_PLANNING_UNKNOWN_OR_DUPLICATE_SCENARIO'],
    [(p: ReturnType<typeof payload>) => { p.planning_evidence.scenarios[1].strategy_name = 'first'; }, 'TAX_PLANNING_UNKNOWN_OR_DUPLICATE_SCENARIO'],
  ] as const) {
    const p = payload(); mutate(p);
    const h = create();
    await assert.rejects(execute(h, p), { code, status: 400 });
    assert.equal(h.store.advisories.size, 0);
  }
});
test('A27 keeps tenant assignment and independent CPA/EA review boundaries', async () => {
  const h = create();
  const input = h.input({ evidence_source_ids: [DOC_1, DOC_2], payload: payload() });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), { status: 403 });
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), { status: 403 });
  const a = await execute(h);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', approval(a)), { status: 403 });
  await assert.rejects(h.dispatcher.recordHumanDecision('other_tenant', approval(a)), { status: 403 });
  const result = await h.dispatcher.recordHumanDecision('reviewer', approval(a));
  assert.equal(result.decision, 'APPROVE_PROPOSAL');
  assert.equal(h.store.decisions.size, 1);
});
test('A27 rejects stale pins and altered persisted ranking or link pins at approval', async () => {
  const stale = create();
  const a = await execute(stale);
  stale.reviseEvidence(DOC_1);
  await assert.rejects(stale.dispatcher.recordHumanDecision('reviewer', approval(a)), { status: 409 });
  const patches: Record<string, Json>[] = [
    { lowest_total_cost_cents: 1 },
    { linked_evidence_pins: [] },
    { baseline_approval_verified: true },
  ];
  for (const patch of patches) {
    const h = create();
    const r = await execute(h);
    h.store.advisories.set(r.advisory_id, { ...r, structured_data: { ...r.structured_data, ...patch } });
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', approval(r)), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
    assert.equal(h.store.decisions.size, 0);
  }
});
test('A27 permits revalidation after JSONB-style key reorder and idempotent execution', async () => {
  const h = create();
  const input = h.input({ idempotency_key: 'a27-linked-comparison', evidence_source_ids: [DOC_1, DOC_2], payload: payload() });
  const a = await h.dispatcher.executeAgent('executor', input);
  const replay = await h.dispatcher.executeAgent('executor', input);
  assert.equal(replay.advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
  const reordered = Object.fromEntries(Object.entries(a.structured_data).reverse());
  h.store.advisories.set(a.advisory_id, { ...a, structured_data: reordered });
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer', approval(a))).decision, 'APPROVE_PROPOSAL');
});

test('A27 failed idempotent attempt is recorded and corrected input requires a fresh key', async () => {
  const h = create();
  const p = payload();
  p.planning_evidence.baseline.tax_year = 2024;
  const invalid = h.input({ idempotency_key: 'a27-invalid-attempt', evidence_source_ids: [DOC_1, DOC_2], payload: p });
  await assert.rejects(h.dispatcher.executeAgent('executor', invalid), { code: 'TAX_PLANNING_EVIDENCE_YEAR_MISMATCH' });
  assert.equal(h.store.advisories.size, 0);
  assert.equal([...h.store.jobs.values()][0]?.status, 'FAILED');
  await assert.rejects(h.dispatcher.executeAgent('executor', invalid), { code: 'WORKFORCE_PREVIOUS_ATTEMPT_FAILED' });
  const corrected = h.input({ idempotency_key: 'a27-corrected-attempt', evidence_source_ids: [DOC_1, DOC_2], payload: payload() });
  const a = await h.dispatcher.executeAgent('executor', corrected);
  assert.equal(a.structured_data.comparison_status, 'EVIDENCE_LINKED_REPORTED_COMPARISON');
  assert.equal(h.store.advisories.size, 1);
});
