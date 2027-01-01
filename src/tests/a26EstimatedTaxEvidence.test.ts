import { test } from 'vitest';
import assert from 'node:assert/strict';
import { estimateTax, validEstimate } from '../ai/estimatedTax';
import { runA26EstimatedTax } from '../server/ai/workforce/batches/batch3TaxPreparation';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';

const doc = (source_id: string, document_version: number) => ({
  source_id, document_record_id: 'record-' + source_id, document_version, source_hash: 'hash-' + source_id,
});
const pins = [doc('prior', 2), doc('projection', 3), doc('receipt-a', 4), doc('receipt-b', 5), doc('unrelated', 6)];
const input = { filing_status: 'MFS', full_prior_return: true, regular_individual_rules: true,
  prior_year_tax_cents: 100001, prior_year_agi_cents: 7500001, projected_current_tax_cents: 200000,
  expected_withholding_cents: 0, estimated_payments_cents: 30000 };
const links = { filing_status: 'prior', full_prior_return: 'prior', regular_individual_rules: 'projection',
  prior_year_tax_cents: 'prior', prior_year_agi_cents: 'prior', projected_current_tax_cents: 'projection',
  expected_withholding_cents: 'projection', estimated_payments_cents: ['receipt-b', 'receipt-a'] };
const receipts = [
  { source_id: 'receipt-b', tax_year: 2025, amount_cents: 20000, payment_date: '2025-06-16' },
  { source_id: 'receipt-a', tax_year: 2025, amount_cents: 10000, payment_date: '2025-04-15' },
];
const complete = { ...input, estimate_fact_evidence: links, payment_receipts: receipts };
const run = (payload: Record<string, unknown>, year = 2025) => runA26EstimatedTax(
  { scope: { tax_year: year }, evidence: pins } as unknown as Parameters<typeof runA26EstimatedTax>[0], payload);
const data = (payload: Record<string, unknown>, year = 2025) => JSON.parse(JSON.stringify(run(payload, year).structured_data));
const valid = (d: Record<string, unknown>, evidence: readonly unknown[] = pins) => validEstimate(d, 2025, evidence as Parameters<typeof validEstimate>[2]);

