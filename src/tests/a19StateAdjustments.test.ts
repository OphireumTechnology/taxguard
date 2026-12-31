import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA19StateTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>) => runA19StateTax(
  { scope: { tax_year: 2026 }, evidence: [{ source_id: 'doc' }] } as unknown as Parameters<typeof runA19StateTax>[0],
  { resident_state: ' ca ', income_source_states: ['CA', ' ny ', 'NY'], ...fields },
);
const row = { adjustment_id: 'a', state: 'NY', kind: 'ADDITION', amount_cents: 50, source_id: 'doc' };

test('A19 groups signed adjustments and deduplicates jurisdictions', () => {
  const result = run({ state_adjustments: [row, { ...row, adjustment_id: 'b', kind: 'SUBTRACTION', amount_cents: 80 }] });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.deepEqual(data.non_resident_states, ['NY']);
  assert.equal(data.checklist[1].net_adjustment_cents, -30);
  assert.equal(data.checklist[0].net_adjustment_cents, 0);
  assert.equal(data.filing_determined, false);
  assert.equal(result.status, 'REVIEW_REQUIRED');
});
test('A19 leaves residency unresolved and rejects invalid jurisdictions', () => {
  const result = run({ resident_state: ' ' });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.non_resident_states, []);
  assert.throws(() => run({ income_source_states: ['ZZ'] }), /INVALID_JURISDICTION/);
});
test('A19 rejects unauthorized evidence, duplicates, unrelated states and overflow', () => {
  assert.throws(() => run({ state_adjustments: [{ ...row, source_id: 'other' }] }), /INVALID_EVIDENCE/);
  assert.throws(() => run({ state_adjustments: [row, row] }), /INVALID_ADJUSTMENT/);
  assert.throws(() => run({ state_adjustments: [{ ...row, state: 'TX' }] }), /INVALID_ADJUSTMENT/);
  assert.throws(() => run({ state_adjustments: [row, { ...row, adjustment_id: 'b', amount_cents: Number.MAX_SAFE_INTEGER }] }), /OVERFLOW/);
});

test('A19 keeps offsetting amounts visible only in the affected jurisdiction', () => {
  const result = run({ state_adjustments: [row, { ...row, adjustment_id: 'b', kind: 'SUBTRACTION' }] });
  const [ca, ny] = JSON.parse(JSON.stringify(result.structured_data.checklist));
  assert.equal(ny.additions_cents, 50);
  assert.equal(ny.subtractions_cents, 50);
  assert.equal(ny.net_adjustment_cents, 0);
  assert.ok(ny.review_items.includes('RECONCILE_OFFSETTING_ADJUSTMENTS'));
  assert.equal(ca.additions_cents, 0);
  assert.ok(!ca.review_items.includes('RECONCILE_OFFSETTING_ADJUSTMENTS'));
});

test('A19 rejects gross overflow even when an offset keeps the net safe', () => {
  assert.throws(() => run({ state_adjustments: [
    row, { ...row, adjustment_id: 'b', kind: 'SUBTRACTION' },
    { ...row, adjustment_id: 'c', amount_cents: Number.MAX_SAFE_INTEGER },
  ] }), /STATE_ADJUSTMENT_OVERFLOW/);
});


const doc = (source_id: string, document_version: number) => ({
  source_id, document_record_id: 'record-' + source_id, document_version, source_hash: 'hash-' + source_id,
});
const docs = [doc('home', 2), doc('ny', 3), doc('unused', 1)];
const evidenced = (fields: Record<string, unknown>) => runA19StateTax(
  { scope: { tax_year: 2025 }, evidence: docs } as unknown as Parameters<typeof runA19StateTax>[0],
  { resident_state: 'CA', income_source_states: ['CA', 'NY'], ...fields },
);
const facts = [
  { state: 'ca', residency_source_ids: ['home', 'home'], income_source_ids: ['home'] },
  { state: 'NY', income_source_ids: ['ny'] },
];

