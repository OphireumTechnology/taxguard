import { test } from 'vitest';
import assert from 'node:assert/strict';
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
