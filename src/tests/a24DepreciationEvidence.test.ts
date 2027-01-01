import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA24Depreciation } from '../server/ai/workforce/batches/batch3TaxPreparation';
import * as reviewModule from '../ai/depreciationReview';

const doc = (source_id: string, document_version: number) => ({
  source_id, document_record_id: 'record-' + source_id, document_version, source_hash: 'hash-' + source_id,
});
const docs = [doc('asset', 2), doc('elections', 3), doc('calc', 4)];
const base = { cost_basis_cents: 100000, recovery_period_years: 5, placed_in_service: '2025-04-01',
  depreciable_basis_cents: 90005, full_calendar_year: true, half_year_convention: true,
  gds_200_eligible: true, held_at_year_end: true };
const fields = Object.keys(base);
const links = Object.fromEntries(fields.map(field => [field, [field === 'cost_basis_cents' ? 'asset' : 'elections']]));
const run = (year: number, fields: Record<string, unknown>) =>
  runA24Depreciation({ scope: { tax_year: year }, evidence: docs } as unknown as Parameters<typeof runA24Depreciation>[0], fields);
const data = (year: number, fields: Record<string, unknown>) => JSON.parse(JSON.stringify(run(year, fields).structured_data));
const check = (d: Record<string, unknown>, pins: readonly unknown[] = docs) =>
  reviewModule.depreciationProposalApproval(d, 2025, pins);

test('A24 preserves exact MD57 reference alternatives and never authorizes eligibility or election', () => {
  const d = data(2025, { ...base, asset_evidence: links, eligibility_verified: true, election_authorized: true,
    filing_authorized: true, rule_set_approved: true, election_applied: true });
  assert.equal(d.annual_straight_line_cents, 20000);
  assert.deepEqual(d.first_year_options, { straight_line_cents: 9001, declining_balance_200_cents: 18001,
    calculation_reference: 'IRS Pub. 946 (2025), chapter 4, Example 1, first year' });
  assert.equal(d.reference_calculation.algorithm, 'A24_FIRST_YEAR_HY_REFERENCE_V1');
  for (const flag of ['eligibility_verified', 'election_authorized', 'filing_authorized', 'rule_set_approved',
    'position_approved', 'election_applied', 'facts_verified', 'engine_execution_verified']) assert.equal(d[flag], false);
  assert.equal(d.return_use, 'BLOCKED');
  assert.ok(reviewModule.depreciationComparison(d, 2025, docs.length));
  assert.equal(check(d), true);
});

test('A24 withholds first-year options outside the narrow MD57 reference year and assumptions', () => {
  for (const year of [2023, 2024, 2026, 2027]) {
    const d = data(year, base);
    assert.equal(d.first_year_options, null);
    assert.ok(d.issues.includes('OTHER_RULES_REQUIRED'));
    assert.equal(d.reference_calculation.straight_line_divisor, null);
    assert.equal(d.return_use, 'BLOCKED');
  }
  for (const patch of [{ recovery_period_years: 7 }, { placed_in_service: '2024-01-01' }, { held_at_year_end: false },
    { full_calendar_year: false }, { half_year_convention: false }, { gds_200_eligible: false }]) {
    const d = data(2025, { ...base, ...patch });
    assert.equal(d.first_year_options, null);
    assert.equal(check(d), false);
  }
});

test('A24 distinguishes a missing fact from explicit zero/false and retains selected-only provisional projection', () => {
  const noLinks = data(2025, base);
  assert.equal(noLinks.first_year_options.straight_line_cents, 9001);
  assert.ok(reviewModule.depreciationComparison(noLinks, 2025, docs.length));
  assert.deepEqual(noLinks.facts_without_evidence, fields);
  assert.equal(check(noLinks), false);
  const d = data(2025, { ...base, depreciable_basis_cents: 0, held_at_year_end: false });
  assert.equal(d.depreciable_basis_cents, 0);
  assert.equal(d.held_at_year_end, false);
  assert.ok(!d.missing_facts.includes('held_at_year_end'));
  assert.ok(d.issues.includes('CHECK_HELD_AT_YEAR_END'));
  assert.ok(data(2025, { ...base, held_at_year_end: undefined }).missing_facts.includes('held_at_year_end'));
});

test('A24 binds legacy date and convention only if unambiguous and legacy asset ID only to basis', () => {
  const d = data(2025, { ...base, placed_in_service: undefined, placed_in_service_date: '2025-04-01',
    half_year_convention: undefined, convention: 'HY', asset_source_id: 'asset',
    asset_evidence: { placed_in_service_date: 'elections', convention: 'elections' } });
  assert.equal(d.first_year_options.straight_line_cents, 9001);
  assert.deepEqual(d.fact_evidence.find((r: { field: string }) => r.field === 'cost_basis_cents').evidence_pins, [docs[0]]);
  assert.deepEqual(d.fact_evidence.find((r: { field: string }) => r.field === 'placed_in_service').evidence_pins, [docs[1]]);
  assert.ok(d.facts_without_evidence.includes('depreciable_basis_cents'));
  assert.throws(() => run(2025, { ...base, placed_in_service_date: '2025-04-02' }), /CONFLICTING_SERVICE_DATE/);
  assert.throws(() => run(2025, { ...base, convention: 'MQ' }), /CONFLICTING_CONVENTION/);
  assert.throws(() => run(2025, { ...base, asset_source_id: 'asset', asset_evidence: { cost_basis_cents: 'elections' } }), /INVALID_EVIDENCE/);
});

