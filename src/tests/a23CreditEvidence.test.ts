import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA23Credit } from '../server/ai/workforce/batches/batch3TaxPreparation';

const doc = (source_id: string, document_version: number) => ({
  source_id, document_record_id: 'record-' + source_id, document_version, source_hash: 'hash-' + source_id,
});
const docs = [doc('dependents', 2), doc('income', 3), doc('calc', 4), doc('carry', 5)];
const run = (year: number, fields: Record<string, unknown>) => runA23Credit(
  { scope: { tax_year: year }, evidence: docs } as unknown as Parameters<typeof runA23Credit>[0], fields,
);
const data = (year: number, fields: Record<string, unknown>) => JSON.parse(JSON.stringify(run(year, fields).structured_data));
const base = { qualifying_children_under_17: 1, other_qualifying_dependents: 1, filing_status: 'MFJ', credit_magi_cents: 40000001 };
const links = { filing_status: ['income'], credit_magi_cents: ['income'],
  qualifying_children_under_17: ['dependents', 'dependents'], other_qualifying_dependents: ['dependents'] };

test('A23 preserves MD57 rates, filing-status thresholds, increment rounding and combined credit basis', () => {
  for (const [year, filing_status, credit_magi_cents, expected, reduction] of [
    [2024, 'MFJ', 40000000, 250000, 0], [2025, 'MFJ', 40000000, 270000, 0],
    [2025, 'MFJ', 40000001, 265000, 5000], [2025, 'MFJ', 40100000, 265000, 5000],
    [2025, 'MFJ', 40100001, 260000, 10000], [2025, 'HOH', 20000001, 265000, 5000],
    [2025, 'SINGLE', Number.MIN_SAFE_INTEGER, 270000, 0], [2025, 'MFS', Number.MAX_SAFE_INTEGER, 0, 270000],
  ] as const) {
    const d = data(year, { ...base, filing_status, credit_magi_cents });
    assert.equal(d.combined_candidate_cents, expected);
    assert.equal(d.phaseout_reduction_cents, reduction);
    assert.equal(d.advisory_ctc_cents, null);
    assert.equal(d.reference_calculation.algorithm, 'A23_SCHEDULE_8812_PART_I_REFERENCE_V1');
    assert.equal(d.reference_calculation.before_liability_limits, true);
    assert.equal(d.return_use, 'BLOCKED');
  }
});

test('A23 unsupported tax years withhold every reference credit rate and candidate', () => {
  for (const year of [2023, 2026, 2027]) {
    const d = data(year, base);
    assert.equal(d.gross_credit_cents, null);
    assert.equal(d.combined_candidate_cents, null);
    assert.equal(d.reference_calculation.child_rate_cents, null);
    assert.equal(d.reference_calculation.other_dependent_rate_cents, null);
    assert.ok(d.issues.includes('CREDIT_YEAR_RULES_REQUIRED'));
  }
});

test('A23 accepts explicit legacy MAGI only and never substitutes generic AGI', () => {
  const legacy = data(2025, { ...base, credit_magi_cents: undefined, modified_agi_cents: 40000001,
    credit_evidence: { modified_agi_cents: 'income' } });
  assert.equal(legacy.combined_candidate_cents, 265000);
  assert.deepEqual(legacy.fact_evidence.find((f: { field: string }) => f.field === 'credit_magi_cents').evidence_pins, [docs[1]]);
  assert.equal(data(2025, { ...base, modified_agi_cents: 40000001 }).combined_candidate_cents, 265000);
  assert.throws(() => run(2025, { ...base, modified_agi_cents: 40000000 }), /CREDIT_CONFLICTING_MAGI/);
  assert.throws(() => run(2025, { ...base, credit_evidence: { modified_agi_cents: 'income', credit_magi_cents: 'income' } }), /CREDIT_INVALID_EVIDENCE/);
  const missing = data(2025, { ...base, credit_magi_cents: undefined, agi_cents: 0 });
  assert.equal(missing.combined_candidate_cents, null);
  assert.ok(missing.missing_facts.includes('credit_magi_cents'));
});

test('A23 distinguishes explicit zero dependents and missing counts without asserting due diligence is complete', () => {
  const d = data(2025, { ...base, qualifying_children_under_17: 0, other_qualifying_dependents: 0, credit_magi_cents: 0 });
  assert.equal(d.combined_candidate_cents, 0);
  assert.equal(d.advisory_ctc_cents, 0);
  assert.equal(d.form_8867_due_diligence_required, false);
  assert.deepEqual(d.missing_facts, []);
  const missing = data(2025, { ...base, other_qualifying_dependents: undefined });
  assert.equal(missing.combined_candidate_cents, null);
  assert.equal(missing.form_8867_due_diligence_required, true);
  assert.deepEqual(missing.missing_facts, ['other_qualifying_dependents']);
});

