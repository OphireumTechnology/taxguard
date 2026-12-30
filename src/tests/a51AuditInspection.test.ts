import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA51AuditTrail as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const ctx = { scope: { tenant_id: 'firm' }, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'compliance' } };
const start = { tenant_id: 'firm', event_id: 'p', event_type: 'PROPOSAL', correlation_id: 'a' };
const end = { ...start, event_id: 'd', event_type: 'DECISION', proposal_event_id: 'p' };
const sample = (audit_events: unknown[]) => ({ audit_events, expected_sequence: ['PROPOSAL', 'DECISION'] });
const dispatch = (payload: unknown, actorRole = 'compliance') => dispatchSpecializedAgent({
  agentId: 'A51', tenantId: 'firm', actorRole, payload,
} as any);

test('interleaved proposals remain independent and require review', () => {
  const input = sample([start, { ...start, event_id: 'q', correlation_id: 'b' }, end,
    { ...end, event_id: 'e', correlation_id: 'b', proposal_event_id: 'q' }]);
  const result = review(ctx as any, input);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.issue_count, 0);
  assert.equal(dispatch(input).structuredResult.source_verified, false);
});
test('reject cross-stream linkage and refer duplicate or unfinished streams', () => {
  const input = sample([start, start, { ...end, correlation_id: 'b' }]);
  const data = dispatch(input).structuredResult;
  assert.equal(data.unlinked_decisions, 1);
  assert.deepEqual(data.referrals, review(ctx as any, input).structured_data.referrals);
  assert.deepEqual((data.referrals as any[]).map(r => r.code),
    ['DUPLICATE_EVENT', 'UNLINKED_DECISION', 'UNEXPECTED_SEQUENCE', 'INCOMPLETE_SEQUENCE', 'INCOMPLETE_SEQUENCE']);
});
test('counts alone cannot establish continuity', () => {
  assert.equal(dispatch({ audit_event_count: 0 }).riskLevel, 'HIGH');
  assert.throws(() => dispatch({ audit_event_count: 1, correlation_gaps: 2 }));
  assert.throws(() => dispatch({}));
});
test('foreign events and unauthorized actors are denied', () => {
  assert.throws(() => dispatch(sample([{ ...start, tenant_id: 'foreign' }])));
  assert.throws(() => dispatch(sample([start]), 'client'));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, sample([start])));
});
test('bound referrals and detect conflicting counts', () => {
  const data = dispatch({ ...sample([start, end]), audit_event_count: 3 }).structuredResult;
  assert.equal(data.issue_count, 1);
  const many = dispatch(sample(Array(150).fill(start))).structuredResult;
  assert.equal(many.truncated, true);
  assert.equal((many.referrals as any[]).length, 100);
});

test('duplicate proposal IDs invalidate links regardless of append order', () => {
  for (const rows of [[start, start, end], [start, end, start]]) {
    const input = sample(rows);
    for (const data of [dispatch(input).structuredResult, review(ctx as any, input).structured_data]) {
      assert.equal(data.unlinked_decisions, 1);
      assert.deepEqual((data.referrals as any[]).find(r => r.code === 'UNLINKED_DECISION'),
        { code: 'UNLINKED_DECISION', event_id: 'd' });
    }
  }
});

test('audit inspection requires an identified staff member with a live session', () => {
  for (const patch of [{ uid: '' }, { session_revoked: true }])
    assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } } as any, sample([start, end])),
      /AUDIT_SCOPE_DENIED/);
});
