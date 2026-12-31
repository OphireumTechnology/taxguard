import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA15FinancialStatement } from '../server/ai/workforce/batches/batch2Accounting';

const run = (fields: Record<string, unknown>) => runA15FinancialStatement(
  { evidence: [{ source_id: 'statement' }] } as unknown as Parameters<typeof runA15FinancialStatement>[0],
  { total_assets_cents: 100, total_liabilities_cents: 75, total_equity_cents: 25,
    total_revenue_cents: 80, total_expenses_cents: 90, ...fields },
);

test('A15 preserves totals-only calls and compares losses without dropping zero', () => {
  assert.deepEqual(run({}).structured_data.income_comparisons, []);
  assert.equal(run({ reported_net_income_cents: -10 }).status, 'ADVISORY');
  const result = run({ reported_net_income_cents: 0 });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.income_comparisons, [
    { field: 'reported_net_income_cents', reported_cents: 0, expected_cents: -10, difference_cents: 10 },
  ]);
});
test('A15 preserves concurrent exceptions and references', () => {
  const result = run({ total_assets_cents: 99, reported_net_income_cents: -11,
    indirect_cash_flow_starting_net_income_cents: -9 });
  assert.deepEqual(result.findings.map(f => f.code), ['BALANCE_SHEET_OUT_OF_BALANCE',
    'REPORTED_NET_INCOME_MISMATCH', 'INDIRECT_CASH_FLOW_INCOME_MISMATCH']);
  for (const finding of result.findings) assert.deepEqual(finding.evidence_source_ids, ['statement']);
});
test('A15 rejects invalid or unsafe comparisons', () => {
  for (const value of [null, '0', 0.1]) assert.throws(() => run({ reported_net_income_cents: value }), /INVALID_TOTALS/);
  assert.throws(() => run({ reported_net_income_cents: Number.MAX_SAFE_INTEGER }), /UNSAFE_ARITHMETIC/);
  assert.throws(() => run({ total_equity_cents: Number.MAX_SAFE_INTEGER }), /UNSAFE_ARITHMETIC/);
});

test('A15 checks closing cash independently of income and balance sheet totals', () => {
  const cash = { beginning_cash_cents: 25, net_change_in_cash_cents: -25, ending_cash_cents: 0 };
  assert.equal(run({}).structured_data.cash_comparison, null);
  assert.equal(run(cash).status, 'ADVISORY');
  const result = run({ ...cash, ending_cash_cents: -2 });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.cash_comparison,
    { ...cash, ending_cash_cents: -2, expected_ending_cash_cents: 0, difference_cents: -2 });
  assert.deepEqual(result.findings.find(f => f.code === 'ENDING_CASH_MISMATCH')?.evidence_source_ids, ['statement']);
});

test('A15 rejects incomplete cash comparisons and unsafe signed variances', () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.throws(() => run({ ending_cash_cents: 0 }), /INVALID_TOTALS/);
  for (const [change, closing] of [[1, 0], [0, -1]]) {
    assert.throws(() => run({ beginning_cash_cents: max, net_change_in_cash_cents: change,
      ending_cash_cents: closing }), /UNSAFE_ARITHMETIC/);
  }
});

const equity = { beginning_equity_cents: 20, owner_contributions_cents: 20,
  owner_distributions_cents: 3, other_equity_adjustments_cents: -2 };

test('A15 reconciles equity including losses, distributions and signed adjustments independently', () => {
  assert.equal(run({}).structured_data.equity_rollforward, null);
  const result = run(equity);
  assert.equal(result.status, 'ADVISORY');
  assert.deepEqual(result.structured_data.equity_rollforward, {
    ...equity, net_income_cents: -10, reported_ending_equity_cents: 25,
    expected_ending_equity_cents: 25, difference_cents: 0,
  });
  const zero = run({ total_assets_cents: 75, total_equity_cents: 0,
    beginning_equity_cents: 10, owner_contributions_cents: 0,
    owner_distributions_cents: 0, other_equity_adjustments_cents: 0 });
  assert.equal(zero.status, 'ADVISORY');
  assert.equal((zero.structured_data.equity_rollforward as Record<string, unknown>).difference_cents, 0);
});