test('A26 preserves exact prior reference schedule and binds all facts and receipt versions without tax authority', () => {
  const r = run({ ...complete, payment_authorized: true, filing_authorized: true, rule_set_approved: true });
  const d = r.structured_data as any;
  assert.equal(r.status, 'REVIEW_REQUIRED');
  assert.equal(d.safe_harbor_target_cents, 110001); assert.equal(d.remaining_due_cents, 80001);
  assert.deepEqual(d.installments.map((i: any) => i.remaining_cents), [0, 25001, 27500, 27500]);
  assert.deepEqual(d.gaps, []); assert.equal(d.fact_evidence.length, 8);
  assert.deepEqual(d.fact_evidence.find((x: any) => x.field === 'estimated_payments_cents').evidence_pins, [pins[2], pins[3]]);
  assert.deepEqual(d.payment_receipts.map((x: any) => x.evidence_pin), [pins[2], pins[3]]);
  assert.equal(d.receipt_total_cents, 30000); assert.equal(d.receipt_minus_reported_cents, 0);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['prior', 'projection', 'receipt-a', 'receipt-b']);
  for (const f of ['facts_verified', 'payment_timing_verified', 'rule_set_approved', 'penalty_determined', 'payment_authorized', 'filing_authorized']) assert.equal(d[f], false);
  assert.equal(d.return_use, 'BLOCKED'); assert.equal(valid(d), true);
});
test('A26 selected-only and incomplete fact links keep calculations provisional and prevent approval', () => {
  const legacy = data(input);
  assert.deepEqual(legacy.installments.map((r: any) => r.remaining_cents), [0, 25001, 27500, 27500]);
  assert.equal(legacy.fact_evidence.length, 8); assert.equal(legacy.estimate_facts_without_evidence.length, 8);
  assert.equal(legacy.receipt_total_cents, null);
  assert.ok(legacy.gaps.includes('estimate_fact_evidence_required')); assert.equal(valid(legacy), false);
  const missing = data({ ...complete, estimate_fact_evidence: { ...links, prior_year_agi_cents: [] } });
  assert.deepEqual(missing.estimate_facts_without_evidence, ['prior_year_agi_cents']);
  assert.equal(valid(missing), false);
});
test('A26 distinguishes zero payments with explicit empty receipts from absent reports and mismatches', () => {
  const noReceipts = data({ ...complete, estimated_payments_cents: 0, payment_receipts: undefined });
  assert.equal(noReceipts.receipt_total_cents, null); assert.equal(valid(noReceipts), false);
  const zero = data({ ...complete, estimated_payments_cents: 0, payment_receipts: [] });
  assert.equal(zero.receipt_total_cents, 0); assert.equal(zero.receipt_minus_reported_cents, 0); assert.equal(valid(zero), true);
  const mismatch = data({ ...complete, payment_receipts: [receipts[0]] });
  assert.equal(mismatch.receipt_minus_reported_cents, -10000); assert.ok(mismatch.gaps.includes('payment_receipt_mismatch'));
  assert.equal(mismatch.remaining_due_cents, 80001); assert.equal(valid(mismatch), false);
  const over = data({ ...complete, estimated_payments_cents: 10000 });
  assert.equal(over.receipt_minus_reported_cents, 20000); assert.equal(valid(over), false);
  const absent = data({ ...input, estimated_payments_cents: undefined });
  assert.equal(absent.estimated_payments_cents, null); assert.deepEqual(absent.installments, []);
  assert.ok(absent.missing_estimate_facts.includes('estimated_payments_cents'));
});
test('A26 validates dates without claiming actual allocation or penalty, permits next calendar year receipt', () => {
  const p = { ...complete, payment_receipts: [{ ...receipts[0], payment_date: undefined }, receipts[1]] };
  const d = data(p);
  assert.deepEqual(d.receipts_without_payment_date, ['receipt-b']); assert.equal(valid(d), false);
  assert.ok(d.gaps.includes('payment_receipt_dates_required'));
  assert.equal(valid(data({ ...complete, payment_receipts: [{ ...receipts[0], payment_date: '2026-01-15' }, receipts[1]] })), true);
  for (const payment_date of ['2025-02-29', '2025-13-01', '2025-06-16T00:00:00Z', 1]) {
    assert.throws(() => run({ ...complete, payment_receipts: [{ ...receipts[0], payment_date }] }), /ESTIMATE_INVALID_PAYMENT_DATE/);
  }
});
test('A26 rejects duplicate receipt, wrong scope/year, sparse or malformed values and unsafe sum', () => {
  for (const payment_receipts of [null, {}, Array(1), Array(101).fill(receipts[0])])
    assert.throws(() => run({ ...complete, payment_receipts }), /ESTIMATE_INVALID_RECEIPT/);
  assert.throws(() => run({ ...complete, payment_receipts: [receipts[0], receipts[0]] }), /ESTIMATE_DUPLICATE_RECEIPT/);
  for (const patch of [{ document_record_id: pins[2].document_record_id }, { source_hash: pins[2].source_hash }]) {
    const duplicate = pins.map(p => p.source_id === 'receipt-b' ? { ...p, ...patch } : p);
    assert.throws(() => runA26EstimatedTax({ scope: { tax_year: 2025 }, evidence: duplicate } as unknown as Parameters<typeof runA26EstimatedTax>[0],
      complete), /ESTIMATE_DUPLICATE_RECEIPT/);
  }
  for (const patch of [{ tax_year: 2024 }, { amount_cents: 0 }, { amount_cents: 1.5 }, { amount_cents: '100' }, { amount_cents: -1 }])
    assert.throws(() => run({ ...complete, payment_receipts: [{ ...receipts[0], ...patch }] }), /ESTIMATE_INVALID_RECEIPT/);
  assert.throws(() => run({ ...complete, payment_receipts: [{ ...receipts[0], source_id: 'foreign' }] }), /ESTIMATE_SOURCE_NOT_SELECTED/);
  assert.throws(() => run({ ...complete, payment_receipts: [{ ...receipts[0], amount_cents: Number.MAX_SAFE_INTEGER }, receipts[1]] }), /ESTIMATE_INVALID_RECEIPT_TOTAL/);
});
test('A26 rejects invalid fact links and unselected source while normalizing duplicate selected links', () => {
  for (const estimate_fact_evidence of [null, [], new Map(), { unknown: 'prior' }, { prior_year_tax_cents: Array(1) },
    { prior_year_tax_cents: [null] }, { prior_year_tax_cents: Array(51).fill('prior') }])
    assert.throws(() => run({ ...complete, estimate_fact_evidence }), /ESTIMATE_INVALID_EVIDENCE/);
  assert.throws(() => run({ ...complete, prior_year_tax_cents: null }), /ESTIMATE_INVALID_EVIDENCE/);
  assert.throws(() => run({ ...complete, estimate_fact_evidence: { ...links, prior_year_tax_cents: 'foreign' } }), /ESTIMATE_SOURCE_NOT_SELECTED/);
  assert.equal(valid(data({ ...complete, estimate_fact_evidence: { ...links, prior_year_tax_cents: ['prior', 'prior'] } })), true);
});
test('A26 preserves reference boundaries, negative AGI, zero and large exact cents, withholds unsupported year', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const d = estimateTax({ ...input, projected_current_tax_cents: max, prior_year_tax_cents: max, estimated_payments_cents: 0 }, 2025);
  assert.equal(d.proposal?.safe_harbor_target_cents, Number((BigInt(max) * 90n + 50n) / 100n));
  assert.equal(d.proposal?.installments.reduce((a, r) => a + r.scheduled_cents, 0), d.proposal?.remaining_due_cents);
  assert.equal(estimateTax({ ...input, prior_year_agi_cents: -1 }, 2025).proposal?.prior_percent, 100);
  assert.equal(data({ ...complete, prior_year_agi_cents: 7500000 }).prior_percent, 100);
  assert.equal(data({ ...complete, prior_year_agi_cents: 7500001 }).prior_percent, 110);
  const future = data({ ...input }, 2026);
  assert.ok(future.gaps.includes('unsupported_year')); assert.deepEqual(future.installments, []);
  for (const patch of [{ projected_current_tax_cents: max+1 }, { expected_withholding_cents: -1 }, { full_prior_return: 'true' }, { filing_status: [] }])
    assert.throws(() => run({ ...input, ...patch }), /ESTIMATE_INVALID_AMOUNT/);
});
test('A26 approval validator rechecks exact pins, fact completeness, receipt amounts/dates, flags and every schedule field', () => {
  const d = data(complete);
  assert.ok(valid(d));
  const change = (patch: Record<string, unknown>) => assert.equal(valid({ ...d, ...patch }), false);
  change({ fact_evidence: d.fact_evidence.slice(1) }); change({ fact_evidence: [...d.fact_evidence, d.fact_evidence[0]] });
  change({ fact_evidence: d.fact_evidence.map((r: any, i: number) => i ? r : { ...r, evidence_pins: [{ ...r.evidence_pins[0], source_hash: 'forged' }] }) });
  change({ payment_receipts: d.payment_receipts.map((r: any, i: number) => i ? r : { ...r, evidence_pin: { ...r.evidence_pin, document_version: 99 } }) });
  change({ payment_receipts: d.payment_receipts.map((r: any, i: number) => i ? r : { ...r, amount_cents: r.amount_cents + 1 }) });
  change({ receipt_total_cents: 1 }); change({ receipt_minus_reported_cents: 1 }); change({ rule_set_approved: true });
  change({ quarterly_installment_cents: 0 }); change({ installments: d.installments.map((r: any, i: number) => i ? r : { ...r, period: 2 }) });
  change({ assumptions: 'approved' }); change({ facts_verified: true });
  assert.equal(valid(d, pins.slice(0, 3)), false);
  assert.equal(valid(d, pins.map(p => p.source_id === 'receipt-a' ? { ...p, document_version: 8 } : p)), false);
  // PostgreSQL jsonb may reorder object keys; structural equality is order independent.
  const reorder = (v: any): any => Array.isArray(v) ? v.map(reorder) : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v).reverse().map(([k, x]) => [k, reorder(x)])) : v;
  assert.equal(valid(reorder(d)), true);
});
const scoped = { ...input, estimate_fact_evidence: Object.fromEntries(Object.keys(input).map(k => [k, DOC_1])),
  payment_receipts: [{ source_id: DOC_2, tax_year: 2025, amount_cents: 30000, payment_date: '2025-04-15' }] };