test('A24 checks reported business-use basis with integer rounding and never defaults to 100%', () => {
  assert.equal(data(2025, base).business_use_bps, null);
  assert.equal(data(2025, base).business_basis_cents, null);
  const d = data(2025, { ...base, cost_basis_cents: 100001, depreciable_basis_cents: 50001,
    business_use_bps: 5000, asset_evidence: { ...links, business_use_bps: 'asset' } });
  assert.equal(d.business_basis_cents, 50001);
  assert.equal(d.first_year_options.straight_line_cents, 5000);
  assert.equal(check(d), true);
  assert.throws(() => run(2025, { ...base, business_use_bps: 5000 }), /ADJUSTED_BASIS_EXCEEDS_BUSINESS_USE/);
  for (const business_use_bps of [-1, 10001, 1.5, null, '5000']) assert.throws(() => run(2025, { ...base, business_use_bps }), /INVALID_ASSET_PARAMS/);
  const huge = data(2025, { ...base, cost_basis_cents: Number.MAX_SAFE_INTEGER, depreciable_basis_cents: 0, business_use_bps: 9999 });
  assert.equal(huge.business_basis_cents, Number((BigInt(Number.MAX_SAFE_INTEGER) * 9999n + 5000n) / 10000n));
});

test('A24 requires exact pins on all facts, rejects duplicates and forged persisted evidence', () => {
  const d = data(2025, { ...base, asset_evidence: { ...links, cost_basis_cents: ['asset', 'asset'] } });
  assert.deepEqual(d.fact_evidence[0].evidence_source_ids, ['asset']);
  assert.equal(check(d), true);
  const mutated = (patch: Record<string, unknown>) => ({ ...d, ...patch });
  assert.equal(check(mutated({ fact_evidence: d.fact_evidence.slice(1) })), false);
  assert.equal(check(mutated({ fact_evidence: [...d.fact_evidence.slice(1), d.fact_evidence[1]] })), false);
  assert.equal(check(mutated({ fact_evidence: d.fact_evidence.map((row: any, i: number) =>
    i === 0 ? { ...row, evidence_pins: [{ ...row.evidence_pins[0], source_hash: 'forged' }] } : row) })), false);
  assert.equal(check(d, docs.slice(1)), false);
  assert.equal(check(d, [{ ...docs[0], document_version: 99 }, docs[1], docs[2]]), false);
  assert.equal(check(mutated({ rule_set_approved: true })), false);
  assert.equal(check(mutated({ comparison_review_blockers: [] , first_year_options: { ...d.first_year_options, straight_line_cents: 1 } })), false);
  assert.deepEqual(run(2025, { ...base, asset_evidence: links }).findings[0].evidence_source_ids, ['asset', 'elections']);
});

test('A24 refuses invalid evidence shape, unselected IDs, unclaimed facts and conflicting aliases', () => {
  for (const asset_evidence of [null, [], new Map(), 'asset', { unknown: 'asset' },
    { cost_basis_cents: 'foreign' }, { cost_basis_cents: Array(1) }, { cost_basis_cents: [null] },
    { cost_basis_cents: Array(51).fill('asset') }, { business_use_bps: 'asset' },
    { placed_in_service: 'asset', placed_in_service_date: 'asset' }]) {
    assert.throws(() => run(2025, { ...base, asset_evidence }), /DEPRECIATION_INVALID_EVIDENCE/);
  }
});

test('A24 reconciles reported engine treatment figures without certifying engine execution', () => {
  const payload = { ...base, asset_evidence: links, engine_source_id: 'calc',
    engine_first_year_straight_line_cents: 9001, engine_first_year_declining_balance_200_cents: 18001 };
  const d = data(2025, payload);
  assert.equal(d.reconciliation, 'MATCH');
  assert.deepEqual(d.engine_reference.evidence_pin, docs[2]);
  assert.equal(d.engine_execution_verified, false);
  assert.equal(check(d), true);
  const mismatch = data(2025, { ...payload, engine_first_year_straight_line_cents: 9000 });
  assert.deepEqual(mismatch.screening_minus_engine_cents, { straight_line_cents: 1, declining_balance_200_cents: 0 });
  assert.equal(mismatch.reconciliation, 'MISMATCH');
  assert.equal(check(mismatch), false);
  assert.equal(check({ ...mismatch, reconciliation: 'MATCH', comparison_review_blockers: [],
    screening_minus_engine_cents: { straight_line_cents: 0, declining_balance_200_cents: 0 } }), false);
  assert.equal(data(2026, payload).reconciliation, 'UNRESOLVED');
  for (const patch of [{ engine_source_id: 'foreign' }, { engine_source_id: undefined },
    { engine_first_year_straight_line_cents: undefined }, { engine_first_year_declining_balance_200_cents: -1 }])
    assert.throws(() => run(2025, { ...payload, ...patch }), /INVALID_ENGINE_(SOURCE|AMOUNT)/);
});