test('A19 binds jurisdiction-specific case fact evidence, preserving adjustment pins', () => {
  const r = evidenced({ jurisdiction_evidence: facts, state_adjustments: [{ ...row, source_id: 'ny' }],
    state_rules_verified: true, facts_verified: true, position_approved: true });
  const data = JSON.parse(JSON.stringify(r.structured_data));
  assert.equal(r.status, 'REVIEW_REQUIRED');
  assert.deepEqual(data.jurisdiction_evidence, [
    { state: 'CA', residency_source_ids: ['home'], residency_evidence_pins: [docs[0]],
      income_source_ids: ['home'], income_evidence_pins: [docs[0]], adjustment_source_ids: [],
      adjustment_evidence_pins: [], missing_evidence: [] },
    { state: 'NY', residency_source_ids: [], residency_evidence_pins: [],
      income_source_ids: ['ny'], income_evidence_pins: [docs[1]], adjustment_source_ids: ['ny'],
      adjustment_evidence_pins: [docs[1]], missing_evidence: [] },
  ]);
  assert.deepEqual(data.proposals[0].evidence_pins, [docs[1]]);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['home', 'ny']);
  assert.deepEqual(data.review_gaps, ['APPROVED_STATE_RULE_SET_REQUIRED']);
  for (const flag of ['filing_determined', 'filing_obligation_determined', 'state_rules_verified',
    'facts_verified', 'position_approved']) assert.equal(data[flag], false);
  assert.equal(data.return_use, 'BLOCKED');
});

test('A19 accepts legacy MD56 aggregate inputs with precisely compatible UI projection', () => {
  const r = evidenced({ state_adjustments: [{ state: 'NY', additions_cents: 25, subtractions_cents: 60,
    evidence_source_ids: ['ny'] }], jurisdiction_evidence: facts });
  const data = JSON.parse(JSON.stringify(r.structured_data));
  assert.deepEqual(data.jurisdiction_checks, [
    { state: 'CA', income_source: true, residency: 'RESIDENT',
      review_items: ['VERIFY_RESIDENCY', 'VERIFY_CONFORMITY', 'CHECK_OTHER_STATE_CREDIT'],
      additions_cents: null, subtractions_cents: null, net_adjustment_cents: null },
    { state: 'NY', income_source: true, residency: 'NONRESIDENT_CANDIDATE',
      review_items: ['CHECK_SOURCE_THRESHOLD', 'VERIFY_CONFORMITY'],
      additions_cents: 25, subtractions_cents: 60, net_adjustment_cents: -35 },
  ]);
  assert.equal(data.checklist[0].adjustments_supplied, false);
  assert.equal(data.checklist[1].net_adjustment_cents, -35);
  assert.equal(data.checklist[1].adjustments_supplied, true);
  assert.deepEqual(data.proposals, []);
  assert.deepEqual(data.aggregate_proposals, [{ state: 'NY', additions_cents: 25, subtractions_cents: 60,
    net_adjustment_cents: -35, evidence_source_ids: ['ny'], evidence_pins: [docs[1]] }]);
  assert.deepEqual(data.income_source_states, ['CA', 'NY']);
});

test('A19 distinguishes missing amounts, explicit zero and missing evidence without treating unrelated selection as support', () => {
  const r = evidenced({ income_source_states: undefined, state_adjustments: [
    { state: 'CA', additions_cents: 0, subtractions_cents: 0 },
  ] });
  const data = JSON.parse(JSON.stringify(r.structured_data));
  assert.equal(data.income_sources_supplied, false);
  assert.equal(data.jurisdiction_checks[0].net_adjustment_cents, 0);
  assert.equal(data.checklist[0].adjustments_supplied, true);
  assert.deepEqual(data.jurisdiction_evidence[0].missing_evidence,
    ['RESIDENCY_EVIDENCE_REQUIRED', 'ADJUSTMENT_EVIDENCE_REQUIRED']);
  assert.ok(data.review_gaps.includes('INCOME_SOURCES_NOT_SUPPLIED'));
  assert.deepEqual(r.findings[0].evidence_source_ids, []);
  assert.equal(evidenced({ income_source_states: [] }).structured_data.income_sources_supplied, true);
  assert.equal(evidenced({ income_source_states: [] }).status, 'REVIEW_REQUIRED');
});

