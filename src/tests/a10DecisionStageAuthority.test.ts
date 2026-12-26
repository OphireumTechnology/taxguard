import { test } from 'vitest';
import assert from 'node:assert/strict';
import { assertDecisionAuthority } from '../server/ai/workforce/authority';

function authorize(stage: unknown = 3, changes: Record<string, unknown> = {}) {
  return assertDecisionAuthority({
    agentId: 'A10', requestedBy: 'requester', requiredReviewerRole: 'PENDING_OWNER_APPROVAL',
    actor: { uid: 'reviewer', tenant_id: 'tenant', role: 'reviewer', status: 'active' },
    caseRecord: { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026,
      status: 'IN_REVIEW', active_stage: stage, reviewer_uid: 'reviewer', client_uid: 'client', preparer_uid: 'maker' },
    syntheticStaging: { allow_a10_synthetic_staging_decisions: true }, ...changes,
  } as any);
}

test('assigned independent Stage 3 reviewer can use synthetic approval', () => {
  assert.deepEqual(authorize(), { syntheticUsed: true });
});
test('reject stale or invalid A10 case stages', () => {
  for (const stage of [2, 4, '3', null]) assert.throws(() => authorize(stage), { code: 'WORKFORCE_REVIEWER_ROLE_DENIED' });
});
test('reject a substituted A10 reviewer policy', () => {
  for (const requiredReviewerRole of ['REVIEWER', 'PREPARER', 'CPA_EA', null])
    assert.throws(() => authorize(3, { requiredReviewerRole }), { code: 'WORKFORCE_REVIEWER_ROLE_DENIED' });
});
test('keep self-review, live approval and A39 blocked', () => {
  assert.throws(() => authorize(3, { requestedBy: 'reviewer' }), { code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED' });
  assert.throws(() => authorize(3, { syntheticStaging: {} }), { code: 'A10_LIVE_DECISION_PENDING_OWNER_APPROVAL' });
  assert.throws(() => authorize(3, { agentId: 'A39' }), { code: 'AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION' });
});

test('A10 denies case-only requester aliases before recording a review', () => {
  assert.throws(() => authorize(3, { requestedBy: 'REVIEWER' }),
    { code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED' });
});

test('A10 denies preparer and client aliases and requires exact reviewer assignment', () => {
  const record = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026,
    status: 'IN_REVIEW', active_stage: 3, reviewer_uid: 'reviewer', client_uid: 'client', preparer_uid: 'maker' };
  for (const key of ['preparer_uid', 'client_uid', 'reviewer_uid']) {
    assert.throws(() => authorize(3, { caseRecord: { ...record, [key]: 'Reviewer' } }),
      { code: key === 'preparer_uid' ? 'WORKFORCE_MAKER_CHECKER_PREPARER_REVIEW_DENIED' : 'WORKFORCE_REVIEWER_ROLE_DENIED' });
  }
});
