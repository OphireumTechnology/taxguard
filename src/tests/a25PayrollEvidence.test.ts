import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA25PayrollTax } from '../server/ai/workforce/batches/batch3TaxPreparation';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';

const doc = (source_id: string, document_version: number) => ({
  source_id, document_record_id: 'record-' + source_id, document_version, source_hash: 'hash-' + source_id,
});
const docs = [doc('form', 2), doc('register', 3), doc('w3', 4), doc('unrelated', 5)];
const annual = { form_941_total_wages_cents: 400, form_w3_total_wages_cents: 400,
  form_941_withheld_cents: 80, form_w3_withheld_cents: 80 };
const links = { form_941_total_wages_cents: 'form', form_941_withheld_cents: 'form',
  form_w3_total_wages_cents: 'w3', form_w3_withheld_cents: 'w3' };
const rows = [4, 2, 1, 3].map(quarter => ({ quarter, tax_year: 2025, source_id: 'form', register_source_id: 'register',
  wages_cents: 100, withheld_cents: 20, register_wages_cents: 100, register_withheld_cents: 20 }));
const base = { ...annual, annual_payroll_evidence: links, quarters: rows };
const run = (payload: Record<string, unknown>) => runA25PayrollTax(
  { scope: { tax_year: 2025 }, evidence: docs } as unknown as Parameters<typeof runA25PayrollTax>[0], payload);
const data = (payload: Record<string, unknown>) => JSON.parse(JSON.stringify(run(payload).structured_data));

