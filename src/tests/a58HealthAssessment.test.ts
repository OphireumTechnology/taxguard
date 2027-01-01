import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA58SystemHealth as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const ctx: any = { actor: { uid: 'staff', status: 'active', tenant_id: 't', role: 'admin' }, scope: { tenant_id: 't' }, evidence: [] };
const healthy = { database_ready: true, auth_ready: true, failed_jobs_count: 0, http_5xx_count_1h: 0 };
const dispatch = (payload: object, actorRole = 'admin') =>
  dispatchSpecializedAgent({ agentId: 'A58', tenantId: 't', actorRole, payload } as any);

test('stable probes remain advisory', () => {
  assert.equal(review(ctx, healthy).status, 'ADVISORY');
  assert.equal(dispatch(healthy).riskLevel, 'LOW');
});
test('queue growth triggers both handlers', () => {
  const p = { ...healthy, queue_age_seconds: 60, previous_queue_age_seconds: 30 };
  assert.equal(review(ctx, p).status, 'REVIEW_REQUIRED');
  assert.equal(dispatch(p).structuredResult?.queue_growing, true);
  assert.equal(dispatch(p).riskLevel, 'HIGH');
});
test('invalid and partial telemetry cannot clear review', () => {
  for (const p of [{}, { ...healthy, failed_jobs_count: -1 }, { ...healthy, queue_age_seconds: 5 }, { ...healthy, auth_ready: 'private' }]) {
    assert.equal(review(ctx, p).status, 'REVIEW_REQUIRED');
    assert.equal(dispatch(p).findings[0].code, 'A58_SYSTEM_DEGRADED');
    assert.ok(!dispatch(p).summary.includes('private'));
  }
});
test('worker errors escalate and outages are critical', () => {
  assert.equal(dispatch({ ...healthy, failed_jobs_count: 1 }).riskLevel, 'HIGH');
  assert.equal(dispatch({ ...healthy, database_ready: false }).riskLevel, 'CRITICAL');
});
test('deny tenant mismatch and client role', () => {
  assert.throws(() => review({ ...ctx, scope: { tenant_id: 'other' } }, healthy));
  assert.throws(() => dispatch(healthy, 'client'), /HEALTH_SCOPE_DENIED/);
});

test('flag queued work with no completions even when age is stable', () => {
  const sample = { ...healthy, queue_age_seconds: 30, previous_queue_age_seconds: 30,
    queue_depth: 2, jobs_completed_since_previous: 0 };
  assert.equal(review(ctx, sample).structured_data.queue_stalled, true);
  assert.equal(dispatch(sample).riskLevel, 'HIGH');
  assert.equal(dispatch({ ...sample, queue_depth: 0 }).riskLevel, 'LOW');
  assert.equal(dispatch({ ...sample, jobs_completed_since_previous: 1 }).riskLevel, 'LOW');
});

test('worker outage overrides incomplete progress and malformed metrics stay redacted', () => {
  assert.equal(dispatch({ ...healthy, worker_ready: false, queue_depth: 2 }).riskLevel, 'CRITICAL');
  for (const fields of [{ worker_ready: 'private' }, { queue_depth: 1 },
    { queue_depth: -1, jobs_completed_since_previous: 1 }]) {
    const result = dispatch({ ...healthy, ...fields });
    assert.equal(result.riskLevel, 'HIGH');
    assert.doesNotMatch(JSON.stringify(result), /private/);
  }
});

test('deny revoked and unidentified operations reviewers', () => {
  for (const patch of [{ uid: '' }, { session_revoked: true }])
    assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } }, healthy), /HEALTH_SCOPE_DENIED/);
});
