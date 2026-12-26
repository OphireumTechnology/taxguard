import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA56AiGovernance as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const ctx = { scope: { tenant_id: 'firm' }, actor: { tenant_id: 'firm', status: 'active', role: 'admin' } };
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
