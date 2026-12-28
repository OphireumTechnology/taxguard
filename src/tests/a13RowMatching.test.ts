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
