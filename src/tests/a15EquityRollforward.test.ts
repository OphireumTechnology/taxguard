import { expect, it } from 'vitest';
import { createPerAgentHarness, DOC_1 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { runA15FinancialStatement } from '../server/ai/workforce/batches/batch2Accounting';

// Cases of review/a15-equity-rollforward-20270101 (c1f3b123), with the finding and input names of this branch.
const base = { total_assets_cents: 100, total_liabilities_cents: 75, total_equity_cents: 25, total_revenue_cents: 80, total_expenses_cents: 90 };
const run = (fields: Record<string, unknown>) => runA15FinancialStatement(
  { evidence: [{ source_id: 'statement' }] } as unknown as Parameters<typeof runA15FinancialStatement>[0], { ...base, ...fields });
const equity = { beginning_equity_cents: 20, owner_contributions_cents: 20, owner_distributions_cents: 3, other_equity_adjustments_cents: -2 };

it('compares equity with losses, distributions and signed adjustments', () => {
  expect(run({}).structured_data.equity_rollforward).toBeNull();
  const result = run(equity);
  expect(result.status).toBe('ADVISORY');
  expect(result.structured_data.equity_rollforward).toEqual({ ...equity, net_income_cents: -10, reported_ending_equity_cents: 25, expected_ending_equity_cents: 25, difference_cents: 0 });
  const zero = run({ total_assets_cents: 75, total_equity_cents: 0, beginning_equity_cents: 10, owner_contributions_cents: 0, owner_distributions_cents: 0, other_equity_adjustments_cents: 0 });
  expect([zero.status, (zero.structured_data.equity_rollforward as any).difference_cents]).toEqual(['ADVISORY', 0]);
});

it('finds an equity difference although the balance sheet ties, beside the other differences', () => {
  const result = run({ ...equity, owner_contributions_cents: 21, reported_net_income_cents: 0, opening_cash_cents: 25, net_cash_flow_cents: -25, closing_cash_cents: 2 });
  expect(result.status).toBe('REVIEW_REQUIRED');
  expect(result.structured_data.balance_sheet_diff_cents).toBe(0);
  expect(result.findings.map(f => f.code)).toEqual(['NET_INCOME_MISMATCH', 'CASH_FLOW_MISMATCH', 'ENDING_EQUITY_MISMATCH']);
  expect(result.structured_data.equity_rollforward).toMatchObject({ expected_ending_equity_cents: 26, difference_cents: -1 });
  expect(result.findings.at(-1)?.evidence_source_ids).toEqual(['statement']);
});

it('refuses partial, malformed, unsafe and wrongly signed equity fields', () => {
  for (const key of Object.keys(equity)) {
    const { [key as keyof typeof equity]: _, ...partial } = equity;
    expect(() => run(partial)).toThrow(/INVALID_EQUITY_ROLLFORWARD/);
    for (const value of [null, '0', 0.5, Infinity, Number.MAX_SAFE_INTEGER + 1]) expect(() => run({ ...equity, [key]: value })).toThrow(/INVALID_EQUITY_ROLLFORWARD/);
  }
  for (const key of ['owner_contributions_cents', 'owner_distributions_cents']) expect(() => run({ ...equity, [key]: -1 })).toThrow(/INVALID_EQUITY_ROLLFORWARD/);
  const max = Number.MAX_SAFE_INTEGER;
  expect(() => run({ ...equity, beginning_equity_cents: max })).toThrow(/UNSAFE_ARITHMETIC/);
  expect(() => run({ ...equity, beginning_equity_cents: -max + 10, owner_contributions_cents: 0, owner_distributions_cents: 0, other_equity_adjustments_cents: 0 })).toThrow(/UNSAFE_ARITHMETIC/);
  const exact = run({ ...equity, beginning_equity_cents: max, owner_contributions_cents: max, owner_distributions_cents: max, other_equity_adjustments_cents: -max + 35 });
  expect([exact.status, (exact.structured_data.equity_rollforward as any).expected_ending_equity_cents]).toEqual(['ADVISORY', 25]);
});

it('stores the difference for its own case only and asks another person to review the current evidence', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A15'));
  const input = h.input({ payload: { ...base, ...equity, owner_contributions_cents: 21 }, evidence_source_ids: [DOC_1], idempotency_key: 'a15-equity-period' });
  await expect(h.dispatcher.executeAgent('other_tenant', input)).rejects.toThrow(/CROSS_TENANT_DENIED/);
  await expect(h.dispatcher.executeAgent('unassigned', input)).rejects.toThrow(/STAFF_ASSIGNMENT_REQUIRED/);
  const adv = await h.dispatcher.executeAgent('executor', input);
  expect([adv.human_review_required, (adv.structured_data.equity_rollforward as any).difference_cents]).toEqual([true, -1]);
  expect(await h.store.getAdvisory('foreign', adv.advisory_id)).toBeNull();
  await expect(h.dispatcher.executeAgent('executor', { ...input, payload: { ...input.payload, owner_contributions_cents: 20 } })).rejects.toThrow(/IDEMPOTENCY_KEY_REUSED/);
  const decision = (a: typeof adv) => ({ request_id: 'a15-equity-review', advisory_id: a.advisory_id, scope: a.scope, expected_evidence_fingerprint: a.evidence_fingerprint,
    decision: 'RETURN_FOR_CORRECTION' as const, rationale: 'Independent synthetic accountant review of equity variance.' });
  await expect(h.dispatcher.recordHumanDecision('executor', decision(adv))).rejects.toThrow(/SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await expect(h.dispatcher.recordHumanDecision('reviewer', decision(adv))).rejects.toThrow(/STALE_EVIDENCE_CONFLICT/);
  const fresh = await h.dispatcher.executeAgent('executor', { ...input, idempotency_key: 'a15-equity-refreshed' });
  expect((await h.dispatcher.recordHumanDecision('reviewer', decision(fresh))).authoritative_mutation).toBe(false);
});
