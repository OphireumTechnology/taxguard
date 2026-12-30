import { assertDecisionAuthority } from '../server/ai/workforce/authority';
import { it } from 'vitest';
import { strictEqual, throws } from 'node:assert';
import { validA10Principal, uniqueA10ReviewHistory } from '../shared/a10ReviewHistory';

function history(id: string) {
  return [{ advisory: { advisory_id: id, job_id: null }, decisions: [] }];
}

for (const separator of ['\u2028', '\u2029', '\ud800', '\udfff', '\u200b', '\0']) {
  it('rejects ambiguous review identifiers U+' + separator.charCodeAt(0).toString(16), () => {
    const id = 'review' + separator + 'er';
    strictEqual(validA10Principal(id), false);
    strictEqual(uniqueA10ReviewHistory(history(id)), false);
    strictEqual(uniqueA10ReviewHistory([{
      advisory: { advisory_id: 'a', job_id: id }, decisions: [],
    }]), false);
    strictEqual(uniqueA10ReviewHistory([{
      advisory: { advisory_id: 'a', job_id: null }, decisions: [{ decision_id: id }],
    }]), false);
  });
}

it('preserves well-formed Unicode including supplementary characters', () => {
  strictEqual(validA10Principal('José-𐐀'), true);
  strictEqual(uniqueA10ReviewHistory(history('a-𐐀')), true);
});

function authorize(reviewer: string, maker: string, preparer: string, overrides: Partial<Parameters<typeof assertDecisionAuthority>[0]['actor']> = {}, clientUid = 'client',
  requiredReviewerRole: Parameters<typeof assertDecisionAuthority>[0]['requiredReviewerRole'] = 'PENDING_OWNER_APPROVAL',
  status: NonNullable<Parameters<typeof assertDecisionAuthority>[0]['caseRecord']>['status'] = 'ACTIVE') {
  return assertDecisionAuthority({
    agentId: 'A10', actor: { uid: reviewer, role: 'reviewer', tenant_id: 'firm', status: 'active', ...overrides }, requestedBy: maker,
    caseRecord: { status, tenant_id: 'firm', client_id: 'client1', tax_case_id: 'case1', tax_year: 2025, active_stage: 3, client_uid: clientUid, reviewer_uid: reviewer, preparer_uid: preparer },
    requiredReviewerRole,
    syntheticStaging: { allow_a10_synthetic_staging_decisions: true },
  } as Parameters<typeof assertDecisionAuthority>[0]);
}

it('permits a distinct assigned synthetic reviewer', () => {
  strictEqual(authorize('reviewer', 'maker', 'preparer').syntheticUsed, true);
});

for (const index of [0, 1, 2]) {
  it(`denies ambiguous A10 approval identity at position ${index}`, () => {
    const ids: [string, string, string] = ['reviewer', 'maker', 'preparer'];
    ids[index] = 'reviewer\u200b';
    throws(() => authorize(...ids), { code: 'WORKFORCE_REVIEWER_ROLE_DENIED', status: 403 });
  });
}

for (const [actor, code, status] of [
  [{ tenant_id: 'other' }, 'WORKFORCE_CROSS_TENANT_DENIED', 403],
  [{ tenant_id: '' }, 'WORKFORCE_CROSS_TENANT_DENIED', 403],
  [{ session_revoked: true }, 'WORKFORCE_SESSION_REVOKED', 401],
  [{ status: 'suspended' }, 'WORKFORCE_ACTOR_INACTIVE', 403],
  [{ status: 'inactive' }, 'WORKFORCE_ACTOR_INACTIVE', 403],
] as const) {
  it(`blocks A10 approval for ${JSON.stringify(actor)} despite matching reviewer ID`, () => {
    throws(() => authorize('reviewer', 'maker', 'preparer', actor), { code, status });
  });
}

const assignedReviewer = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
for (const client of [assignedReviewer, assignedReviewer.toUpperCase(), '', 'client\u200b']) {
  it(`denies A10 approval when client independence cannot be verified for ${JSON.stringify(client)}`, () => {
    throws(() => authorize(assignedReviewer, 'maker', 'preparer', {}, client),
      { code: 'WORKFORCE_REVIEWER_ROLE_DENIED', status: 403 });
  });
}

for (const role of ['PREPARER', 'REVIEWER', 'CPA_EA', 'PENDING_OWNER_APPROVAL'] as const) {
  for (const preparer of [assignedReviewer, assignedReviewer.toUpperCase()]) {
    it(`keeps the A10 preparer independent under ${role} with preparer ${preparer}`, () => {
      throws(() => authorize(assignedReviewer, 'maker', preparer, {}, 'client', role),
        { code: 'WORKFORCE_MAKER_CHECKER_PREPARER_REVIEW_DENIED', status: 403 });
    });
  }
}

for (const missing of [null, undefined]) {
  it(`denies A10 review when the case adapter returns ${missing} for the preparer`, () => {
    // Simulate a runtime violation of WorkforceCaseRecord by the persistence adapter.
    throws(() => authorize('reviewer', 'maker', missing as unknown as string),
      { code: 'WORKFORCE_REVIEWER_ROLE_DENIED', status: 403 });
  });
}

for (const status of ['ON_HOLD', 'CLOSED', 'FILED'] as const) {
  it(`denies an assigned A10 reviewer when the case is ${status}`, () => {
    throws(() => authorize('reviewer', 'maker', 'preparer', {}, 'client', 'PENDING_OWNER_APPROVAL', status),
      { code: 'WORKFORCE_CASE_NOT_OPEN', status: 403 });
  });
}

for (const status of ['IN_REVIEW', 'READY'] as const) {
  it(`permits independent synthetic A10 review when the case is ${status}`, () => {
    strictEqual(authorize('reviewer', 'maker', 'preparer', {}, 'client', 'PENDING_OWNER_APPROVAL', status).syntheticUsed, true);
  });
}

it('rejects iterators that hide duplicate advisories or decisions', () => {
  const hide = { value: function* () {} };
  const rows = [...history('a'), ...history('a')];
  strictEqual(uniqueA10ReviewHistory(Object.defineProperty(rows, Symbol.iterator, hide)), false);
  const decisions = [{ decision_id: 'same' }];
  const records = ['a', 'b'].map(advisory_id => ({ advisory: { advisory_id, job_id: null }, decisions }));
  strictEqual(uniqueA10ReviewHistory(records), false);
  Object.defineProperty(decisions, Symbol.iterator, hide);
  strictEqual(uniqueA10ReviewHistory(records), false);
});

it('rejects computed or inherited review identifiers without reading them', () => {
  const row = history('a')[0]!;
  const getter = { get() { throw new Error('unexpected history read'); } };
  strictEqual(uniqueA10ReviewHistory(Object.defineProperty([row], 0, getter)), false);
  strictEqual(uniqueA10ReviewHistory([{ ...row, advisory: Object.create(row.advisory) }]), false);
  const decision = Object.defineProperty({ decision_id: 'd' }, 'decision_id', getter);
  strictEqual(uniqueA10ReviewHistory([{ ...row, decisions: [decision] }]), false);
});

it('accepts frozen indexed receipts with distinct identities', () => {
  const decisions = Object.freeze([{ decision_id: 'receipt' }]);
  strictEqual(uniqueA10ReviewHistory(Object.freeze([{ ...history('a')[0]!, decisions }])), true);
});
