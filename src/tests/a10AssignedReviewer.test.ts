import { expect, it } from 'vitest';
import { assertDecisionAuthority } from '../server/ai/workforce/authority';

const reviewer = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
function decide(assigned = reviewer, requestedBy = 'maker', preparer = 'preparer', enabled = true) {
  return assertDecisionAuthority({
    agentId: 'A10', actor: { uid: reviewer, role: 'reviewer' }, requestedBy,
    caseRecord: { reviewer_uid: assigned, preparer_uid: preparer },
    requiredReviewerRole: 'REVIEWER',
    syntheticStaging: { allow_a10_synthetic_staging_decisions: enabled },
  } as Parameters<typeof assertDecisionAuthority>[0]);
}

it('accepts the assigned independent synthetic reviewer', () => {
  expect(decide()).toEqual({ syntheticUsed: true });
});
it('denies a role-qualified but unassigned reviewer', () => {
  expect(() => decide('another')).toThrow();
});
it('denies requester UUID aliases', () => {
  expect(() => decide(reviewer, reviewer.toUpperCase())).toThrow();
});
it('denies preparer UUID aliases', () => {
  expect(() => decide(reviewer, 'maker', reviewer.toUpperCase())).toThrow();
});
it('retains the live decision gate', () => {
  expect(() => decide(reviewer, 'maker', 'preparer', false)).toThrow();
});