test('A15 detects equity discrepancy even when balance sheet ties and preserves other exceptions', () => {
  const result = run({ ...equity, owner_contributions_cents: 21, reported_net_income_cents: 0,
    beginning_cash_cents: 25, net_change_in_cash_cents: -25, ending_cash_cents: 2 });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.balance_sheet_diff_cents, 0);
  assert.deepEqual(result.findings.map(f => f.code), ['BALANCE_SHEET_TIED',
    'REPORTED_NET_INCOME_MISMATCH', 'ENDING_CASH_MISMATCH', 'ENDING_EQUITY_MISMATCH']);
  assert.deepEqual(result.structured_data.equity_rollforward, {
    ...equity, owner_contributions_cents: 21, net_income_cents: -10,
    reported_ending_equity_cents: 25, expected_ending_equity_cents: 26, difference_cents: -1,
  });
  assert.deepEqual(result.findings.at(-1)?.evidence_source_ids, ['statement']);
});

test('A15 rejects partial, malformed, unsafe and wrongly signed equity fields', () => {
  for (const key of Object.keys(equity)) {
    const partial: Record<string, unknown> = { ...equity };
    delete partial[key];
    assert.throws(() => run(partial), /FINANCIAL_STATEMENT_INVALID_EQUITY_ROLLFORWARD/);
    for (const value of [null, '0', 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1])
      assert.throws(() => run({ ...equity, [key]: value }), /FINANCIAL_STATEMENT_INVALID_EQUITY_ROLLFORWARD/);
  }
  for (const key of ['owner_contributions_cents', 'owner_distributions_cents'])
    assert.throws(() => run({ ...equity, [key]: -1 }), /FINANCIAL_STATEMENT_INVALID_EQUITY_ROLLFORWARD/);
  const max = Number.MAX_SAFE_INTEGER;
  assert.throws(() => run({ ...equity, beginning_equity_cents: max, owner_contributions_cents: 20 }),
    /FINANCIAL_STATEMENT_UNSAFE_ARITHMETIC/);
  assert.throws(() => run({ ...equity, beginning_equity_cents: -max + 10,
    owner_contributions_cents: 0, owner_distributions_cents: 0, other_equity_adjustments_cents: 0 }),
    /FINANCIAL_STATEMENT_UNSAFE_ARITHMETIC/);
  const exact = run({ ...equity, beginning_equity_cents: max, owner_contributions_cents: max,
    owner_distributions_cents: max, other_equity_adjustments_cents: -max + 35 });
  assert.equal(exact.status, 'ADVISORY');
  assert.equal((exact.structured_data.equity_rollforward as Record<string, unknown>).expected_ending_equity_cents, 25);
});

test('A15 canonical dispatch persists discrepancies and requires separately scoped current evidence review', async () => {
  const spec = getWorkforceAgentSpec('A15');
  for (const field of [...Object.keys(equity), 'beginning_cash_cents', 'net_change_in_cash_cents', 'ending_cash_cents'])
    assert.ok(spec.authorized_inputs.includes(field));
  const h = createPerAgentHarness(spec);
  const input = h.input({ payload: { total_assets_cents: 100, total_liabilities_cents: 75,
    total_equity_cents: 25, total_revenue_cents: 80, total_expenses_cents: 90,
    ...equity, owner_contributions_cents: 21 }, evidence_source_ids: [DOC_1],
    idempotency_key: 'a15-equity-period' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  const adv = await h.dispatcher.executeAgent('executor', input);
  assert.equal(adv.human_review_required, true);
  assert.deepEqual(adv.permitted_decisions, ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE']);
  assert.equal((adv.structured_data.equity_rollforward as Record<string, unknown>).difference_cents, -1);
  assert.deepEqual(adv.findings.at(-1)?.evidence_source_ids, [DOC_1]);
  assert.deepEqual(await h.store.getAdvisory(adv.scope.tenant_id, adv.advisory_id), adv);
  assert.equal(await h.store.getAdvisory('foreign', adv.advisory_id), null);
  assert.equal((await h.dispatcher.executeAgent('executor', input)).advisory_id, adv.advisory_id);
  await assert.rejects(h.dispatcher.executeAgent('executor', { ...input, payload: { ...input.payload,
    owner_contributions_cents: 20 } }), /IDEMPOTENCY_KEY_REUSED/);
  const decisionFor = (a: WorkforceAdvisoryOutput) => ({ request_id: 'a15-equity-review',
    advisory_id: a.advisory_id, scope: a.scope, expected_evidence_fingerprint: a.evidence_fingerprint,
    decision: 'RETURN_FOR_CORRECTION' as const, rationale: 'Independent synthetic accountant review of equity variance.' });
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decisionFor(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decisionFor(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const fresh = await h.dispatcher.executeAgent('executor', { ...input, idempotency_key: 'a15-equity-refreshed' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', decisionFor(fresh));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, fresh.evidence_pins);
  assert.equal(h.store.decisions.size, 1);
});
