import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA22Deduction } from '../server/ai/workforce/batches/batch3TaxPreparation';

const doc = (source_id: string, document_version: number) => ({
  source_id, document_record_id: 'record-' + source_id, document_version,
  source_hash: 'hash-' + source_id,
});
const docs = [doc('tax', 2), doc('income', 3), doc('debt', 4), doc('unused', 1)];
const run = (year: number, fields: Record<string, unknown>) => runA22Deduction(
  { scope: { tax_year: year }, evidence: docs } as unknown as Parameters<typeof runA22Deduction>[0],
  fields,
);
const base = { filing_status: 'SINGLE', state_local_tax_paid_cents: 5000000, mortgage_interest_cents: 100,
  charitable_contributions_cents: 0, salt_magi_cents: 50000000 };
const expenseFields = ['state_local_tax_paid_cents', 'mortgage_interest_cents', 'charitable_contributions_cents'] as const;
const links = { filing_status: ['income'], salt_magi_cents: ['income'], state_local_tax_paid_cents: ['tax', 'tax'],
  mortgage_interest_cents: ['debt'], charitable_contributions_cents: ['debt'] };
const data = (r: ReturnType<typeof runA22Deduction>) => JSON.parse(JSON.stringify(r.structured_data));

test('A22 preserves the published MD57 2024/2025 reference limits and exact phaseout examples', () => {
  const examples = [
    ['SINGLE', 50000000, 4000000], ['MFJ', 55000000, 2500000], ['HOH', 65000000, 1000000],
    ['MFS', 25000000, 2000000], ['MFS', 30000000, 1250000], ['MFS', 40000000, 500000],
  ] as const;
  for (const [filing_status, salt_magi_cents, candidate] of examples) {
    const r = run(2025, { ...base, filing_status, salt_magi_cents });
    assert.equal(r.status, 'REVIEW_REQUIRED');
    assert.equal(r.structured_data.allowable_salt_cents, candidate);
    assert.equal(r.structured_data.total_itemized_cents, candidate + 100);
    assert.equal(r.structured_data.salt_excluded_cents, 5000000 - candidate);
    assert.ok((r.structured_data.issues as string[]).includes('SUBSTANTIATION_MISSING'));
  }
  assert.equal(run(2024, { ...base, salt_magi_cents: undefined }).structured_data.salt_cap_cents, 1000000);
  assert.equal(run(2024, { ...base, filing_status: 'MFS' }).structured_data.salt_cap_cents, 500000);
});

test('A22 preserves the low-expense missing-MAGI candidate only in the existing reference year', () => {
  const below = run(2025, { ...base, state_local_tax_paid_cents: 1000000, salt_magi_cents: undefined }).structured_data;
  assert.equal(below.salt_cap_cents, null);
  assert.equal(below.allowable_salt_cents, 1000000);
  assert.equal(below.total_itemized_cents, 1000100);
  assert.ok((below.issues as string[]).includes('SALT_MAGI_NOT_SUPPLIED'));
  const above = run(2025, { ...base, salt_magi_cents: undefined }).structured_data;
  assert.equal(above.total_itemized_cents, null);
  assert.ok((above.issues as string[]).includes('SALT_MAGI_REQUIRED'));
});

test('A22 withholds SALT reference values for unsupported years rather than importing unapproved rules', () => {
  for (const year of [2026, 2027, 2023]) {
    const d = run(year, base).structured_data;
    assert.equal(d.salt_cap_cents, null);
    assert.equal(d.allowable_salt_cents, null);
    assert.equal(d.total_itemized_cents, null);
    assert.equal(d.salt_reference_year_supported, false);
    assert.equal(d.candidate_amounts_complete, false);
    assert.equal(d.unlinked_candidate_subtotal_cents, 100);
    assert.ok((d.issues as string[]).includes('SALT_YEAR_RULES_REQUIRED'));
    assert.equal(d.return_use, 'BLOCKED');
  }
});

test('A22 reconciles the legacy MAGI alias without accepting conflicting amounts or duplicated evidence keys', () => {
  const d = data(run(2025, { ...base, salt_magi_cents: undefined, modified_agi_cents: 50000000,
    deduction_evidence: { modified_agi_cents: 'income', state_local_tax_paid_cents: 'tax' } }));
  assert.equal(d.salt_magi_cents, 50000000);
  assert.equal(d.salt_cap_cents, 4000000);
  assert.deepEqual(d.fact_evidence.find((f: { field: string }) => f.field === 'salt_magi_cents').evidence_pins, [docs[1]]);
  assert.equal(run(2025, { ...base, modified_agi_cents: 50000000 }).structured_data.salt_cap_cents, 4000000);
  assert.throws(() => run(2025, { ...base, modified_agi_cents: 49999999 }), /CONFLICTING_MAGI/);
  assert.throws(() => run(2025, { ...base, deduction_evidence: { salt_magi_cents: 'income', modified_agi_cents: 'income' } }), /INVALID_EVIDENCE/);
});