const payload = { ...base, asset_evidence: Object.fromEntries(fields.map(field => [field, [DOC_1]])),
  engine_source_id: DOC_2, engine_first_year_straight_line_cents: 9001, engine_first_year_declining_balance_200_cents: 18001 };
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'APPROVE_PROPOSAL') => ({
  request_id: 'a24-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic comparison review only, not an election or filing.',
});
test('A24 dispatcher allows only properly linked independent comparison approval and durable review binding', async () => {
  const spec = getWorkforceAgentSpec('A24');
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1, DOC_2] }));
  assert.ok(adv.permitted_decisions.includes('APPROVE_PROPOSAL'));
  const rows = adv.structured_data.fact_evidence as unknown as { evidence_pins: unknown[] }[];
  assert.equal(rows.length, 8);
  for (const row of rows) assert.deepEqual(row.evidence_pins, adv.evidence_pins.filter(pin => pin.source_id === DOC_1));
  assert.equal(adv.authoritative_mutation, false);
  assert.equal(adv.external_submission_allowed, false);
  assert.equal(adv.structured_data.return_use, 'BLOCKED');
  assert.deepEqual(await h.store.getAdvisory(adv.scope.tenant_id, adv.advisory_id), adv);
  assert.equal(await h.store.getAdvisory('foreign-tenant', adv.advisory_id), null);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  const dec = await h.dispatcher.recordHumanDecision('reviewer', review(adv));
  assert.equal(dec.authoritative_mutation, false);
  assert.deepEqual(dec.bound_evidence_versions, adv.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /CONCURRENT_DECISION_CONFLICT/);
});

test('A24 dispatcher refuses unlinked or legacy advertised approval and allows correction', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A24'));
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload: base, evidence_source_ids: [DOC_1] }));
  assert.ok(!adv.permitted_decisions.includes('APPROVE_PROPOSAL'));
  assert.ok(adv.permitted_decisions.includes('RETURN_FOR_CORRECTION'));
  const legacy = { ...adv, permitted_decisions: ['APPROVE_PROPOSAL', ...adv.permitted_decisions] as WorkforceAdvisoryOutput['permitted_decisions'] };
  h.store.advisories.set(adv.advisory_id, legacy);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(legacy)), /ADVISORY_DECISION_NOT_PERMITTED/);
  assert.equal(h.store.decisions.size, 0);
  h.store.advisories.set(adv.advisory_id, adv);
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer', review(adv, 'RETURN_FOR_CORRECTION'))).authoritative_mutation, false);
});

test('A24 dispatcher rechecks pinned comparison at decision, including corrupted inner pins and engine mismatch', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A24'));
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1, DOC_2] }));
  const rows = adv.structured_data.fact_evidence as any[];
  h.store.advisories.set(adv.advisory_id, { ...adv, structured_data: { ...adv.structured_data,
    fact_evidence: rows.map((r, i) => i ? r : { ...r, evidence_pins: [{ ...r.evidence_pins[0], document_version: 99 }] }) } });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /ADVISORY_DECISION_NOT_PERMITTED/);
  h.store.advisories.set(adv.advisory_id, adv);
  h.reviseEvidence(DOC_2);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const mismatch = await h.dispatcher.executeAgent('executor', h.input({ payload: { ...payload, engine_first_year_straight_line_cents: 9000 },
    evidence_source_ids: [DOC_1, DOC_2], idempotency_key: 'mismatch' }));
  assert.ok(!mismatch.permitted_decisions.includes('APPROVE_PROPOSAL'));
});

test('A24 dispatcher enforces tenant, assignment, selected evidence, failed attempts and corrected replay', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A24'));
  const input = h.input({ payload, evidence_source_ids: [DOC_1], idempotency_key: 'a24-invalid' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', input), /INVALID_ENGINE_SOURCE/);
  await assert.rejects(h.dispatcher.executeAgent('executor', input), /PREVIOUS_ATTEMPT_FAILED/);
  const correct = { ...input, evidence_source_ids: [DOC_1, DOC_2], idempotency_key: 'a24-corrected' };
  const adv = await h.dispatcher.executeAgent('executor', correct);
  assert.equal((await h.dispatcher.executeAgent('executor', correct)).advisory_id, adv.advisory_id);
  assert.ok(adv.permitted_decisions.includes('APPROVE_PROPOSAL'));
});
