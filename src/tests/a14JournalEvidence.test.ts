import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA14JournalEntry } from '../server/ai/workforce/batches/batch2Accounting';

const run = (lines: unknown[]) => runA14JournalEntry(
  { evidence: [{ source_id: 'doc' }] } as unknown as Parameters<typeof runA14JournalEntry>[0],
  { lines, posting_authorized: true },
);
const debit = { account_code: '101', debit_cents: 1, credit_cents: 0 };
const credit = { account_code: '202', debit_cents: 0, credit_cents: 1 };
test('A14 rejects rounded totals even when both sides appear equal', () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.throws(() => run([{ ...debit, debit_cents: max }, debit, debit,
    { ...credit, credit_cents: max }, credit]), /TOTAL_OVERFLOW/);
});
test('A14 rejects references outside authorized evidence', () => {
  for (const refs of [['other'], null, 'doc', [1]]) {
    assert.throws(() => run([{ ...debit, evidence_source_ids: refs }, credit]), /INVALID_EVIDENCE/);
  }
});
test('A14 identifies unsupported lines and never grants posting authority', () => {
  const result = run([{ ...debit, evidence_source_ids: ['doc', 'doc'] }, credit]);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.lines_without_evidence, 1);
  assert.deepEqual(result.structured_data.lines, [
    { ...debit, memo: '', evidence_source_ids: ['doc'] },
    { ...credit, memo: '', evidence_source_ids: [] },
  ]);
  assert.equal(result.structured_data.posting_authorized, false);
  assert.equal(result.structured_data.posted_to_ledger, false);
});

test('A14 flags fully supported offsetting entries even across several accounts', () => {
  const result = run([debit, credit, { ...credit, account_code: '101' }, { ...debit, account_code: '202' }]
    .map(line => ({ ...line, evidence_source_ids: ['doc'] })));
  assert.equal(result.findings[0]?.code, 'JOURNAL_NO_NET_CHANGE');
  assert.equal(result.structured_data.no_net_change, true);
  assert.equal(result.structured_data.posting_authorized, false);
});

test('A14 aggregates signed account effects and cites only referenced sources', () => {
  const result = run([debit, debit, { ...credit, credit_cents: 2 }]);
  assert.deepEqual(result.structured_data.account_effects, [
    { account_code: '101', net_debit_cents: 2 }, { account_code: '202', net_debit_cents: -2 },
  ]);
  assert.deepEqual(result.findings[0]?.evidence_source_ids, []);
  assert.throws(() => run([{ ...debit, evidence_source_ids: Array(1) }, credit]), /INVALID_EVIDENCE/);
});