test('A22 binds cited expense and eligibility-input facts to exact evidence pins and never verifies eligibility', () => {
  const r = run(2025, { ...base, deduction_evidence: links, eligibility_verified: true, filing_authorized: true,
    facts_verified: true, rule_set_approved: true, position_approved: true });
  const d = data(r);
  assert.deepEqual(d.fact_evidence, Object.entries(links).map(([field, ids]) => {
    const unique = [...new Set(ids)];
    return { field, evidence_source_ids: unique, evidence_pins: docs.filter(doc => unique.includes(doc.source_id)) };
  }));
  assert.deepEqual(d.facts_without_evidence, []);
  assert.deepEqual(d.missing_facts, []);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['debt', 'income', 'tax']);
  assert.deepEqual(d.candidates[0].evidence_pins, [docs[0]]);
  assert.deepEqual(d.candidates[0].review_reasons, ['SALT_CAP_APPLIED', 'APPROVED_ELIGIBILITY_RULE_REQUIRED']);
  assert.equal(d.candidates[0].excluded_by_cap_cents, 1000000);
  assert.ok(d.candidates[1].review_reasons.includes('VERIFY_QUALIFYING_DEBT'));
  assert.equal(d.linked_candidate_subtotal_cents, 4000100);
  assert.equal(d.unlinked_candidate_subtotal_cents, 0);
  assert.equal(d.candidate_amounts_complete, true);
  for (const flag of ['facts_verified', 'rule_set_approved', 'position_approved', 'eligibility_verified', 'filing_authorized']) assert.equal(d[flag], false);
  assert.equal(d.return_use, 'BLOCKED');
  assert.equal(d.reference_only, true);
});

test('A22 selected-but-uncited records, explicit zero and absent amounts remain distinct', () => {
  const r = run(2024, { filing_status: 'SINGLE', state_local_tax_paid_cents: 5000000, mortgage_interest_cents: 0,
    deduction_evidence: { mortgage_interest_cents: 'debt' } });
  const d = data(r);
  assert.equal(d.mortgage_interest_cents, 0);
  assert.equal(d.charitable_contributions_cents, null);
  assert.equal(d.total_itemized_cents, null);
  assert.equal(d.candidate_amounts_complete, false);
  assert.equal(d.linked_candidate_subtotal_cents, 0);
  assert.equal(d.unlinked_candidate_subtotal_cents, 1000000);
  assert.deepEqual(d.missing_facts, ['charitable_contributions_cents']);
  assert.deepEqual(d.facts_without_evidence, ['filing_status', 'state_local_tax_paid_cents']);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['debt']);
  assert.deepEqual(d.candidates.map((c: { field: string }) => c.field), [...expenseFields]);
  assert.equal(d.candidates[2].paid_cents, null);
  assert.ok(d.candidates[2].review_reasons.includes('CHARITABLE_AMOUNT_MISSING'));
  assert.ok(d.candidates[0].review_reasons.includes('MISSING_EVIDENCE'));
});

test('A22 supports multiple distinct supporting documents, without duplicated evidence or candidate totals', () => {
  const r = run(2025, { ...base, charitable_contributions_cents: 200,
    deduction_evidence: { state_local_tax_paid_cents: ['tax', 'income', 'tax'], charitable_contributions_cents: [] } });
  const d = data(r);
  assert.deepEqual(d.candidates[0].evidence_source_ids, ['income', 'tax']);
  assert.deepEqual(d.candidates[0].evidence_pins, [docs[1], docs[0]]);
  assert.equal(d.candidates[0].source_id, null);
  assert.equal(d.candidates[0].candidate_cents, 4000000);
  assert.equal(d.linked_candidate_subtotal_cents, 4000000);
  assert.equal(d.unlinked_candidate_subtotal_cents, 300);
  assert.equal(d.total_itemized_cents, 4000300);
  assert.ok(d.candidates[2].review_reasons.includes('VERIFY_GIFT_LIMITS_AND_RECEIPTS'));
});

