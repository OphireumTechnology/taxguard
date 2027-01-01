import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { runA12Bookkeeping } from '../server/ai/workforce/batches/batch2Accounting';

const run = (transactions: unknown) =>
  runA12Bookkeeping({ evidence: [] } as unknown as Parameters<typeof runA12Bookkeeping>[0], { transactions });
const row = { transaction_id: 't1', description: 'Software', amount_cents: -125 };

test('A12 rejects malformed batches and never silently drops or zeroes a line', () => {
  assert.throws(() => run({}), /BOOKKEEPING_INVALID_BATCH/);
  for (const bad of [null, [], { ...row, transaction_id: ' ' }, { ...row, description: ' ' },
    ...[undefined, '125', 1.5, Infinity, Number.MAX_SAFE_INTEGER + 1].map(amount_cents => ({ ...row, amount_cents }))]) {
    assert.throws(() => run([row, bad]), /BOOKKEEPING_INVALID_ROW/);
  }
});

test('A12 rejects conflicting amounts for the same trimmed ID', () => {
  assert.throws(() => run([row, { ...row, transaction_id: ' t1 ', amount_cents: 50 }]), /BOOKKEEPING_DUPLICATE_TRANSACTION/);
});

test('A12 preserves evidence requests and explains non-posting classifications', () => {
  assert.equal(run([]).status, 'EVIDENCE_REQUIRED');
  const result = run([row, { ...row, transaction_id: 't2', description: 'Unknown' }]);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.equal(data.suspense_count, 1);
  assert.equal(data.proposals[0].account_code, '6300');
  assert.equal(data.proposals[0].amount_cents, -125);
  assert.match(data.proposals[0].rationale, /Software/);
  assert.match(data.proposals[1].rationale, /Accountant/);
  assert.equal(data.ledger_posted, false);
});

test('A12 ignores embedded words and escalates competing account matches', () => {
  const result = run(['CURRENT BALANCE', 'RELEASE FEE', 'ADP / Software', 'Cloud-SaaS', 'Client meals']
    .map((description, i) => ({ ...row, description, transaction_id: String(i) })));
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.deepEqual(data.proposals.map((p: { account_code: string }) => p.account_code),
    ['6999', '6999', '6999', '6300', '6410']);
  assert.equal(data.suspense_count, 3);
  assert.match(data.proposals[2].rationale, /Multiple accounts/);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(data.ledger_posted, false);
});

test('A12 preserves assigned accounts and keeps suspense eligible for review', () => {
  const assigned = { ...row, account_code: ' 6200 ' };
  assert.equal(run([assigned]).findings[0]?.code, 'BOOKKEEPING_ALREADY_ASSIGNED');
  const data = JSON.parse(JSON.stringify(run([assigned, { ...row, transaction_id: 't2', account_code: '6999' },
    { ...row, transaction_id: 't3', account_code: null }]).structured_data));
  assert.equal(data.already_assigned_count, 1);
  assert.deepEqual(data.proposals.map((p: { transaction_id: string }) => p.transaction_id), ['t2', 't3']);
  assert.equal(data.ledger_posted, false);
  assert.throws(() => run([assigned, row]), /BOOKKEEPING_DUPLICATE_TRANSACTION/);
  assert.throws(() => run([{ ...row, account_code: {} }]), /BOOKKEEPING_INVALID_ROW/);
});


test('A12 does not misclassify credit-side expenses, deposits, financing, transfers, reversals or zero rows', () => {
  const cases = [
    ['Software', 125, '6999', 'DIRECTION_CONFLICT'],
    ['Client deposit', 125, '6999', 'MOVEMENT_REQUIRES_REVIEW'],
    ['Invoice transfer', 125, '6999', 'MOVEMENT_REQUIRES_REVIEW'],
    ['Payroll refund', 125, '6999', 'MOVEMENT_REQUIRES_REVIEW'],
    ['Loan revenue', 125, '6999', 'MOVEMENT_REQUIRES_REVIEW'],
    ['Rent reversal', -125, '6999', 'MOVEMENT_REQUIRES_REVIEW'],
    ['Software', 0, '6999', 'ZERO_AMOUNT'],
    ['Invoice', -125, '6999', 'DIRECTION_CONFLICT'],
    ['Client meeting', 125, '6999', 'UNSUPPORTED_DESCRIPTOR'],
    ['Client payment', 125, '4000', 'INFLOW_REVENUE_DESCRIPTOR'],
    ['Invoice software', -125, '6300', 'OUTFLOW_EXPENSE_DESCRIPTOR'],
  ] as const;
  const result = run(cases.map(([description, amount_cents], index) => ({
    transaction_id: String(index), description, amount_cents,
  })));
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.deepEqual(data.proposals.map((p: { account_code: string; classification_reason: string; amount_cents: number }) =>
    [p.account_code, p.classification_reason, p.amount_cents]), cases.map(([, cents, code, reason]) => [code, reason, cents]));
  assert.equal(data.suspense_count, 9);
  assert.equal(data.ledger_posted, false);
  assert.equal(result.status, 'REVIEW_REQUIRED');
});

