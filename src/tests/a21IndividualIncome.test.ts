import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA21IndividualTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>, tax_year = 2026) => runA21IndividualTax(
  { scope: { tax_year }, evidence: [] } as unknown as Parameters<typeof runA21IndividualTax>[0],
  { w2_wages_cents: 20000, schedule_c_net_cents: 40000, investment_income_cents: -100, ...fields },
);
test('Schedule C alone cannot establish Schedule SE applicability', () => {
  assert.equal(run({}).structured_data.schedule_se_required, null);
  assert.equal(run({}).status, 'REVIEW_REQUIRED');
  assert.equal(run({ schedule_se_line_4c_cents: 40000 }, 2027).structured_data.schedule_se_required, null);
});
test('A21 checks each 2025 threshold without counting income twice', () => {
  const below = { net_se_earnings_cents: 39999, church_employee_income_cents: 10827 };
  assert.equal(run(below, 2025).structured_data.schedule_se_reference_screen, false);
  assert.equal(run(below, 2025).structured_data.schedule_se_required, null);
  for (const fields of [{ net_se_earnings_cents: 40000 }, { church_employee_income_cents: 10828 }]) {
    const result = run(fields, 2025);
    assert.equal(result.structured_data.schedule_se_reference_screen, true);
    assert.equal(result.structured_data.schedule_se_required, null);
    assert.equal(result.structured_data.total_income_cents, 59900);
  }
});
test('A21 compares no amount of 2026 with a threshold until a CPA has confirmed the rules', () => {
  const d = run({ schedule_se_line_4c_cents: 90000, church_employee_income_cents: 90000 }).structured_data;
  assert.equal(d.schedule_se_reference_screen, null);
  assert.deepEqual(d.threshold_reasons, []);
  assert.equal(d.schedule_se_line_4c_cents, 90000);
  assert.ok((d.review_checklist as string[]).includes('VERIFY_SCHEDULE_SE_YEAR_RULES'));
});
test('A21 rejects malformed amounts and unsafe totals', () => {
  for (const value of [-1, null, '0', 1.5]) assert.throws(() => run({ w2_wages_cents: value }), /INVALID_CENTS/);
  assert.throws(() => run({ w2_wages_cents: Number.MAX_SAFE_INTEGER }), /OVERFLOW/);
});

const clear = { schedule_se_line_4c_cents: 0, church_employee_income_cents: 0 };
test('A21 reconciles the three-category subtotal independently of SE thresholds', () => {
  const result = run({ ...clear, reported_income_subtotal_cents: 59901 });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.subtotal_difference_cents, -1);
  assert.deepEqual(result.structured_data.review_checklist, ['RECONCILE_INCOME_SUBTOTAL', 'VERIFY_SCHEDULE_SE_YEAR_RULES', 'INDIVIDUAL_FACT_EVIDENCE_REQUIRED', 'APPROVED_INDIVIDUAL_RULE_SET_REQUIRED']);
  assert.ok(result.findings.some(f => f.code === 'INDIVIDUAL_SUBTOTAL_MISMATCH'));
  const matched = run({ ...clear, reported_income_subtotal_cents: 59900 });
  assert.equal(matched.status, 'REVIEW_REQUIRED');
  assert.equal(matched.structured_data.subtotal_reconciliation_status, 'MATCHED');
});
test('A21 defers incomplete comparisons and rejects unsafe differences', () => {
  const partial = run({ ...clear, investment_income_cents: undefined, reported_income_subtotal_cents: 0 });
  assert.equal(partial.structured_data.subtotal_difference_cents, null);
  assert.deepEqual(partial.structured_data.review_checklist, ['CONFIRM_INVESTMENT_INCOME_CENTS', 'VERIFY_SCHEDULE_SE_YEAR_RULES', 'INDIVIDUAL_FACT_EVIDENCE_REQUIRED', 'APPROVED_INDIVIDUAL_RULE_SET_REQUIRED']);
  assert.equal(partial.structured_data.subtotal_reconciliation_status, 'INCOMPLETE_INPUTS');
  assert.throws(() => run({ reported_income_subtotal_cents: Number.MIN_SAFE_INTEGER }), /DIFFERENCE_OVERFLOW/);
  assert.throws(() => run({ reported_income_subtotal_cents: null }), /INVALID_CENTS/);
});


const doc = (source_id: string, document_version: number) => ({
  source_id, document_record_id: 'record-' + source_id, document_version,
  source_hash: 'hash-' + source_id,
});
const docs = [doc('income', 2), doc('screen', 3), doc('reported', 4), doc('unused', 1)];
const evidenced = (fields: Record<string, unknown>, tax_year = 2025) => runA21IndividualTax(
  { scope: { tax_year }, evidence: docs } as unknown as Parameters<typeof runA21IndividualTax>[0],
  fields,
);
const values = { w2_wages_cents: 20000, schedule_c_net_cents: 40000, investment_income_cents: -100,
  net_se_earnings_cents: 40000, church_employee_income_cents: 10828, reported_income_subtotal_cents: 59901 };
