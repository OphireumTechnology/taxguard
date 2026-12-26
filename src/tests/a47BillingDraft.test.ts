import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA47Billing as review } from '../server/ai/workforce/batches/batch5PracticeOperations';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const ctx = { scope, caseRecord: scope, actor: { tenant_id: 'firm', status: 'active', role: 'accountant' } };
const line = { description: 'Preparation', charge_id: 'prep', amount_cents: 500 };
const payload = { line_items: [line], approved_charges: [line], invoice_status: 'NONE', engagement_limit_cents: 500 };
const dispatch = (input: unknown, actorRole = 'accountant') =>
  dispatchSpecializedAgent({ agentId: 'A47', actorRole, payload: input } as any);

test('matching draft still requires review and never charges', () => {
  const result = review(ctx as any, payload);
  const data = dispatch(payload).structuredResult;
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.subtotal_cents, 500);
  assert.equal(data.totalCents, 500);
  assert.equal(data.approval_verified, false);
  assert.equal(data.paymentCharged, false);
  assert.equal(data.invoiceIssued, false);
  assert.deepEqual(data.exceptions, []);
});
test('route duplicate, paid, mismatched and excessive fees for correction', () => {
  const input = { ...payload, invoice_status: 'PAID', line_items: [line, { ...line, amount_cents: 700 }] };
  const result = dispatch(input);
  assert.equal(result.riskLevel, 'HIGH');
  assert.deepEqual(result.structuredResult.exceptions,
    ['EXISTING_INVOICE', 'DUPLICATE_CHARGE', 'AMOUNT_MISMATCH', 'ENGAGEMENT_LIMIT_EXCEEDED']);
  assert.deepEqual(review(ctx as any, input).structured_data.exceptions, result.structuredResult.exceptions);
  assert.deepEqual(dispatch({ ...payload, approved_charges: [] }).structuredResult.exceptions, ['UNMATCHED_CHARGE']);
});
test('reject coercion, negative fees and unsafe sums', () => {
  for (const amount_cents of ['5', -1, 0.5, Number.MAX_SAFE_INTEGER])
    assert.throws(() => dispatch({ line_items: [line, { ...line, amount_cents }] }));
});
test('deny client dispatch and foreign cases', () => {
  assert.throws(() => dispatch(payload, 'client'));
  assert.throws(() => review({ ...ctx, caseRecord: { ...scope, tenant_id: 'other' } } as any, payload));
});