test('A12 binds line references only to selected authorized evidence and never leaks descriptions', () => {
  const authorized = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
  const ctx = { evidence: [{ source_id: authorized }] } as unknown as Parameters<typeof runA12Bookkeeping>[0];
  const result = runA12Bookkeeping(ctx, { transactions: [{ ...row, description: 'Private software vendor',
    evidence_source_ids: [authorized, authorized] }, { ...row, transaction_id: 't2' }] });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.deepEqual(data.proposals.map((p: { evidence_source_ids: string[] }) => p.evidence_source_ids), [[authorized], []]);
  assert.equal(JSON.stringify(result).includes('Private software vendor'), false);
  for (const refs of [null, {}, [authorized, 'foreign'], [undefined], [42]]) {
    assert.throws(() => runA12Bookkeeping(ctx, { transactions: [{ ...row, evidence_source_ids: refs }] }),
      /BOOKKEEPING_INVALID_EVIDENCE/);
    assert.throws(() => runA12Bookkeeping(ctx, { transactions: [{ ...row, account_code: '6200', evidence_source_ids: refs }] }),
      /BOOKKEEPING_INVALID_EVIDENCE/);
  }
});


test('A12 dispatcher persists only scoped row references with review and no posting', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A12'));
  const makeInput = (refs: string[]) => h.input({
    evidence_source_ids: [DOC_1],
    payload: { transactions: [{ ...row, evidence_source_ids: refs }] },
  });

  await assert.rejects(h.dispatcher.executeAgent('other_tenant', makeInput([DOC_1])), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', makeInput([DOC_1])), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', makeInput([DOC_2])), /BOOKKEEPING_INVALID_EVIDENCE/);
  assert.equal(h.store.advisories.size, 0);

  const advisory = await h.dispatcher.executeAgent('executor', makeInput([DOC_1]));
  const data = JSON.parse(JSON.stringify(advisory.structured_data));
  assert.deepEqual(data.proposals[0].evidence_source_ids, [DOC_1]);
  assert.deepEqual(advisory.evidence_pins.map(pin => pin.source_id), [DOC_1]);
  assert.equal(advisory.human_review_required, true);
  assert.equal(advisory.authoritative_mutation, false);
  assert.equal(advisory.external_submission_allowed, false);
  assert.equal(data.ledger_posted, false);
  assert.equal(h.store.advisories.size, 1);
  assert.deepEqual(await h.store.getAdvisory(advisory.scope.tenant_id, advisory.advisory_id), advisory);

  const decision = {
    request_id: 'a12-review-test',
    advisory_id: advisory.advisory_id, scope: advisory.scope,
    decision: 'APPROVE_PROPOSAL' as const,
    expected_evidence_fingerprint: advisory.evidence_fingerprint,
    rationale: 'Accountant reviewed the referenced synthetic receipt.',
  };
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decision), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);

  // A new verified snapshot, rather than the obsolete receipt, can be reviewed.
  const refreshed = await h.dispatcher.executeAgent('executor', makeInput([DOC_1]));
  const reviewed = await h.dispatcher.recordHumanDecision('reviewer', {
    ...decision, advisory_id: refreshed.advisory_id,
    expected_evidence_fingerprint: refreshed.evidence_fingerprint,
  });
  assert.equal(reviewed.authoritative_mutation, false);
  assert.equal(reviewed.bound_evidence_fingerprint, refreshed.evidence_fingerprint);
  assert.deepEqual(reviewed.bound_evidence_versions, refreshed.evidence_pins);
  assert.equal(h.store.decisions.size, 1);
});