const definedLinks = {
  w2_wages_cents: ['income', 'income'], schedule_c_net_cents: ['income'], investment_income_cents: ['income'],
  net_se_earnings_cents: ['screen'], church_employee_income_cents: ['screen'],
  reported_income_subtotal_cents: ['reported'],
};

test('A21 compares 2025 only, never takes one input for the other and never authorizes Schedule SE', () => {
  const d2025 = evidenced({ ...values, schedule_se_line_4c_cents: 0 }).structured_data;
  assert.equal(d2025.schedule_se_reference_input, 'net_se_earnings_cents');
  assert.equal(d2025.schedule_se_reference_screen, true);
  assert.deepEqual(d2025.schedule_se_triggers, ['NET_SE_EARNINGS_THRESHOLD', 'CHURCH_EMPLOYEE_THRESHOLD']);
  assert.deepEqual(d2025.threshold_reasons, d2025.schedule_se_triggers);
  assert.deepEqual(d2025.unresolved_inputs, []);
  assert.equal(d2025.total_income_cents, 59900);
  const d2026 = evidenced({ ...values, schedule_se_line_4c_cents: 0, church_employee_income_cents: 0 }, 2026).structured_data;
  assert.equal(d2026.schedule_se_reference_input, null);
  assert.equal(d2026.schedule_se_reference_screen, null);
  assert.deepEqual(d2026.schedule_se_triggers, []);
  assert.deepEqual(d2026.unresolved_inputs, ['SCHEDULE_SE_YEAR_RULES']);
  for (const d of [d2025, d2026]) {
    assert.equal(d.schedule_se_required, null);
    assert.equal(d.schedule_se_reference_only, true);
    assert.equal(d.filing_authorized, false);
    assert.equal(d.return_use, 'BLOCKED');
  }
  assert.equal(evidenced({ ...values, church_employee_income_cents: 0 }, 2026).structured_data.schedule_se_reference_screen, null);
  assert.equal(evidenced({ ...values, net_se_earnings_cents: undefined, schedule_se_line_4c_cents: 90000,
    church_employee_income_cents: 0 }, 2025).structured_data.schedule_se_reference_screen, null);
});

test('A21 unsupported years retain reported amounts without applying year-specific thresholds', () => {
  const r = evidenced({ ...values, schedule_se_line_4c_cents: 90000 }, 2027);
  const d = r.structured_data;
  assert.equal(d.schedule_se_year_supported, false);
  assert.equal(d.schedule_se_reference_input, null);
  assert.equal(d.schedule_se_reference_screen, null);
  assert.equal(d.schedule_se_required, null);
  assert.deepEqual(d.threshold_reasons, []);
  assert.deepEqual(d.unresolved_inputs, ['SCHEDULE_SE_YEAR_RULES']);
  assert.ok((d.review_checklist as string[]).includes('VERIFY_SCHEDULE_SE_YEAR_RULES'));
});

test('A21 binds individually cited amounts to exact authorized document record, version and source hash', () => {
  const r = evidenced({ ...values, income_fact_evidence: definedLinks, filing_authorized: true,
    facts_verified: true, rule_set_approved: true, position_approved: true });
  const d = r.structured_data;
  assert.deepEqual(d.fact_evidence, Object.entries(definedLinks).map(([field, refs]) => {
    const unique = [...new Set(refs)];
    return { field, evidence_source_ids: unique, evidence_pins: docs.filter(doc => unique.includes(doc.source_id)) };
  }));
  assert.deepEqual(d.facts_without_evidence, []);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['income', 'reported', 'screen']);
  assert.deepEqual(r.findings.find(f => f.code === 'INDIVIDUAL_SUBTOTAL_MISMATCH')?.evidence_source_ids, ['income', 'reported']);
  assert.equal(d.subtotal_difference_cents, -1);
  for (const flag of ['filing_authorized', 'facts_verified', 'rule_set_approved', 'position_approved']) assert.equal(d[flag], false);
  assert.equal(r.status, 'REVIEW_REQUIRED');
});

test('A21 distinguishes zero, missing and selected-but-uncited input evidence', () => {
  const r = evidenced({ w2_wages_cents: 0, investment_income_cents: -10, net_se_earnings_cents: 0,
    church_employee_income_cents: 0, reported_income_subtotal_cents: -10,
    income_fact_evidence: { w2_wages_cents: ['income'] } });
  const d = r.structured_data;
  assert.equal(d.w2_wages_cents, 0);
  assert.equal(d.schedule_c_net_cents, null);
  assert.equal(d.income_inputs_complete, false);
  assert.equal(d.total_income_cents, -10);
  assert.equal(d.subtotal_difference_cents, null);
  assert.equal(d.subtotal_reconciliation_status, 'INCOMPLETE_INPUTS');
  assert.deepEqual(d.unresolved_inputs, ['schedule_c_net_cents']);
  assert.deepEqual(d.facts_without_evidence, ['investment_income_cents', 'net_se_earnings_cents',
    'church_employee_income_cents', 'reported_income_subtotal_cents']);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['income']);
  assert.equal(evidenced({ w2_wages_cents: 0, schedule_c_net_cents: 0, investment_income_cents: 0 }).structured_data.subtotal_reconciliation_status, 'NOT_REPORTED');
});