test('A23 pins explicitly linked facts and separates selected-only evidence from substantiation', () => {
  const r = run(2025, { ...base, credit_evidence: links, eligibility_verified: true, facts_verified: true,
    rule_set_approved: true, position_approved: true, filing_authorized: true });
  const d = JSON.parse(JSON.stringify(r.structured_data));
  assert.deepEqual(d.fact_evidence, [
    { field: 'filing_status', evidence_source_ids: ['income'], evidence_pins: [docs[1]] },
    { field: 'credit_magi_cents', evidence_source_ids: ['income'], evidence_pins: [docs[1]] },
    { field: 'qualifying_children_under_17', evidence_source_ids: ['dependents'], evidence_pins: [docs[0]] },
    { field: 'other_qualifying_dependents', evidence_source_ids: ['dependents'], evidence_pins: [docs[0]] },
  ]);
  assert.deepEqual(d.facts_without_evidence, []);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['dependents', 'income']);
  for (const flag of ['facts_verified', 'rule_set_approved', 'position_approved', 'eligibility_verified', 'filing_authorized', 'engine_execution_verified'])
    assert.equal(d[flag], false);
  assert.equal(d.return_use, 'BLOCKED');
  const uncited = data(2025, base);
  assert.equal(uncited.facts_without_evidence.length, 4);
  assert.ok(uncited.review_blockers.includes('CREDIT_FACT_EVIDENCE_REQUIRED'));
  assert.ok(uncited.review_blockers.includes('APPROVED_CREDIT_RULE_SET_REQUIRED'));
  assert.deepEqual(run(2025, base).findings[0].evidence_source_ids, []);
});

test('A23 records carryover evidence without applying an unapproved or unrelated carryover', () => {
  const d = data(2025, { ...base, reported_carryover_cents: 50000, credit_evidence: { reported_carryover_cents: 'carry' } });
  assert.equal(d.combined_candidate_cents, 265000);
  assert.equal(d.reported_carryover_cents, 50000);
  assert.equal(d.carryover_applied_cents, 0);
  assert.equal(d.carryover_treatment_verified, false);
  assert.ok(d.review_blockers.includes('CARRYOVER_TREATMENT_UNVERIFIED'));
  assert.deepEqual(d.fact_evidence.find((f: { field: string }) => f.field === 'reported_carryover_cents').evidence_pins, [docs[3]]);
  assert.equal(data(2025, base).reported_carryover_cents, null);
  assert.equal(data(2025, { ...base, reported_carryover_cents: 0 }).reported_carryover_cents, 0);
});

test('A23 compares only like-for-like pre-liability references and pins the reported engine artifact', () => {
  const match = data(2025, { ...base, engine_source_id: 'calc', engine_pre_limit_combined_cents: 265000 });
  assert.equal(match.reconciliation, 'MATCH');
  assert.equal(match.screening_minus_engine_cents, 0);
  assert.deepEqual(match.engine_reference.evidence_pin, docs[2]);
  assert.equal(match.engine_reference.basis, 'COMBINED_PRE_LIABILITY');
  assert.equal(match.engine_execution_verified, false);
  const mismatch = data(2025, { ...base, engine_source_id: 'calc', engine_pre_limit_combined_cents: 270000 });
  assert.equal(mismatch.screening_minus_engine_cents, -5000);
  assert.equal(mismatch.reconciliation, 'MISMATCH');
  assert.ok(mismatch.review_blockers.includes('ENGINE_REFERENCE_MISMATCH'));
  const mixed = data(2025, { ...base, engine_source_id: 'calc', engine_pre_limit_ctc_cents: 215000 });
  assert.equal(mixed.reconciliation, 'UNRESOLVED');
  assert.equal(mixed.screening_minus_engine_cents, null);
  const child = data(2025, { ...base, other_qualifying_dependents: 0, engine_source_id: 'calc', engine_pre_limit_ctc_cents: 215000 });
  assert.equal(child.reconciliation, 'MATCH');
  assert.equal(child.advisory_ctc_cents, 215000);
  assert.equal(data(2026, { ...base, engine_source_id: 'calc', engine_pre_limit_combined_cents: 265000 }).reconciliation, 'UNRESOLVED');
});

test('A23 rejects ambiguous, foreign, malformed and missing engine references', () => {
  for (const x of [{ engine_source_id: 'foreign', engine_pre_limit_combined_cents: 0 },
    { engine_pre_limit_combined_cents: 0 }, { engine_source_id: 'calc' },
    { engine_source_id: 'calc', engine_pre_limit_combined_cents: 0, engine_pre_limit_ctc_cents: 0 },
    { engine_source_id: 'calc', engine_pre_limit_ctc_cents: -1 },
    { engine_source_id: 'calc', engine_pre_limit_ctc_cents: '0' }]) {
    assert.throws(() => run(2025, { ...base, ...x }), /CREDIT_INVALID_(ENGINE_SOURCE|ENGINE_AMOUNT|INPUT)/);
  }
});

