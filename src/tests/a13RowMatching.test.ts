import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { runA13Reconciliation } from '../server/ai/workforce/batches/batch2Accounting';

const run = (input: Record<string, unknown>) => runA13Reconciliation(
  { evidence: [] } as unknown as Parameters<typeof runA13Reconciliation>[0],
  { bank_ending_balance_cents: 0, ledger_ending_balance_cents: 0, ...input },
);
const line = (transaction_id: string, match_key: string, amount_cents = 1) =>
  ({ transaction_id, match_key, amount_cents });

test('equal balances cannot hide unresolved rows or ambiguous keys', () => {
  const result = run({
    bank_rows: [line('a','1'), line('b','2'), line('c','3'), line('d','3')],
    ledger_rows: [line('e','1'), line('f','2',2), line('g','3'), line('h','4')],
  });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.deepEqual(data.candidate_matches, [{ bank_id: 'a', ledger_id: 'e', amount_cents: 1 }]);
  assert.deepEqual(data.row_exceptions.map((x: { reason: string }) => x.reason),
    ['AMOUNT_MISMATCH', 'AMBIGUOUS', 'UNMATCHED']);
  assert.equal(data.period_closed, false);
});
test('reject incomplete inputs and duplicate IDs', () => {
  assert.throws(() => run({ bank_rows: [] }), /INVALID_ROWS/);
  assert.throws(() => run({ bank_rows: [line('a','x'), line(' a','y')], ledger_rows: [] }), /INVALID_ROW/);
});
test('protect exact cents and preserve balance-only calls', () => {
  assert.equal(run({}).status, 'ADVISORY');
  assert.equal(run({ outstanding_checks_cents: 1 }).status, 'REVIEW_REQUIRED');
  assert.throws(() => run({ outstanding_checks_cents: 0.5 }), /INVALID_CENT/);
  assert.throws(() => run({ bank_ending_balance_cents: Number.MAX_SAFE_INTEGER,
    deposits_in_transit_cents: 1, outstanding_checks_cents: 1 }), /INVALID_CENT/);
});

test('reports signed group differences without netting away exceptions', () => {
  const result = run({
    bank_rows: [line('a','x',-75), line('b','y',25)],
    ledger_rows: [line('c','x',-50)],
  });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.deepEqual(data.row_exceptions.map((e: Record<string, number>) =>
    [e.bank_total_cents, e.ledger_total_cents, e.bank_minus_ledger_cents]),
    [[-75, -50, -25], [25, 0, 25]]);
  assert.equal(result.status, 'REVIEW_REQUIRED');
});

test('keeps equal split totals ambiguous and refuses unsafe output cents', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const bank_rows = [line('a','x',max), line('b','x',2), line('c','x',-max)];
  const result = run({ bank_rows, ledger_rows: [line('d','x',2)] });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.equal(data.row_exceptions[0].bank_minus_ledger_cents, 0);
  assert.equal(data.row_exceptions[0].reason, 'AMBIGUOUS');
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.throws(() => run({ bank_rows: bank_rows.slice(0,2), ledger_rows: [] }), /INVALID_CENT/);
  assert.throws(() => run({ bank_rows: [line('a','x',max)], ledger_rows: [line('b','x',-1)] }), /INVALID_CENT/);
});

test('suggests unique signed pairs within a repeated reference without clearing the group', () => {
  const result = run({
    bank_rows: [line('a','x',10), line('b','x',-10), line('c','x',5), line('d','x',5)],
    ledger_rows: [line('e','x',5), line('f','x',-10), line('g','x',10), line('h','x',10)],
  });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.deepEqual(data.candidate_matches, []);
  assert.deepEqual(data.row_exceptions[0].suggested_pairs,
    [{ bank_id: 'b', ledger_id: 'f', amount_cents: -10 }]);
  assert.equal(data.row_exceptions[0].bank_minus_ledger_cents, -5);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(data.period_closed, false);
});

test('opposite signs and unrelated references cannot produce suggestions', () => {
  const result = run({ bank_rows: [line('a','x',8), line('b','x',2)],
    ledger_rows: [line('c','x',-8), line('d','y',2)] });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  for (const group of data.row_exceptions) assert.deepEqual(group.suggested_pairs, []);
});

const period = {
  bank_opening_balance_cents: -100,
  ledger_opening_balance_cents: -100,
  bank_ending_balance_cents: -75,
  ledger_ending_balance_cents: -75,
  bank_rows: [line('a', 'deposit', 50), line('b', 'payment', -25)],
  ledger_rows: [line('c', 'deposit', 50), line('d', 'payment', -25)],
};