test('A22 refuses malformed, foreign, sparse, unclaimed and oversized evidence', () => {
  for (const deduction_evidence of [null, [], new Map(), 'tax', { unknown: 'tax' },
    { state_local_tax_paid_cents: 'foreign' }, { state_local_tax_paid_cents: [null] },
    { state_local_tax_paid_cents: Array(1) }, { state_local_tax_paid_cents: Array(51).fill('tax') }]) {
    assert.throws(() => run(2025, { ...base, deduction_evidence }), /INVALID_EVIDENCE/);
  }
  assert.throws(() => run(2025, { ...base, mortgage_interest_cents: undefined, deduction_evidence: { mortgage_interest_cents: 'debt' } }), /INVALID_EVIDENCE/);
  assert.throws(() => run(2025, { ...base, filing_status: 'UNKNOWN', deduction_evidence: { filing_status: 'income' } }), /INVALID_EVIDENCE/);
});

test('A22 validates monetary cents, filing status, signed MAGI and partial subtotal overflow', () => {
  for (const field of expenseFields) for (const value of [-1, 0.1, '100', null, Number.MAX_SAFE_INTEGER + 1]) {
    assert.throws(() => run(2025, { ...base, [field]: value }), /INVALID_AMOUNT/);
  }
  for (const value of ['0', null, 1.2, Number.MIN_SAFE_INTEGER - 1]) {
    assert.throws(() => run(2025, { ...base, salt_magi_cents: value }), /INVALID_AMOUNT/);
  }
  assert.equal(run(2025, { ...base, salt_magi_cents: Number.MIN_SAFE_INTEGER }).structured_data.salt_cap_cents, 4000000);
  for (const filing_status of [null, 42, 'invalid status', 'x'.repeat(41)]) {
    assert.throws(() => run(2025, { ...base, filing_status }), /INVALID_FILING_STATUS/);
  }
  assert.equal(run(2025, { ...base, filing_status: 'UNKNOWN' }).structured_data.allowable_salt_cents, null);
  assert.throws(() => run(2025, { ...base, state_local_tax_paid_cents: 1,
    mortgage_interest_cents: Number.MAX_SAFE_INTEGER }), /INVALID_AMOUNT/);
  assert.throws(() => run(2026, { ...base, mortgage_interest_cents: Number.MAX_SAFE_INTEGER,
    charitable_contributions_cents: 1 }), /INVALID_AMOUNT/);
});

const payload = { ...base, deduction_evidence: Object.fromEntries(Object.keys(base).map(field => [field, [DOC_1]])) };
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'ACKNOWLEDGE') => ({
  request_id: 'a22-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic deduction review, not approval of eligibility or filing.',
});

test('A22 canonical dispatcher records scoped evidence and refuses legacy advertised proposal approval', async () => {
  const spec = getWorkforceAgentSpec('A22');
  for (const field of ['salt_magi_cents', 'modified_agi_cents', 'deduction_evidence']) assert.ok(spec.authorized_inputs.includes(field));
  assert.deepEqual(spec.permitted_decisions, ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1, DOC_2] }));
  const pinned = adv.evidence_pins.filter(pin => pin.source_id === DOC_1);
  const factRows = adv.structured_data.fact_evidence as unknown as { evidence_pins: unknown[] }[];
  assert.equal(factRows.length, 5);
  for (const f of factRows) assert.deepEqual(f.evidence_pins, pinned);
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

test('A22 dispatcher enforces tenant, assignment, source selection, retries, replay and stale review', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A22'));
  const input = h.input({ payload, evidence_source_ids: [DOC_1], idempotency_key: 'a22-reference' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  const invalid = { ...input, payload: { ...payload, deduction_evidence: { state_local_tax_paid_cents: [DOC_2] } } };
  await assert.rejects(h.dispatcher.executeAgent('executor', invalid), /INVALID_EVIDENCE/);
  await assert.rejects(h.dispatcher.executeAgent('executor', invalid), /PREVIOUS_ATTEMPT_FAILED/);
  const corrected = { ...input, idempotency_key: 'a22-corrected' };
  const adv = await h.dispatcher.executeAgent('executor', corrected);
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).advisory_id, adv.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const current = await h.dispatcher.executeAgent('executor', { ...corrected, idempotency_key: 'a22-current' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(current, 'RETURN_FOR_CORRECTION'));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, current.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(current)), /CONCURRENT_DECISION_CONFLICT/);
});