test('A23 rejects malformed, foreign, sparse, unclaimed and oversized evidence links', () => {
  for (const credit_evidence of [null, [], new Map(), 'income', { unknown: 'income' },
    { credit_magi_cents: 'foreign' }, { credit_magi_cents: Array(1) }, { credit_magi_cents: [null] },
    { credit_magi_cents: Array(51).fill('income') }, { reported_carryover_cents: 'carry' }]) {
    assert.throws(() => run(2025, { ...base, credit_evidence }), /CREDIT_INVALID_EVIDENCE/);
  }
  assert.throws(() => run(2025, { ...base, filing_status: 'UNKNOWN', credit_evidence: { filing_status: 'income' } }), /CREDIT_INVALID_EVIDENCE/);
});

test('A23 validates counts, filing status, carryover, signed MAGI and precise overflow', () => {
  for (const field of ['qualifying_children_under_17', 'other_qualifying_dependents', 'reported_carryover_cents'])
    for (const value of [-1, 1.5, '1', null, Number.MAX_SAFE_INTEGER + 1])
      assert.throws(() => run(2025, { ...base, [field]: value }), /CREDIT_INVALID_INPUT/);
  for (const field of ['credit_magi_cents', 'modified_agi_cents'])
    for (const value of [1.5, '0', null, Number.MIN_SAFE_INTEGER - 1])
      assert.throws(() => run(2025, { ...base, [field]: value }), /CREDIT_INVALID_INPUT/);
  for (const filing_status of [null, 42, 'invalid status', 'X'.repeat(41)])
    assert.throws(() => run(2025, { ...base, filing_status }), /CREDIT_INVALID_INPUT/);
  assert.throws(() => run(2025, { ...base, qualifying_children_under_17: Math.floor(Number.MAX_SAFE_INTEGER / 220000),
    other_qualifying_dependents: 2 }), /CREDIT_INVALID_INPUT/);
  const unknown = data(2025, { ...base, filing_status: 'UNKNOWN' });
  assert.equal(unknown.combined_candidate_cents, null);
  assert.ok(unknown.issues.includes('FILING_STATUS_REQUIRED'));
});

const payload = { ...base, credit_evidence: Object.fromEntries(Object.keys(base).map(field => [field, [DOC_1]])),
  engine_source_id: DOC_2, engine_pre_limit_combined_cents: 265000 };
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'ACKNOWLEDGE') => ({
  request_id: 'a23-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic review, not approval of a credit or filing.',
});
test('A23 dispatcher persists selected versioned evidence and rejects legacy proposal approval', async () => {
  const spec = getWorkforceAgentSpec('A23');
  for (const field of ['modified_agi_cents', 'reported_carryover_cents', 'credit_evidence', 'engine_source_id', 'engine_pre_limit_combined_cents'])
    assert.ok(spec.authorized_inputs.includes(field));
  assert.deepEqual(spec.permitted_decisions, ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1, DOC_2] }));
  const factRows = adv.structured_data.fact_evidence as unknown as { evidence_pins: unknown[] }[];
  assert.equal(factRows.length, 4);
  for (const row of factRows) assert.deepEqual(row.evidence_pins, adv.evidence_pins.filter(pin => pin.source_id === DOC_1));
  assert.deepEqual(adv.structured_data.engine_reference, {
    source_id: DOC_2, evidence_pin: adv.evidence_pins.find(pin => pin.source_id === DOC_2), basis: 'COMBINED_PRE_LIABILITY', reported_cents: 265000,
  });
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
});

test('A23 dispatcher isolates tenants, assignments and sources; rejects failed replay and stale/duplicate reviews', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A23'));
  const input = h.input({ payload, evidence_source_ids: [DOC_1], idempotency_key: 'a23-reference' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', input), /CREDIT_INVALID_ENGINE_SOURCE/);
  await assert.rejects(h.dispatcher.executeAgent('executor', input), /PREVIOUS_ATTEMPT_FAILED/);
  const corrected = { ...input, evidence_source_ids: [DOC_1, DOC_2], idempotency_key: 'a23-corrected' };
  const adv = await h.dispatcher.executeAgent('executor', corrected);
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).advisory_id, adv.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_2);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const current = await h.dispatcher.executeAgent('executor', { ...corrected, idempotency_key: 'a23-current' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(current, 'RETURN_FOR_CORRECTION'));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, current.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(current)), /CONCURRENT_DECISION_CONFLICT/);
});
