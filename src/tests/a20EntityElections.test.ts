import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA20EntityTax } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>) => runA20EntityTax(
  { scope: { tax_year: 2026 }, evidence: [{ source_id: 'doc' }] } as unknown as Parameters<typeof runA20EntityTax>[0],
  { entity_type: 'LLC', ...fields },
);
test('A20 leaves unspecified LLC classification unresolved', () => {
  assert.equal(run({}).structured_data.proposed_return_family, null);
  assert.equal(run({}).status, 'REVIEW_REQUIRED');
  assert.equal(run({ entity_type: 'PARTNERSHIP', owner_count: 2 }).structured_data.proposed_return_family, '1065');
});
test('A20 applies S corporation checks to LLCs and never infers election approval', () => {
  const result = run({ llc_tax_classification: 'S_CORP', election_source_id: 'doc',
    owner_count: 101, distributions_cents: 100, election_verified: true });
  assert.equal(result.structured_data.proposed_return_family, '1120-S');
  assert.equal(result.structured_data.election_verified, false);
  assert.match(result.findings[0].summary, /SHAREHOLDER_LIMIT/);
  assert.match(result.findings[0].summary, /VERIFY_ELECTION_EFFECTIVE_DATE/);
  assert.match(run({ entity_type: 'S_CORP' }).findings[0].summary, /ELECTION_EVIDENCE_REQUIRED/);
});
test('A20 rejects invalid amounts, owner counts, classifications and evidence', () => {
  for (const fields of [{ owner_count: 0 }, { owner_count: 2.5 }, { distributions_cents: -1 },
    { llc_tax_classification: 'invalid' }, { election_source_id: 'unrelated' }]) {
    assert.throws(() => run(fields), /ENTITY_INVALID/);
  }
});

const election = { llc_tax_classification: 'S_CORP', election_source_id: 'doc', owner_count: 2 };
test('A20 withholds future election proposals and flags period boundaries', () => {
  const future = run({ ...election, election_effective_date: '2027-01-01' });
  assert.equal(future.structured_data.proposed_return_family, null);
  assert.match(future.findings[0].summary, /AFTER_TAX_YEAR/);
  assert.match(run(election).findings[0].summary, /EFFECTIVE_DATE_REQUIRED/);
  const current = run({ ...election, election_effective_date: '2026-07-01' });
  assert.match(current.findings[0].summary, /PERIOD_BOUNDARIES/);
  assert.equal(current.structured_data.filing_authorized, false);
  const prior = run({ ...election, election_effective_date: '2024-02-29' });
  assert.equal(prior.structured_data.election_calendar_timing, 'BEFORE_YEAR');
  assert.equal(prior.structured_data.election_verified, false);
});
test('A20 requires a real calendar date and linked election evidence', () => {
  for (const value of ['2026-02-29', '2026-04-31', '2026-1-1', null, 2026]) {
    assert.throws(() => run({ ...election, election_effective_date: value }), /INVALID_ELECTION_DATE/);
  }
  assert.throws(() => run({ entity_type: 'S_CORP', election_effective_date: '2026-01-01' }), /INVALID_ELECTION_DATE/);
});


const doc = (source_id: string, document_version: number) => ({
  source_id, document_record_id: 'record-' + source_id, document_version, source_hash: 'hash-' + source_id,
});
const docs = [doc('facts', 2), doc('election', 3), doc('unused', 1)];
const evidenced = (fields: Record<string, unknown>) => runA20EntityTax(
  { scope: { tax_year: 2026 }, evidence: docs } as unknown as Parameters<typeof runA20EntityTax>[0],
  { entity_type: 'LLC', ...fields },
);
const factFields = ['entity_type', 'owner_count', 'llc_tax_classification',
  'officer_compensation_cents', 'distributions_cents'];
const links = Object.fromEntries(factFields.map(f => [f, ['facts', 'facts']]));
const complete = { entity_type: ' llc ', llc_tax_classification: 'S_CORP', owner_count: 2,
  officer_compensation_cents: 0, distributions_cents: 100, election_source_id: 'election',
  election_effective_date: '2026-01-01', entity_fact_evidence: links };

test('A20 binds each reported fact and election to exact evidence without independently verifying either', () => {
  const r = evidenced({ ...complete, election_verified: true, filing_authorized: true, position_approved: true });
  const d = r.structured_data;
  assert.equal(r.status, 'REVIEW_REQUIRED');
  assert.equal(d.entity_type, 'LLC');
  assert.equal(d.reported_classification, 'S_CORP');
  assert.equal(d.proposed_return_family, '1120-S');
  assert.equal(d.election_form_for_review, '2553');
  assert.equal(d.election_document_version, 3);
  assert.deepEqual(d.election_evidence_pin, docs[1]);
  assert.deepEqual(d.fact_evidence, factFields.map(field => ({ field, evidence_source_ids: ['facts'], evidence_pins: [docs[0]] })));
  assert.deepEqual(d.missing_entity_facts, []);
  assert.deepEqual(d.facts_without_evidence, []);
  assert.deepEqual(r.findings[0].evidence_source_ids, ['election', 'facts']);
  assert.match(r.findings[0].summary, /REASONABLE_COMPENSATION_REVIEW_REQUIRED/);
  for (const flag of ['election_verified', 'filing_authorized', 'classification_verified', 'facts_verified',
    'position_approved', 'rule_set_approved']) assert.equal(d[flag], false);
  assert.equal(d.return_use, 'BLOCKED');
});

