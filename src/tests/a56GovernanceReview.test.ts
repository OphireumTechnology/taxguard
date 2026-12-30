import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA56AiGovernance as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const ctx = { scope: { tenant_id: 'firm' }, actor: { uid: 'admin1', tenant_id: 'firm', status: 'active', role: 'admin' } };
const base = { tenant_id: 'firm', window_id: 'day1', agent_id: 'A10', model_version: 'm1', prompt_version: 'p1' };
const rule = { ...base, enabled: true, token_limit: 10 };
const run = { ...base, run_id: 'r1', tokens: 6 };
const input = { window_id: 'day1', registry_snapshot: [rule], usage_events: [run] };
const dispatch = (payload: unknown, actorRole = 'admin') => dispatchSpecializedAgent({
  agentId: 'A56', tenantId: 'firm', actorRole, payload,
} as any);

test('account for distinct runs once within the same budget window', () => {
  const data = dispatch({ ...input, usage_events: [run, run, { ...run, run_id: 'r2', tokens: 4 }] }).structuredResult;
  assert.equal(data.budgetBreaches, 0);
  assert.equal(data.duplicate_deliveries, 1);
  assert.equal(data.inspected_runs, 2);
});
test('refer model, prompt and aggregate budget drift in both handlers', () => {
  const sample = { ...input, usage_events: [run, { ...run, run_id: 'r2', model_version: 'm2', prompt_version: 'p2' }] };
  const result = dispatch(sample);
  assert.equal(result.riskLevel, 'CRITICAL');
  assert.deepEqual(result.structuredResult.proposals, review(ctx as any, sample).structured_data.proposals);
  assert.equal(result.structuredResult.budgetBreaches, 1);
  assert.equal(result.structuredResult.prompt_mismatches, 1);
});
test('reserved and disabled runs never change commissioning', () => {
  for (const agent_id of ['A39', 'A10']) {
    const result = dispatch({ ...input, registry_snapshot: [{ ...rule, agent_id, enabled: agent_id === 'A39' }],
      usage_events: [{ ...run, agent_id }] });
    assert.equal(result.structuredResult.unauthorized_runs, 1);
    assert.equal(result.structuredResult.commissioning_changed, false);
  }
});
test('reject inconsistent replay, mixed windows, empty and malformed counters', () => {
  for (const sample of [{}, { budget_breaches: -1 }, { ...input, usage_events: [run, { ...run, tokens: 9 }] },
    { ...input, window_id: 'day2' }]) assert.throws(() => dispatch(sample));
  assert.equal(dispatch({ active_kill_switches: 1 }).riskLevel, 'HIGH');
});
test('deny cross-tenant and unauthorized access', () => {
  assert.throws(() => dispatch(input, 'client'));
  assert.throws(() => dispatch({ ...input, usage_events: [{ ...run, tenant_id: 'other' }] }));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, input));
});

test('count each agent once across run and token limits and exclude retries', () => {
  const payload = { ...input, registry_snapshot: [{ ...rule, run_limit: 1 }],
    usage_events: [run, run, { ...run, run_id: 'r2' }] };
  const result = dispatch(payload);
  assert.equal(result.riskLevel, 'HIGH');
  for (const data of [result.structuredResult, review(ctx as any, payload).structured_data]) {
    assert.equal(data.budget_breaches, 1);
    assert.deepEqual(data.overages, [{ agent_id: 'A10', excess_tokens: 2, excess_runs: 1 }]);
    assert.deepEqual(data.proposals, [{ agent_id: 'A10', actions: ['REVIEW_TOKEN_BUDGET', 'REVIEW_RUN_LIMIT'] }]);
  }
  assert.deepEqual(dispatch({ ...payload, usage_events: [run, run] }).structuredResult.overages, []);
});

test('zero-token activity still consumes run quota and invalid limits fail closed', () => {
  const sample = (run_limit: unknown) => ({ ...input, registry_snapshot: [{ ...rule, run_limit }],
    usage_events: [{ ...run, tokens: 0 }] });
  assert.equal(dispatch(sample(0)).riskLevel, 'HIGH');
  for (const limit of [-1, null, 0.5, '1']) assert.throws(() => dispatch(sample(limit)));
});

test('deny revoked or unidentified governance reviewers', () => {
  for (const patch of [{ uid: '' }, { session_revoked: true }])
    assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } } as any, input), /GOVERNANCE_SCOPE_DENIED/);
});
