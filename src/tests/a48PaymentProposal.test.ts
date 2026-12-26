import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA48PaymentReconciliation as review } from '../server/ai/workforce/batches/batch5PracticeOperations';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const ctx = { scope, caseRecord: scope, actor: { tenant_id: 'firm', status: 'active', role: 'accountant' } };
const row = { ...scope, payment_id: 'p1', invoice_id: 'i1', status: 'SETTLED', amount_cents: 500 };
const payload = { invoice_total_cents: 500, invoice_id: 'i1', payments: [row] };
const dispatch = (input: unknown, actorRole = 'accountant') => dispatchSpecializedAgent({
  agentId: 'A48', tenantId: 'firm', clientId: 'client', taxCaseId: 'case', taxYear: 2025, actorRole, payload: input,
} as any);

test('matching settlements remain proposals in both paths', () => {
  const data = dispatch(payload).structuredResult;
  const result = review(ctx as any, payload);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(data.reconciliationState, 'PAID_IN_FULL');
  assert.deepEqual(data.matched_payment_ids, result.structured_data.matched_payment_ids);
  assert.equal(data.posted, false);
  assert.equal(data.settlement_verified, false);
});
test('exclude pending and unrelated receipts and detect total drift', () => {
  const data = dispatch({ ...payload, payments_received_cents: 1500, payments: [row,
    { ...row, payment_id: 'p2', status: 'PENDING' }, { ...row, payment_id: 'p3', invoice_id: 'other' }] }).structuredResult;
  assert.equal(data.paymentsReceivedCents, 500);
  assert.deepEqual(data.discrepancies, ['NOT_SETTLED', 'OTHER_INVOICE', 'REPORTED_TOTAL_MISMATCH']);
  assert.equal(data.reconciliationState, 'MATCH_REVIEW_REQUIRED');
});
test('aggregate equality alone cannot prove settlement', () => {
  assert.equal(dispatch({ invoice_total_cents: 0, payments_received_cents: 0 }).structuredResult.reconciliationState, 'MATCH_REVIEW_REQUIRED');
  assert.equal(dispatch({ ...payload, invoice_total_cents: 400 }).structuredResult.balanceCents, -100);
});
test('reject missing, fractional, duplicate and overflowing inputs', () => {
  for (const input of [{}, { ...payload, invoice_total_cents: 1.5 }, { ...payload, payments: [row, row] },
    { ...payload, payments: [row, { ...row, payment_id: 'p2', amount_cents: Number.MAX_SAFE_INTEGER }] }])
    assert.throws(() => dispatch(input));
});
test('deny foreign receipts, inactive staff and clients', () => {
  assert.throws(() => dispatch({ ...payload, payments: [{ ...row, client_id: 'other' }] }));
  assert.throws(() => dispatch(payload, 'client'));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, payload));
});