test('A20 distinguishes missing and zero and does not treat selected but uncited documents as verification', () => {
  const r = evidenced({ llc_tax_classification: 'S_CORP', owner_count: 2, distributions_cents: 100 });
  const d = r.structured_data;
  assert.equal(d.officer_compensation_cents, null);
  assert.equal(d.distributions_cents, 100);
  assert.deepEqual(d.missing_entity_facts, ['officer_compensation_cents']);
  assert.deepEqual(d.facts_without_evidence, ['entity_type', 'owner_count', 'llc_tax_classification', 'distributions_cents']);
  assert.deepEqual(r.findings[0].evidence_source_ids, []);
  assert.match(r.findings[0].summary, /ELECTION_EVIDENCE_MISSING/);
  assert.match(r.findings[0].summary, /OFFICER_COMPENSATION_MISSING/);
  const missing = evidenced({ entity_type: ' ', owner_count: undefined });
  assert.deepEqual(missing.structured_data.missing_entity_facts, ['entity_type', 'owner_count']);
  assert.equal(missing.structured_data.owner_count, null);
  assert.equal(evidenced({ ...complete, distributions_cents: 0 }).structured_data.distributions_cents, 0);
});

test('A20 rejects malformed, foreign, sparse, unclaimed and unbounded fact links', () => {
  for (const entity_fact_evidence of [null, [], 'facts', { unknown: ['facts'] },
    { entity_type: ['foreign'] }, { entity_type: Array(1) }, { entity_type: 'facts' },
    { entity_type: Array(51).fill('facts') }, { entity_type: [null] }]) {
    assert.throws(() => evidenced({ ...complete, entity_fact_evidence }), /INVALID_FACT_EVIDENCE/);
  }
  assert.throws(() => evidenced({ entity_fact_evidence: { owner_count: ['facts'] } }), /INVALID_FACT_EVIDENCE/);
  for (const entity_type of [null, 3, 'S CORP', 'X'.repeat(41)]) {
    assert.throws(() => evidenced({ entity_type }), /INVALID_CLASSIFICATION/);
  }
});

test('A20 differentiates corporation election form from direct corporate and partnership classification', () => {
  const c = evidenced({ llc_tax_classification: 'C_CORP', election_source_id: 'election' });
  assert.equal(c.structured_data.election_form_for_review, '8832');
  assert.equal(c.structured_data.proposed_return_family, '1120');
  assert.equal(evidenced({ entity_type: 'C_CORP' }).structured_data.election_form_for_review, null);
  assert.equal(evidenced({ entity_type: 'PARTNERSHIP', owner_count: 2 }).structured_data.proposed_return_family, '1065');
  assert.equal(evidenced({ entity_type: 'DISREGARDED' }).structured_data.proposed_return_family, null);
  for (const shape of [{ entity_type: 'C_CORP' }, { entity_type: 'PARTNERSHIP' },
    { llc_tax_classification: 'PARTNERSHIP' }, { llc_tax_classification: 'DISREGARDED' }]) {
    assert.throws(() => evidenced({ ...shape, election_source_id: 'election' }), /INVALID_ELECTION_SOURCE/);
  }
});

test('A20 future election keeps source pin and reported classification but withholds return family', () => {
  const r = evidenced({ ...complete, election_effective_date: '2027-01-01' });
  assert.equal(r.structured_data.election_calendar_timing, 'AFTER_YEAR');
  assert.equal(r.structured_data.reported_classification, 'S_CORP');
  assert.equal(r.structured_data.proposed_return_family, null);
  assert.deepEqual(r.structured_data.election_evidence_pin, docs[1]);
  assert.equal(r.structured_data.return_use, 'BLOCKED');
});

const payload = { ...complete, election_source_id: DOC_1, election_effective_date: '2025-01-01',
  entity_fact_evidence: Object.fromEntries(factFields.map(f => [f, [DOC_1]])) };
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'ACKNOWLEDGE') => ({
  request_id: 'a20-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic entity review, not approval of election, classification or filing.',
});

test('A20 real dispatcher persists evidence and refuses approval including legacy advertised approval', async () => {
  const spec = getWorkforceAgentSpec('A20');
  for (const field of ['election_effective_date', 'entity_fact_evidence']) assert.ok(spec.authorized_inputs.includes(field));
  assert.deepEqual(spec.permitted_decisions, ['ACKNOWLEDGE', 'ESCALATE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1, DOC_2] }));
  const pinned = adv.evidence_pins.filter(pin => pin.source_id === DOC_1);
  assert.deepEqual(adv.findings[0].evidence_source_ids, [DOC_1]);
  assert.deepEqual(adv.structured_data.election_evidence_pin, pinned[0]);
  const rows = adv.structured_data.fact_evidence as unknown as { evidence_pins: unknown[] }[];
  assert.deepEqual(rows[0].evidence_pins, pinned);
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

test('A20 real dispatcher protects tenant assignment, selected evidence, replay and current-pin review', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A20'));
  const input = h.input({ payload, evidence_source_ids: [DOC_1], idempotency_key: 'a20-reference' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', { ...input, payload: { ...payload,
    entity_fact_evidence: { entity_type: [DOC_2] } } }), /INVALID_FACT_EVIDENCE/);
  const corrected = { ...input, idempotency_key: 'a20-corrected' };
  const adv = await h.dispatcher.executeAgent('executor', corrected);
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).advisory_id, adv.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const current = await h.dispatcher.executeAgent('executor', { ...corrected, idempotency_key: 'a20-current' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(current, 'RETURN_FOR_CORRECTION'));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, current.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(current)), /CONCURRENT_DECISION_CONFLICT/);
});
