import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA60PracticeIntelligence as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const ctx: any = { actor: { status: 'active', tenant_id: 't', role: 'practice_manager' }, scope: { tenant_id: 't' }, evidence: [] };
const dispatch = (payload: object, actorRole = 'admin') =>
  dispatchSpecializedAgent({ agentId: 'A60', tenantId: 't', actorRole, payload } as any);
const base = { cases_by_stage: { intake: 8, review: 2 } };
const snapshot = { ...base, period: '2026-12', group_metrics: [
  { group: 'West', cases: 8, overdue: 0, pending_reviews: 6 },
  { group: 'East', cases: 2, overdue: 1, pending_reviews: 1 },
] };

test('stage-only and zero workloads', () => {
  assert.equal(review(ctx, base).status, 'ADVISORY');
  assert.equal(dispatch({ cases_by_stage: { intake: 0 } }).structuredResult?.totalCases, 0);
});
test('overdue work outranks queue size', () => {
  assert.match(review(ctx, snapshot).summary, /East in 2026-12/);
  assert.equal(dispatch(snapshot).riskLevel, 'HIGH');
});
test('reject inconsistent periods and totals', () => {
  assert.throws(() => dispatch({ ...snapshot, period: '2026-13' }));
  assert.throws(() => dispatch({ ...snapshot, cases_by_stage: { intake: 9 } }));
});
test('reject malformed and overflowing counts', () => {
  for (const intake of [-1, 0.5, '3', Number.MAX_SAFE_INTEGER]) {
    assert.throws(() => dispatch({ cases_by_stage: { intake, review: 1 } }), /INVALID_PRACTICE_METRICS/);
  }
});
test('reject foreign scope and client role', () => {
  assert.throws(() => review({ ...ctx, scope: { tenant_id: 'other' } }, base));
  assert.throws(() => dispatch(base, 'client'), /PRACTICE_SCOPE_DENIED/);
});