const review = (a: WorkforceAdvisoryOutput, decision: 'APPROVE_PROPOSAL' | 'ACKNOWLEDGE' = 'APPROVE_PROPOSAL') => ({
  request_id: 'a26-review', advisory_id: a.advisory_id, scope: a.scope, expected_evidence_fingerprint: a.evidence_fingerprint,
  decision, rationale: 'Independent synthetic reference arithmetic review only; no authorization to pay or file.'
});
test('A26 production dispatcher persists the exact scoped receipt pins and allows independent comparison approval only', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A26'));
  const a = await h.dispatcher.executeAgent('executor', h.input({ payload: scoped, evidence_source_ids: [DOC_1, DOC_2] }));
  assert.ok(a.permitted_decisions.includes('APPROVE_PROPOSAL'));
  assert.deepEqual((a.structured_data.payment_receipts as any[])[0].evidence_pin, a.evidence_pins.find(p => p.source_id === DOC_2));
  assert.deepEqual(await h.store.getAdvisory(a.scope.tenant_id, a.advisory_id), a); assert.equal(await h.store.getAdvisory('foreign', a.advisory_id), null);
  assert.equal(a.external_submission_allowed, false); assert.equal(a.authoritative_mutation, false);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(a)), /SELF_REVIEW_DENIED/);
  const dec = await h.dispatcher.recordHumanDecision('reviewer', review(a));
  assert.equal(dec.authoritative_mutation, false); assert.deepEqual(dec.bound_evidence_versions, a.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(a)), /CONCURRENT_DECISION_CONFLICT/);
});
test('A26 dispatcher refuses advertised legacy approval and internally corrupted or stale receipts', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A26'));
  const legacy = await h.dispatcher.executeAgent('executor', h.input({ payload: input, evidence_source_ids: [DOC_1], idempotency_key: 'a26-legacy' }));
  assert.ok(!legacy.permitted_decisions.includes('APPROVE_PROPOSAL'));
  const advertised = { ...legacy, permitted_decisions: ['APPROVE_PROPOSAL', ...legacy.permitted_decisions] as WorkforceAdvisoryOutput['permitted_decisions'] };
  h.store.advisories.set(legacy.advisory_id, advertised);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(advertised)), /ADVISORY_DECISION_NOT_PERMITTED/);
  const a = await h.dispatcher.executeAgent('executor', h.input({ payload: scoped, evidence_source_ids: [DOC_1, DOC_2], idempotency_key: 'a26-complete' }));
  const rows = a.structured_data.payment_receipts as any[];
  h.store.advisories.set(a.advisory_id, { ...a, structured_data: { ...a.structured_data, payment_receipts: rows.map(r => ({ ...r, evidence_pin: { ...r.evidence_pin, source_hash: 'wrong' } })) } });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(a)), /ADVISORY_DECISION_NOT_PERMITTED/);
  h.store.advisories.set(a.advisory_id, a); h.reviseEvidence(DOC_2);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(a)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
});
test('A26 dispatcher denies cross-tenant, unassigned and unselected evidence; failed attempt never silently replays', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A26'));
  const bad = h.input({ payload: scoped, evidence_source_ids: [DOC_1], idempotency_key: 'a26-missing' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', bad), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', bad), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', bad), /ESTIMATE_SOURCE_NOT_SELECTED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', bad), /PREVIOUS_ATTEMPT_FAILED/);
  const retry = { ...bad, evidence_source_ids: [DOC_1, DOC_2], idempotency_key: 'a26-corrected' };
  const a = await h.dispatcher.executeAgent('executor', retry);
  assert.equal((await h.dispatcher.executeAgent('executor', retry)).advisory_id, a.advisory_id);
  assert.ok(a.permitted_decisions.includes('APPROVE_PROPOSAL'));
});