test('A21 rejects malformed, foreign, sparse, oversized or unclaimed amount evidence and all unsafe amounts', () => {
  for (const income_fact_evidence of [null, [], new Map(), 'income', { unknown: ['income'] },
    { schedule_se_line_4c_cents: ['screen'] }, { w2_wages_cents: ['foreign'] },
    { w2_wages_cents: Array(1) }, { w2_wages_cents: 'income' }, { w2_wages_cents: [null] },
    { w2_wages_cents: Array(51).fill('income') }]) {
    assert.throws(() => evidenced({ ...values, income_fact_evidence }), /INVALID_FACT_EVIDENCE/);
  }
  for (const key of Object.keys(values)) {
    for (const value of [null, '0', 1.5, Number.MAX_SAFE_INTEGER + 1]) {
      assert.throws(() => evidenced({ ...values, [key]: value }), /INVALID_CENTS/);
    }
  }
  assert.throws(() => evidenced({ ...values, church_employee_income_cents: -1 }), /INVALID_CENTS/);
});

test('A21 sums exact cents once even when an intermediate number would overflow, and rejects unsafe final values', () => {
  const max = Number.MAX_SAFE_INTEGER;
  const r = evidenced({ w2_wages_cents: max, schedule_c_net_cents: max, investment_income_cents: -max,
    reported_income_subtotal_cents: max });
  assert.equal(r.structured_data.total_income_cents, max);
  assert.equal(r.structured_data.subtotal_difference_cents, 0);
  assert.throws(() => evidenced({ ...values, w2_wages_cents: max }), /INCOME_OVERFLOW/);
  assert.throws(() => evidenced({ ...values, reported_income_subtotal_cents: -max }), /DIFFERENCE_OVERFLOW/);
});

const payload = { ...values, income_fact_evidence: Object.fromEntries(Object.keys(values).map(f => [f, [DOC_1]])) };
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'ACKNOWLEDGE') => ({
  request_id: 'a21-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic individual income review, not approval of tax rules or filing.',
});

test('A21 canonical dispatcher persists addressed evidence and disallows legacy proposal approval', async () => {
  const spec = getWorkforceAgentSpec('A21');
  for (const field of ['net_se_earnings_cents', 'reported_income_subtotal_cents', 'income_fact_evidence']) assert.ok(spec.authorized_inputs.includes(field));
  assert.deepEqual(spec.permitted_decisions, ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1, DOC_2] }));
  const pinned = adv.evidence_pins.filter(pin => pin.source_id === DOC_1);
  const facts = adv.structured_data.fact_evidence as unknown as { evidence_pins: unknown[] }[];
  assert.equal(facts.length, 6);
  for (const f of facts) assert.deepEqual(f.evidence_pins, pinned);
  assert.deepEqual(adv.findings[0].evidence_source_ids, [DOC_1]);
  assert.equal(adv.human_review_required, true);
  assert.equal(adv.authoritative_mutation, false);
  assert.equal(adv.external_submission_allowed, false);
  assert.deepEqual(await h.store.getAdvisory(adv.scope.tenant_id, adv.advisory_id), adv);
  assert.equal(await h.store.getAdvisory('foreign-tenant', adv.advisory_id), null);
  const legacy = { ...adv, permitted_decisions: ['APPROVE_PROPOSAL', ...adv.permitted_decisions] as WorkforceAdvisoryOutput['permitted_decisions'] };
  h.store.advisories.set(adv.advisory_id, legacy);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(legacy, 'APPROVE_PROPOSAL')), /DECISION_NOT_PERMITTED/);
  assert.equal(h.store.decisions.size, 0);
  h.store.advisories.set(adv.advisory_id, adv);
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(adv));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, adv.evidence_pins);
  assert.equal(adv.structured_data.position_approved, false);
});

test('A21 dispatcher enforces tenant, assignment, selection, failed retry, replay and current evidence decision', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A21'));
  const input = h.input({ payload, evidence_source_ids: [DOC_1], idempotency_key: 'a21-reference' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  const invalid = { ...input, payload: { ...payload, income_fact_evidence: { w2_wages_cents: [DOC_2] } } };
  await assert.rejects(h.dispatcher.executeAgent('executor', invalid), /INVALID_FACT_EVIDENCE/);
  await assert.rejects(h.dispatcher.executeAgent('executor', invalid), /PREVIOUS_ATTEMPT_FAILED/);
  const corrected = { ...input, idempotency_key: 'a21-corrected' };
  const adv = await h.dispatcher.executeAgent('executor', corrected);
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).advisory_id, adv.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const current = await h.dispatcher.executeAgent('executor', { ...corrected, idempotency_key: 'a21-current' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(current, 'RETURN_FOR_CORRECTION'));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, current.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(current)), /CONCURRENT_DECISION_CONFLICT/);
});
