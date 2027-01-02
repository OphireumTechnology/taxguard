import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA54Security as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const ctx = { scope: { tenant_id: 'firm' }, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'compliance' } };
const dispatch = (payload: unknown, actorRole = 'compliance') => dispatchSpecializedAgent({
  agentId: 'A54', tenantId: 'firm', actorRole, payload,
} as any);
const event = (i: number) => ({ tenant_id: 'firm', event_id: 'event-' + i, subject_ref: 'private_marker',
  kind: 'AUTH_FAILURE', occurred_at: new Date(Date.now() - i * 60000).toISOString() });

test('both counter formats trigger the same escalation', () => {
  for (const input of [{ cross_tenant_attempts_24h: 1 }, { prompt_injections_24h: 1 }, { auth_denials_24h: 25 }]) {
    assert.equal(dispatch(input).riskLevel, 'CRITICAL');
    assert.equal(review(ctx as any, input).findings[0]?.severity, 'CRITICAL');
  }
});
test('detect a burst without exposing identifiers or locking accounts', () => {
  const input = { security_events: [1, 3, 2, 4, 5].map(event) };
  const result = dispatch(input);
  assert.equal(result.riskLevel, 'HIGH');
  assert.equal(result.structuredResult.burst_subjects, 1);
  assert.equal(result.structuredResult.automated_lockout_executed, false);
  assert.doesNotMatch(JSON.stringify(result), /private_marker|event-1/);
});
test('ignore stale events and replayed deliveries and reject changed duplicates', () => {
  const first = event(1);
  const result = dispatch({ security_events: [first, first, event(1500)], auth_denials_24h: 0 });
  assert.equal(result.structuredResult.authDenials, 1);
  assert.equal(result.structuredResult.count_conflict, true);
  assert.throws(() => dispatch({ security_events: [first, { ...first, kind: 'PROMPT_INJECTION' }] }));
});
test('reject missing, malformed or conflicting telemetry', () => {
  for (const input of [{}, { auth_denials_24h: -1 }, { auth_denials_24h: 1, failed_auth_events_24h: 0 },
    { security_events: [event(-10)] }, { security_events: [{ ...event(2), raw: 'private' }] }])
    assert.throws(() => dispatch(input));
});
test('deny unauthorized roles, inactive actors and foreign records', () => {
  assert.throws(() => dispatch({ auth_denials_24h: 0 }, 'client'));
  assert.throws(() => dispatch({ security_events: [{ ...event(1), tenant_id: 'other' }] }));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, { auth_denials_24h: 1 }));
});

test('refer five distinct subjects in ten minutes without disclosing their identities', () => {
  const now = Date.now() - 1000;
  const rows = [10, 2, 0, 6, 3].map(i => ({ ...event(i), subject_ref: 'private_' + i,
    occurred_at: new Date(now - i * 60000).toISOString() }));
  const input = { security_events: [...rows, rows[0], event(1500)] };
  const result = dispatch(input);
  assert.equal(result.riskLevel, 'HIGH');
  assert.doesNotMatch(JSON.stringify(result), /private_/);
  for (const data of [result.structuredResult, review(ctx as any, input).structured_data]) {
    assert.equal(data.peak_failed_subjects_10m, 5);
    assert.equal(data.multi_subject_burst, true);
    assert.equal(data.burst_subjects, 0);
  }
  rows[0]!.occurred_at = new Date(now - 600001).toISOString();
  assert.equal(dispatch(input).structuredResult.peak_failed_subjects_10m, 4);
  assert.equal(dispatch(input).structuredResult.multi_subject_burst, false);
});

test('deny revoked or unidentified security reviewers', () => {
  for (const patch of [{ uid: '' }, { session_revoked: true }])
    assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } } as any, { auth_denials_24h: 0 }),
      /SECURITY_SCOPE_DENIED/);
});
