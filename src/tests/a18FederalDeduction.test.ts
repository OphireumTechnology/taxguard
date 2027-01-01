import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA18FederalTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (tax_year: number, filing_status: unknown, fields: Record<string, unknown> = {}) =>
  runA18FederalTax({ evidence: [], scope: { tax_year } } as unknown as Parameters<typeof runA18FederalTax>[0],
    { gross_income_cents: 5000000, filing_status, ...fields });

test('A18 retains existing reference scenario amounts by case year and filing status', () => {
  for (const [year, ...amounts] of [[2024,14600,29200,14600,21900],
    [2025,15750,31500,15750,23625], [2026,16100,32200,16100,24150]]) {
    ['SINGLE','MFJ','MFS','HOH'].forEach((status, index) =>
      assert.equal(run(year, status).structured_data.standard_deduction_cents, amounts[index] * 100));
  }
});
test('A18 compares both scenarios and preserves negative AGI', () => {
  const data = run(2026, 'single', { itemized_deductions_cents: 1600000 }).structured_data;
  assert.equal(data.recommended_method, 'STANDARD');
  assert.equal(data.standard_taxable_income_cents, 3390000);
  assert.equal(data.itemized_taxable_income_cents, 3400000);
  const loss = run(2025, 'MFJ', { above_the_line_adjustments_cents: 5000001 }).structured_data;
  assert.equal(loss.agi_cents, -1);
  assert.equal(loss.taxable_income_cents, 0);
});
test('A18 routes missing status to review and rejects invalid amounts', () => {
  assert.equal(run(2025, undefined).status, 'REVIEW_REQUIRED');
  for (const value of [-1, 0.5, '10', null]) {
    assert.throws(() => run(2026, 'HOH', { itemized_deductions_cents: value }), /INVALID_DEDUCTION/);
  }
});

test('A18 sends equal taxable outcomes to human review with supporting facts', () => {
  for (const [adjustments, itemized] of [[0, 1610000], [4900000, 200000]]) {
    const result = run(2026, 'SINGLE', {
      above_the_line_adjustments_cents: adjustments, itemized_deductions_cents: itemized,
    });
    assert.equal(result.status, 'REVIEW_REQUIRED');
    assert.equal(result.findings[0].code, 'FEDERAL_DEDUCTION_TIE');
    assert.equal(result.structured_data.recommended_method, null);
    assert.equal(result.structured_data.above_the_line_adjustments_cents, adjustments);
    assert.equal(result.structured_data.taxable_income_difference_cents, 0);
  }
});

test('A18 measures the actual taxable difference after applying the zero floor', () => {
  const result = run(2026, 'SINGLE', { gross_income_cents: 1610001, itemized_deductions_cents: 2000000 });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.recommended_method, 'ITEMIZED');
  assert.equal(result.structured_data.taxable_income_difference_cents, 1);
});


const allFacts = { filing_status: 'SINGLE', gross_income_cents: 5000000,
  above_the_line_adjustments_cents: 0, itemized_deductions_cents: 2000000 };
const doc = (source_id: string, document_version: number) => ({
  source_id, document_record_id: 'record-' + source_id, document_version, source_hash: 'hash-' + source_id,
});
const docs = [doc('income', 2), doc('deduction', 3), doc('unlinked', 1)];
const withEvidence = (fields: Record<string, unknown>) => runA18FederalTax(
  { evidence: docs, scope: { tax_year: 2025 } } as unknown as Parameters<typeof runA18FederalTax>[0],
  { ...allFacts, ...fields });
const factLinks = { filing_status: ['income'], gross_income_cents: ['income'],
  above_the_line_adjustments_cents: ['income'], itemized_deductions_cents: ['deduction', 'deduction'] };

test('A18 binds evidence pins to individual facts, never all selected documents', () => {
  const r = withEvidence({ fact_evidence: factLinks, facts_verified: true, authority_verified: true,
    rule_set_approved: true, position_approved: true });
  assert.equal(r.status, 'REVIEW_REQUIRED');
  const d = r.structured_data;
  assert.deepEqual(d.missing_facts, []);
  assert.deepEqual(d.facts_without_evidence, []);
  assert.deepEqual(d.review_gaps, ['APPROVED_FEDERAL_RULE_SET_REQUIRED', 'DEDUCTION_ELIGIBILITY_UNVERIFIED']);
  assert.deepEqual(d.fact_evidence, [
    { field: 'filing_status', evidence_source_ids: ['income'], evidence_pins: [docs[0]] },
    { field: 'gross_income_cents', evidence_source_ids: ['income'], evidence_pins: [docs[0]] },
    { field: 'above_the_line_adjustments_cents', evidence_source_ids: ['income'], evidence_pins: [docs[0]] },
    { field: 'itemized_deductions_cents', evidence_source_ids: ['deduction'], evidence_pins: [docs[1]] },
  ]);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['deduction', 'income']);
  for (const key of ['facts_verified', 'authority_verified', 'rule_set_approved', 'position_approved', 'eligibility_verified'])
    assert.equal(d[key], false);
  assert.equal(d.return_use, 'BLOCKED');
  assert.equal(d.calculation_mode, 'REFERENCE_ONLY');
});