test('A13 independently ties signed bank and ledger rows to the unadjusted ending balances', () => {
  const result = run(period);
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.equal(result.status, 'ADVISORY');
  const expected = { opening_balance_cents: -100, movement_cents: 25,
    expected_ending_balance_cents: -75, reported_ending_balance_cents: -75, difference_cents: 0 };
  assert.deepEqual(data.period_rollforward, { bank: expected, ledger: expected });
  assert.equal(data.period_closed, false);
  assert.equal(data.candidate_matches.length, 2);
  assert.equal(Object.hasOwn(run({}).structured_data!, 'period_rollforward'), false);

  // Outstanding checks reconcile the adjusted bank to ledger; they are not extra statement movements.
  const adjusted = run({ ...period, ledger_opening_balance_cents: -125,
    ledger_ending_balance_cents: -100, outstanding_checks_cents: 25 });
  const adjustedData = JSON.parse(JSON.stringify(adjusted.structured_data));
  assert.equal(adjusted.status, 'ADVISORY');
  assert.equal(adjustedData.variance_cents, 0);
  assert.equal(adjustedData.period_rollforward.bank.difference_cents, 0);
  assert.equal(adjustedData.period_rollforward.ledger.difference_cents, 0);
});

test('A13 equal closing balances and matched rows cannot hide offsetting roll-forward discrepancies', () => {
  const result = run({ ...period, bank_opening_balance_cents: -110, ledger_opening_balance_cents: -90 });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.equal(data.variance_cents, 0);
  assert.equal(data.row_exceptions.length, 0);
  assert.equal(data.period_rollforward.bank.difference_cents, 10);
  assert.equal(data.period_rollforward.ledger.difference_cents, -10);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.match(result.summary, /roll-forward/i);
  assert.ok(result.findings.some(f => f.code === 'RECONCILIATION_BANK_ROLLFORWARD_MISMATCH' && f.severity === 'HIGH'));
  assert.ok(result.findings.some(f => f.code === 'RECONCILIATION_LEDGER_ROLLFORWARD_MISMATCH' && f.severity === 'HIGH'));
  assert.equal(data.period_closed, false);
});

test('A13 requires paired opening balances and both row arrays whenever period roll-forward is requested', () => {
  for (const malformed of [
    { ...period, bank_opening_balance_cents: undefined },
    { ...period, ledger_opening_balance_cents: null },
    { ...period, ledger_opening_balance_cents: '0' },
    { ...period, bank_opening_balance_cents: 0.5 },
    { ...period, bank_rows: undefined, ledger_rows: undefined },
    { ...period, ledger_rows: undefined },
  ]) assert.throws(() => run(malformed), /RECONCILIATION_INVALID_(OPENING_BALANCES|ROWS)/);
  const empty = run({ bank_opening_balance_cents: 0, ledger_opening_balance_cents: 0,
    bank_rows: [], ledger_rows: [] });
  assert.equal(empty.status, 'ADVISORY');
});

test('A13 computes exact signed movements across keys and refuses unsafe roll-forward outputs', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const rows = [line('a', 'a', max), line('b', 'b', 2), line('c', 'c', -max)];
  const input = { bank_opening_balance_cents: 0, ledger_opening_balance_cents: 0,
    bank_ending_balance_cents: 2, ledger_ending_balance_cents: 2,
    bank_rows: rows, ledger_rows: rows };
  const data = JSON.parse(JSON.stringify(run(input).structured_data));
  assert.equal(data.period_rollforward.bank.movement_cents, 2);
  assert.equal(data.period_rollforward.bank.difference_cents, 0);
  assert.throws(() => run({ ...input, bank_rows: rows.slice(0, 2), ledger_rows: rows.slice(0, 2) }), /INVALID_CENT/);
  assert.throws(() => run({ ...input, bank_opening_balance_cents: max }), /INVALID_CENT/);
  assert.throws(() => run({ ...input, bank_opening_balance_cents: -max, bank_ending_balance_cents: 3,
    ledger_ending_balance_cents: 3 }), /INVALID_CENT/);
});

test('A13 dispatcher persists scoped roll-forward findings and requires independent current-evidence review', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A13'));
  const input = h.input({ evidence_source_ids: [DOC_1],
    payload: { ...period, bank_opening_balance_cents: -110 } });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  assert.equal(h.store.advisories.size, 0);
  const advisory = await h.dispatcher.executeAgent('executor', input);
  const data = JSON.parse(JSON.stringify(advisory.structured_data));
  assert.equal(data.period_rollforward.bank.difference_cents, 10);
  assert.equal(data.period_rollforward.ledger.difference_cents, 0);
  assert.deepEqual(advisory.evidence_pins.map(p => p.source_id), [DOC_1]);
  assert.equal(advisory.human_review_required, true);
  assert.equal(advisory.authoritative_mutation, false);
  assert.equal(data.period_closed, false);
  assert.deepEqual(await h.store.getAdvisory(advisory.scope.tenant_id, advisory.advisory_id), advisory);
  const decision = { request_id: 'a13-period-review', advisory_id: advisory.advisory_id,
    scope: advisory.scope, decision: 'RETURN_FOR_CORRECTION' as const,
    expected_evidence_fingerprint: advisory.evidence_fingerprint,
    rationale: 'Accountant requires correction of the synthetic bank opening balance.' };
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decision), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const refreshed = await h.dispatcher.executeAgent('executor', input);
  const reviewed = await h.dispatcher.recordHumanDecision('reviewer', { ...decision,
    advisory_id: refreshed.advisory_id, expected_evidence_fingerprint: refreshed.evidence_fingerprint });
  assert.equal(reviewed.authoritative_mutation, false);
  assert.deepEqual(reviewed.bound_evidence_versions, refreshed.evidence_pins);
  assert.equal(h.store.decisions.size, 1);
});