test('A19 rejects malformed, foreign, duplicated, unclaimed and sparse jurisdiction evidence', () => {
  for (const jurisdiction_evidence of [null, {}, [null], Array(1), [{ state: 'CA' }],
    [{ state: 'NY', residency_source_ids: ['ny'] }], [{ state: 'TX', income_source_ids: ['ny'] }],
    [{ state: 'CA', income_source_ids: ['foreign'] }], [{ state: 'CA', income_source_ids: Array(1) }],
    [{ state: 'CA', income_source_ids: 'home' }], [{ state: 'CA', income_source_ids: Array(51).fill('home') }],
    [facts[0], facts[0]]]) assert.throws(() => evidenced({ jurisdiction_evidence }), /INVALID_EVIDENCE/);
  assert.throws(() => evidenced({ income_source_states: [], jurisdiction_evidence: [facts[0]] }), /INVALID_EVIDENCE/);
  assert.throws(() => evidenced({ income_source_states: Array(1) }), /INVALID_JURISDICTION/);
});

test('A19 rejects mixed or duplicate formats, invalid aggregates and bounded inputs', () => {
  const aggregate = { state: 'NY', additions_cents: 50, subtractions_cents: 0 };
  const detail = { ...row, source_id: 'ny' };
  for (const state_adjustments of [[aggregate, detail], [detail, aggregate], [aggregate, aggregate],
    [{ ...aggregate, adjustment_id: 'x' }], [{ ...aggregate, additions_cents: '50' }],
    [{ ...aggregate, subtractions_cents: null }], [{ ...aggregate, subtractions_cents: -1 }],
    [{ ...aggregate, additions_cents: Number.MAX_SAFE_INTEGER + 1 }], [null], Array(1),
    [{ ...detail, adjustment_id: 'x'.repeat(161) }]]) {
    assert.throws(() => evidenced({ state_adjustments }), /INVALID_ADJUSTMENT/);
  }
  assert.throws(() => evidenced({ state_adjustments: [{ ...aggregate, evidence_source_ids: ['foreign'] }] }), /INVALID_EVIDENCE/);
  assert.throws(() => evidenced({ state_adjustments: Array(201).fill(detail) }), /INVALID_ADJUSTMENTS/);
  assert.throws(() => evidenced({ income_source_states: Array(201).fill('NY') }), /INVALID_SOURCES/);
  // Disjoint formats are safe because they cannot double-count the same jurisdiction.
  const r = evidenced({ state_adjustments: [{ ...aggregate, state: 'CA' }, detail] });
  const data = JSON.parse(JSON.stringify(r.structured_data));
  assert.deepEqual(data.checklist.map((x: { net_adjustment_cents: number }) => x.net_adjustment_cents), [50, 50]);
});

const payload = { resident_state: 'CA', income_source_states: ['CA', 'NY'],
  jurisdiction_evidence: [{ state: 'CA', residency_source_ids: [DOC_1], income_source_ids: [DOC_1] },
    { state: 'NY', income_source_ids: [DOC_1] }],
  state_adjustments: [{ ...row, source_id: DOC_1 }] };
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'ACKNOWLEDGE') => ({
  request_id: 'a19-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic state review, not approval of filing or a tax position.',
});

test('A19 dispatcher persists fact evidence and refuses approval, including legacy advertised approval', async () => {
  const spec = getWorkforceAgentSpec('A19');
  assert.ok(spec.authorized_inputs.includes('jurisdiction_evidence'));
  assert.deepEqual(spec.permitted_decisions, ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1, DOC_2] }));
  assert.deepEqual(adv.findings[0].evidence_source_ids, [DOC_1]);
  const rows = adv.structured_data.jurisdiction_evidence as unknown as { residency_evidence_pins: unknown[] }[];
  assert.deepEqual(rows[0].residency_evidence_pins, adv.evidence_pins.filter(pin => pin.source_id === DOC_1));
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

test('A19 dispatcher protects tenant assignment, selected evidence, idempotency and current-pin review', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A19'));
  const input = h.input({ payload, evidence_source_ids: [DOC_1], idempotency_key: 'a19-reference' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', { ...input, payload: { ...payload,
    jurisdiction_evidence: [{ state: 'CA', residency_source_ids: [DOC_2] }] } }), /INVALID_EVIDENCE/);
  const corrected = { ...input, idempotency_key: 'a19-corrected' };
  const adv = await h.dispatcher.executeAgent('executor', corrected);
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).advisory_id, adv.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const current = await h.dispatcher.executeAgent('executor', { ...corrected, idempotency_key: 'a19-current' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(current, 'RETURN_FOR_CORRECTION'));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, current.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(current)), /CONCURRENT_DECISION_CONFLICT/);
});