test('A18 distinguishes omitted adjustments from explicit zero and does not infer evidence', () => {
  const result = withEvidence({ above_the_line_adjustments_cents: undefined, itemized_deductions_cents: 0,
    fact_evidence: { gross_income_cents: ['income'] } });
  assert.deepEqual(result.structured_data.missing_facts, ['above_the_line_adjustments_cents']);
  assert.deepEqual(result.structured_data.assumed_zero_inputs, ['above_the_line_adjustments_cents']);
  assert.deepEqual(result.structured_data.facts_without_evidence, ['filing_status', 'itemized_deductions_cents']);
  assert.equal(result.structured_data.itemized_deductions_cents, 0);
  assert.ok(result.findings.some(f => f.code === 'FEDERAL_FACT_REVIEW_REQUIRED'));
  assert.deepEqual(result.findings[0].evidence_source_ids, ['income']);
  assert.deepEqual(withEvidence({}).findings[0].evidence_source_ids, []);
});

test('A18 refuses unknown, omitted and malformed fact links', () => {
  for (const fact_evidence of [null, [], 'income', { unknown: ['income'] }, { gross_income_cents: ['foreign'] },
    { gross_income_cents: [null] }, { gross_income_cents: Array(1) }, { gross_income_cents: Array(51).fill('income') },
    { gross_income_cents: 'income' }]) {
    assert.throws(() => withEvidence({ fact_evidence }), /INVALID_FACT_EVIDENCE/);
  }
  assert.throws(() => withEvidence({ itemized_deductions_cents: undefined,
    fact_evidence: { itemized_deductions_cents: ['deduction'] } }), /INVALID_FACT_EVIDENCE/);
  assert.throws(() => withEvidence({ filing_status: 'x'.repeat(33) }), /INVALID_FILING_STATUS/);
});

test('A18 unknown year or status retains review and source gaps without computing a taxable result', () => {
  const r = run(2030, 'SINGLE');
  assert.equal(r.status, 'REVIEW_REQUIRED');
  assert.equal(r.structured_data.authority_missing, true);
  assert.equal(r.structured_data.return_use, 'BLOCKED');
  assert.equal(r.structured_data.taxable_income_cents, undefined);
  assert.ok((r.structured_data.review_gaps as string[]).includes('FEDERAL_REFERENCE_TABLE_UNAVAILABLE'));
  assert.equal(run(2025, undefined).structured_data.position_approved, false);
});

test('A18 scenario arithmetic handles safe-integer boundary and remains blocked', () => {
  const r = run(2025, 'SINGLE', { gross_income_cents: 0, above_the_line_adjustments_cents: Number.MAX_SAFE_INTEGER,
    itemized_deductions_cents: Number.MAX_SAFE_INTEGER });
  assert.equal(r.structured_data.agi_cents, -Number.MAX_SAFE_INTEGER);
  assert.equal(r.structured_data.standard_taxable_income_cents, 0);
  assert.equal(r.structured_data.itemized_taxable_income_cents, 0);
  assert.equal(r.structured_data.recommended_method, null);
  assert.equal(r.structured_data.position_approved, false);
});

const payload = { ...allFacts, fact_evidence: { filing_status: [DOC_1], gross_income_cents: [DOC_1],
  above_the_line_adjustments_cents: [DOC_1], itemized_deductions_cents: [DOC_1] } };
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'ACKNOWLEDGE') => ({
  request_id: 'a18-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic review of reference scenarios, not approval of a tax position.',
});
test('A18 dispatcher persists case evidence and refuses approval even for old proposals', async () => {
  const spec = getWorkforceAgentSpec('A18');
  assert.ok(spec.authorized_inputs.includes('fact_evidence'));
  assert.deepEqual(spec.permitted_decisions, ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1, DOC_2] }));
  assert.deepEqual(adv.findings[0].evidence_source_ids, [DOC_1]);
  const rows = adv.structured_data.fact_evidence as unknown as { evidence_pins: unknown[] }[];
  assert.deepEqual(rows[0].evidence_pins, adv.evidence_pins.filter(pin => pin.source_id === DOC_1));
  assert.equal(adv.human_review_required, true);
  assert.equal(adv.authoritative_mutation, false);
  assert.equal(adv.external_submission_allowed, false);
  assert.deepEqual(await h.store.getAdvisory(adv.scope.tenant_id, adv.advisory_id), adv);
  assert.equal(await h.store.getAdvisory('foreign-tenant', adv.advisory_id), null);
  const old = { ...adv, permitted_decisions: ['APPROVE_PROPOSAL', ...adv.permitted_decisions] as WorkforceAdvisoryOutput['permitted_decisions'] };
  h.store.advisories.set(adv.advisory_id, old);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(old, 'APPROVE_PROPOSAL')), /DECISION_NOT_PERMITTED/);
  assert.equal(h.store.decisions.size, 0);
  h.store.advisories.set(adv.advisory_id, adv);
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(adv));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, adv.evidence_pins);
  assert.equal(adv.structured_data.position_approved, false);
});
test('A18 dispatcher rejects unrelated evidence and enforces case assignment, replay and stale-version review', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A18'));
  const input = h.input({ payload, evidence_source_ids: [DOC_1], idempotency_key: 'a18-reference' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', { ...input, payload: { ...payload,
    fact_evidence: { gross_income_cents: [DOC_2] } } }), /INVALID_FACT_EVIDENCE/);
  const corrected = { ...input, idempotency_key: 'a18-corrected' };
  const adv = await h.dispatcher.executeAgent('executor', corrected);
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).advisory_id, adv.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const current = await h.dispatcher.executeAgent('executor', { ...corrected, idempotency_key: 'a18-current' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(current, 'RETURN_FOR_CORRECTION'));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, current.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(current)), /CONCURRENT_DECISION_CONFLICT/);
});
