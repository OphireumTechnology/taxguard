import { it } from 'vitest';
import { strictEqual, throws } from 'node:assert';
import { assertDecisionAuthority, permitsSyntheticReviewer } from '../server/ai/workforce/authority';

function permits(roles: unknown) {
  return permitsSyntheticReviewer('reviewer', {
    allow_a10_synthetic_staging_decisions: true,
    synthetic_reviewer_roles: roles,
  } as Parameters<typeof permitsSyntheticReviewer>[1]);
}

it('rejects incomplete reviewer policies even after a role match', () => {
  const roles = ['reviewer', 'ea'];
  Reflect.deleteProperty(roles, 1);
  strictEqual(permits(roles), false);
});

it('ignores inherited reviewer grants', () => {
  const roles = new Array(1);
  Object.setPrototypeOf(roles, ['reviewer']);
  strictEqual(permits(roles), false);
});

it('requires a complete valid list containing the reviewer', () => {
  strictEqual(permits(['ea', 'reviewer']), true);
  strictEqual(permits(['reviewer', 'invalid']), false);
  strictEqual(permits(['ea']), false);
  strictEqual(permits([]), false);
  strictEqual(permits(undefined), true);
});

const decision = {
  agentId: 'A10',
  actor: { uid: 'reviewer', tenant_id: 'firm', role: 'reviewer', status: 'active' },
  requestedBy: 'maker',
  requiredReviewerRole: 'PENDING_OWNER_APPROVAL',
  syntheticStaging: { allow_a10_synthetic_staging_decisions: true },
  caseRecord: {
    tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2026,
    case_record_id: 'record', engagement_id: 'engagement', active_stage: 3,
    status: 'IN_REVIEW', preparer_uid: 'maker', reviewer_uid: 'reviewer', client_uid: 'customer',
  },
} as const;

it('permits the assigned independent reviewer only in synthetic mode', () => {
  strictEqual(assertDecisionAuthority(decision).syntheticUsed, true);
  throws(() => assertDecisionAuthority({ ...decision, syntheticStaging: {
    allow_a10_synthetic_staging_decisions: false,
  } }), { code: 'A10_LIVE_DECISION_PENDING_OWNER_APPROVAL' });
  throws(() => assertDecisionAuthority({ ...decision, requestedBy: 'reviewer' }),
    { code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED' });
});

for (const field of ['client_id', 'tax_case_id', 'tax_year'] as const) {
  it(`denies a synthetic A10 decision without ${field}`, () => {
    const caseRecord = { ...decision.caseRecord };
    Reflect.deleteProperty(caseRecord, field);
    throws(() => assertDecisionAuthority({ ...decision, caseRecord }),
      { code: 'WORKFORCE_INVALID_SCOPE' });
  });
}

it('never extends the A10 override to another agent with a pending role', () => {
  throws(() => assertDecisionAuthority({ ...decision, agentId: 'A11' }),
    { code: 'AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION' });
});

it('keeps A39 reserved even with staging permission', () => {
  throws(() => assertDecisionAuthority({ ...decision, agentId: 'A39' }),
    { code: 'AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION' });
});

it('requires explicit A10 staging permission on the policy itself', () => {
  for (const syntheticStaging of [Object.create(decision.syntheticStaging), null, undefined]) {
    throws(() => assertDecisionAuthority({ ...decision, syntheticStaging }),
      { code: 'A10_LIVE_DECISION_PENDING_OWNER_APPROVAL' });
  }
});

const evidenceDecision = {
  ...decision, agentId: 'A11', requiredReviewerRole: 'PREPARER',
  actor: { ...decision.actor, uid: 'maker', role: 'accountant' },
  requestedBy: 'originator',
} as const;

it('allows the assigned A11 preparer without synthetic authority', () => {
  strictEqual(assertDecisionAuthority(evidenceDecision).syntheticUsed, false);
});

it('requires the designated preparer and a case for A11', () => {
  for (const caseRecord of [null, { ...decision.caseRecord, preparer_uid: 'other' }]) {
    throws(() => assertDecisionAuthority({ ...evidenceDecision, caseRecord }),
      { code: 'WORKFORCE_REVIEWER_ROLE_DENIED' });
  }
});

it('rejects revoked A11 sessions', () => {
  throws(() => assertDecisionAuthority({ ...evidenceDecision,
    actor: { ...evidenceDecision.actor, session_revoked: true } }),
    { code: 'WORKFORCE_SESSION_REVOKED' });
});

it('rejects cross-tenant and closed A11 cases', () => {
  for (const [patch, code] of [
    [{ tenant_id: 'other' }, 'WORKFORCE_CROSS_TENANT_DENIED'],
    [{ status: 'CLOSED' }, 'WORKFORCE_CASE_NOT_OPEN'],
  ] as const) {
    throws(() => assertDecisionAuthority({ ...evidenceDecision,
      caseRecord: { ...decision.caseRecord, ...patch } }), { code });
  }
});
