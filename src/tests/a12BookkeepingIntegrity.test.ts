import { test } from 'vitest';
import assert from 'node:assert/strict';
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