test('A25 reconciles complete reported amounts and binds explicit annual and separate quarter sources only', () => {
  const r = run({ ...base, facts_verified: true, reconciliation_verified: true, rule_set_approved: true, payment_authorized: true });
  const d = r.structured_data as any;
  assert.equal(r.status, 'ADVISORY');
  assert.deepEqual(d.issues, []);
  assert.deepEqual(d.review_blockers, []);
  assert.deepEqual(d.quarters.map((q: any) => q.quarter), [1, 2, 3, 4]);
  assert.deepEqual(d.quarters[0].form_941_evidence_pin, docs[0]);
  assert.deepEqual(d.quarters[0].register_evidence_pin, docs[1]);
  assert.deepEqual(d.annual_fact_evidence.map((row: any) => row.evidence_pins[0]), [docs[0], docs[2], docs[0], docs[2]]);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['form', 'register', 'w3']);
  for (const flag of ['comparison_basis_verified', 'facts_verified', 'reconciliation_verified', 'rule_set_approved', 'filing_authorized', 'payment_authorized']) assert.equal(d[flag], false);
  assert.equal(d.return_use, 'BLOCKED');
});
test('A25 selected-only arithmetic, empty fact links and missing register source never imply complete evidence', () => {
  const payload = { ...annual, quarters: rows.map(({ register_source_id: _unused, ...q }) => q) };
  const d = data(payload);
  assert.equal(run(payload).status, 'REVIEW_REQUIRED');
  assert.deepEqual(d.issues, []);
  assert.deepEqual(d.annual_facts_without_evidence, Object.keys(annual));
  assert.deepEqual(d.unsupported_quarters, [1, 2, 3, 4]);
  assert.deepEqual(d.review_blockers, ['ANNUAL_PAYROLL_FACT_EVIDENCE_REQUIRED', 'SEPARATE_QUARTER_REGISTER_SOURCES_REQUIRED']);
  assert.deepEqual(data({ ...base, annual_payroll_evidence: { ...links, form_941_withheld_cents: [] } }).annual_facts_without_evidence, ['form_941_withheld_cents']);
});
test('A25 blocks overlapping annual roles and same-source quarter comparisons', () => {
  const p = { ...base, annual_payroll_evidence: { ...links, form_w3_withheld_cents: ['w3', 'form'] },
    quarters: rows.map(q => ({ ...q, register_source_id: q.quarter === 1 ? 'form' : 'register' })) };
  const d = data(p);
  assert.equal(run(p).status, 'REVIEW_REQUIRED');
  assert.equal(d.annual_sources_overlap, true);
  assert.deepEqual(d.unsupported_quarters, [1]);
  assert.deepEqual(d.review_blockers, ['SEPARATE_ANNUAL_FORM_SOURCES_REQUIRED', 'SEPARATE_QUARTER_REGISTER_SOURCES_REQUIRED']);
});
test('A25 reports observed partial coverage, unknown withholding and explicit zero separately', () => {
  const p = { form_941_total_wages_cents: 400, form_w3_total_wages_cents: 400, form_941_withheld_cents: 0,
    quarters: [rows[0]], annual_payroll_evidence: { form_941_withheld_cents: 'form' } };
  const d = data(p);
  assert.equal(d.form_941_withheld_cents, 0);
  assert.equal(d.form_w3_withheld_cents, null); assert.equal(d.withholding_variance_cents, null);
  assert.deepEqual(d.missing_annual_facts, ['form_w3_withheld_cents']);
  assert.deepEqual(d.missing_quarters, [1, 2, 3]);
  assert.deepEqual(d.observed_quarter_totals, { wages_cents: 100, withheld_cents: 20, register_wages_cents: 100, register_withheld_cents: 20 });
  assert.ok(Object.values(d.annual_rollup_variances).every(v => v === null));
});
test('A25 exposes offsetting quarterly differences despite net zero and no annual variance', () => {
  const p = { ...base, quarters: rows.map(q => ({ ...q,
    wages_cents: q.wages_cents + ({ 1: -1, 2: 1 }[q.quarter as 1 | 2] ?? 0),
    withheld_cents: q.withheld_cents + ({ 1: -2, 2: 2 }[q.quarter as 1 | 2] ?? 0) })) };
  const d = data(p);
  assert.equal(run(p).status, 'REVIEW_REQUIRED');
  assert.deepEqual(d.affected_quarters, [1, 2]);
  assert.equal(d.observed_net_wage_variance_cents, 0); assert.equal(d.observed_net_withholding_variance_cents, 0);
  assert.equal(d.observed_absolute_wage_variance_cents, 2); assert.equal(d.observed_absolute_withholding_variance_cents, 4);
  assert.equal(d.offsetting_quarter_variances, true);
});
test('A25 reconciles complete signed rollups for both sides without deriving annual values from partial periods', () => {
  const p = { ...base, form_941_total_wages_cents: 401, form_941_withheld_cents: 79, form_w3_total_wages_cents: 398,
    form_w3_withheld_cents: 83 };
  const d = data(p);
  assert.deepEqual(d.annual_rollup_variances, { form_941_wages_cents: -1, form_941_withholding_cents: 1,
    register_minus_w3_wages_cents: 2, register_minus_w3_withholding_cents: -3 });
  assert.equal(run(p).status, 'REVIEW_REQUIRED');
  assert.ok(Object.values(data({ ...p, quarters: rows.slice(1) }).annual_rollup_variances).every(v => v === null));
});
test('A25 accepts legacy alternate rows and W3 alias without mixing ambiguous contracts', () => {
  const p = { ...base, form_w3_withheld_cents: undefined, form_w3_federal_withholding_cents: 80, quarters: undefined,
    quarterly_payroll: rows.map(q => ({ quarter: q.quarter, tax_year: q.tax_year, form_941_source_id: q.source_id,
      payroll_source_id: q.register_source_id, form_941_wages_cents: q.wages_cents,
      form_941_federal_withholding_cents: q.withheld_cents, payroll_wages_cents: q.register_wages_cents,
      payroll_federal_withholding_cents: q.register_withheld_cents })),
    annual_payroll_evidence: { form_941_total_wages_cents: 'form', form_941_withheld_cents: 'form',
      form_w3_total_wages_cents: 'w3', form_w3_federal_withholding_cents: 'w3' } };
  assert.deepEqual(data(p).quarters, data(base).quarters);
  assert.equal(run(p).status, 'ADVISORY');
  assert.throws(() => run({ ...p, quarters: rows }), /PAYROLL_CONFLICTING_QUARTERS/);
  assert.throws(() => run({ ...base, quarters: [{ ...rows[0], form_941_source_id: 'form' }] }), /PAYROLL_CONFLICTING_QUARTERS/);
  assert.throws(() => run({ ...base, form_w3_federal_withholding_cents: 81 }), /PAYROLL_CONFLICTING_WITHHOLDING/);
  assert.throws(() => run({ ...base, quarters: [{ ...rows[0], payroll_source_id: 'w3' }] }), /PAYROLL_INVALID_QUARTERS/);
});
test('A25 rejects unsafe amounts, duplicate or cross-year quarter rows and aggregate overflow', () => {
  for (const v of [-1, 1.5, null, '80', Number.MAX_SAFE_INTEGER + 1]) assert.throws(() => run({ ...base, form_w3_withheld_cents: v }), /PAYROLL_INVALID_WAGE_TOTALS/);
  for (const quarters of [null, {}, Array(1), [rows[0], rows[0]], [{ ...rows[0], tax_year: 2026 }],
    [{ ...rows[0], quarter: 5 }], [...rows, rows[0]]]) assert.throws(() => run({ ...base, quarters }), /PAYROLL_INVALID_QUARTERS/);
  for (const field of ['wages_cents', 'withheld_cents', 'register_wages_cents', 'register_withheld_cents'])
    assert.throws(() => run({ ...base, quarters: [{ ...rows[0], [field]: Number.MAX_SAFE_INTEGER }, rows[1]] }), /PAYROLL_INVALID_WAGE_TOTALS/);
  const max = Number.MAX_SAFE_INTEGER;
  assert.throws(() => run({ ...base, quarters: [{ ...rows[0], wages_cents: max, register_wages_cents: 0 },
    { ...rows[1], wages_cents: 0, register_wages_cents: max }] }), /PAYROLL_INVALID_WAGE_TOTALS/);
});
test('A25 rejects malformed fact evidence, duplicate aliases, absent facts and foreign or unselected documents', () => {
  for (const annual_payroll_evidence of [null, [], new Map(), { unknown: 'form' },
    { form_941_withheld_cents: Array(1) }, { form_941_withheld_cents: [null] },
    { form_941_withheld_cents: Array(51).fill('form') },
    { form_w3_withheld_cents: 'w3', form_w3_federal_withholding_cents: 'w3' }])
    assert.throws(() => run({ ...base, annual_payroll_evidence }), /PAYROLL_INVALID_EVIDENCE/);
  assert.throws(() => run({ ...base, form_w3_withheld_cents: undefined }), /PAYROLL_INVALID_EVIDENCE/);
  assert.throws(() => run({ ...base, annual_payroll_evidence: { ...links, form_w3_withheld_cents: 'foreign' } }), /PAYROLL_SOURCE_NOT_SELECTED/);
  assert.throws(() => run({ ...base, quarters: [{ ...rows[0], register_source_id: 'foreign' }] }), /PAYROLL_SOURCE_NOT_SELECTED/);
});
const scoped = { ...base, annual_payroll_evidence: { form_941_total_wages_cents: DOC_1, form_941_withheld_cents: DOC_1,
  form_w3_total_wages_cents: DOC_2, form_w3_withheld_cents: DOC_2 },
  quarters: rows.map(q => ({ ...q, source_id: DOC_1, register_source_id: DOC_2 })) };
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'ACKNOWLEDGE') => ({
  request_id: 'a25-review', advisory_id: a.advisory_id, scope: a.scope, expected_evidence_fingerprint: a.evidence_fingerprint,
  decision, rationale: 'Independent synthetic discrepancy review only; no tax payment or filing.'
});
test('A25 dispatcher persists exact scoped evidence and permits only non-authoritative independent review', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A25'));
  const a = await h.dispatcher.executeAgent('executor', h.input({ payload: scoped, evidence_source_ids: [DOC_1, DOC_2] }));
  assert.equal(a.status, 'ADVISORY');
  const q = (a.structured_data.quarters as any[])[0];
  assert.deepEqual(q.form_941_evidence_pin, a.evidence_pins.find(p => p.source_id === DOC_1));
  assert.deepEqual(q.register_evidence_pin, a.evidence_pins.find(p => p.source_id === DOC_2));
  assert.equal(a.authoritative_mutation, false); assert.equal(a.external_submission_allowed, false);
  assert.deepEqual(await h.store.getAdvisory(a.scope.tenant_id, a.advisory_id), a);
  assert.equal(await h.store.getAdvisory('foreign', a.advisory_id), null);
  assert.ok(!a.permitted_decisions.includes('APPROVE_PROPOSAL'));
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(a)), /SELF_REVIEW_DENIED/);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(a, 'APPROVE_PROPOSAL')), /DECISION_NOT_PERMITTED/);
  const dec = await h.dispatcher.recordHumanDecision('reviewer', review(a));
  assert.equal(dec.authoritative_mutation, false);
  assert.deepEqual(dec.bound_evidence_versions, a.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(a)), /CONCURRENT_DECISION_CONFLICT/);
});
test('A25 dispatcher rejects stale pinned register evidence before review', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A25'));
  const a = await h.dispatcher.executeAgent('executor', h.input({ payload: scoped, evidence_source_ids: [DOC_1, DOC_2] }));
  assert.ok((a.structured_data.quarters as any[]).every(q => q.register_source_id === DOC_2));
  h.reviseEvidence(DOC_2);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(a)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
});
test('A25 dispatcher denies cross-tenant and unassigned access, records failure and accepts only corrected idempotency key', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A25'));
  const input = h.input({ payload: scoped, evidence_source_ids: [DOC_1], idempotency_key: 'a25-missing' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', input), /PAYROLL_SOURCE_NOT_SELECTED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', input), /PREVIOUS_ATTEMPT_FAILED/);
  const corrected = { ...input, evidence_source_ids: [DOC_1, DOC_2], idempotency_key: 'a25-corrected' };
  const a = await h.dispatcher.executeAgent('executor', corrected);
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).advisory_id, a.advisory_id);
  assert.equal(a.status, 'ADVISORY');
});
