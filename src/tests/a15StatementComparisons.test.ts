import { test } from 'vitest';
import assert from 'node:assert/strict';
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
