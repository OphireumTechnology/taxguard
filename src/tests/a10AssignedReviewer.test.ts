import { expect, it } from 'vitest';
import { assertDecisionAuthority } from '../server/ai/workforce/authority';

const reviewer = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function decide(assigned = reviewer, requestedBy = 'maker', preparer = 'preparer', enabled = true) {
  return assertDecisionAuthority({
    agentId: 'A10', actor: { uid: reviewer, role: 'reviewer', tenant_id: 'firm', status: 'active' }, requestedBy,
    caseRecord: { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025, status: 'ACTIVE', active_stage: 3,
      client_uid: 'client', reviewer_uid: assigned, preparer_uid: preparer },
    requiredReviewerRole: 'PENDING_OWNER_APPROVAL',
    syntheticStaging: { allow_a10_synthetic_staging_decisions: enabled },
  } as Parameters<typeof assertDecisionAuthority>[0]);
}

it('accepts the assigned independent synthetic reviewer', () => {
  expect(decide()).toEqual({ syntheticUsed: true });
});
it('denies a role-qualified but unassigned reviewer', () => {
  expect(() => decide('another')).toThrow('WORKFORCE_REVIEWER_ROLE_DENIED');
});
it('denies requester UUID aliases', () => {
  expect(() => decide(reviewer, reviewer.toUpperCase())).toThrow('WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED');
});
it('denies preparer UUID aliases', () => {
  expect(() => decide(reviewer, 'maker', reviewer.toUpperCase())).toThrow('WORKFORCE_MAKER_CHECKER_PREPARER_REVIEW_DENIED');
});
it('retains the live decision gate', () => {
  expect(() => decide(reviewer, 'maker', 'preparer', false)).toThrow('A10_LIVE_DECISION_PENDING_OWNER_APPROVAL');
});
