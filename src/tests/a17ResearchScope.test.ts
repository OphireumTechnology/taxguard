import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { runA17TaxResearch } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>, refs: string[] = []) => runA17TaxResearch(
  { evidence: refs.map(source_id => ({ source_id })), scope: { tax_year: 2024 } } as unknown as Parameters<typeof runA17TaxResearch>[0],
  { tax_issue: 'Expense review', ...fields },
);
test('A17 never trusts caller approval and deduplicates citations', () => {
  const result = run({ authority_citations: [' A ', 'A'], authority_verified: true,
    position_approved: true, jurisdiction: 'US', research_date: '2024-02-29' });
  assert.deepEqual(result.authority_citations, ['A']);
  assert.equal(result.structured_data.authority_verified, false);
  assert.equal(result.structured_data.position_approved, false);
  assert.deepEqual(result.structured_data.review_gaps, ['AUTHORITY_VERSION_UNVERIFIED',
    'AUTHORITY_VERSION_MISSING', 'AUTHORITY_EVIDENCE_REQUIRED']);
});
test('A17 rejects bad dates, scope conflicts and malformed citations', () => {
  for (const research_date of ['2024-02-30', '2025-01-01', null]) assert.throws(() => run({ research_date }), /INVALID_DATE/);
  assert.throws(() => run({ authority_citations: ['A', false] }), /INVALID_CITATIONS/);
  assert.throws(() => run({ jurisdiction: ' ' }), /INVALID_JURISDICTION/);
});
test('A17 requests missing sources', () => {
  assert.equal(run({}).status, 'EVIDENCE_REQUIRED');
  assert.equal(run({ authority_citations: ['A'] }).status, 'REVIEW_REQUIRED');
});

const candidate = { citation: 'A', jurisdiction: 'US', effective_from: '2023-01-01', effective_through: '2024-02-29' };
const scoped = { jurisdiction: 'US', research_date: '2024-02-29', authority_citations: ['A'] };
test('A17 checks inclusive dates and jurisdiction without approving candidate metadata', () => {
  const check = (patch: Record<string, unknown>) => run({ ...scoped, candidate_versions: [{ ...candidate, ...patch }] }).structured_data;
  assert.deepEqual(check({}).review_gaps, ['AUTHORITY_VERSION_UNVERIFIED', 'AUTHORITY_EVIDENCE_REQUIRED']);
  assert.equal(check({}).authority_verified, false);
  assert.deepEqual(check({ jurisdiction: 'CA', effective_through: '2024-02-28' }).review_gaps,
    ['AUTHORITY_VERSION_UNVERIFIED', 'AUTHORITY_JURISDICTION_MISMATCH', 'AUTHORITY_EXPIRED', 'AUTHORITY_EVIDENCE_REQUIRED']);
  assert.deepEqual(check({ effective_from: '2024-03-01', effective_through: null }).review_gaps,
    ['AUTHORITY_VERSION_UNVERIFIED', 'AUTHORITY_NOT_YET_EFFECTIVE', 'AUTHORITY_EVIDENCE_REQUIRED']);
});
test('A17 rejects ambiguous, unlinked or invalid version windows', () => {
  for (const candidate_versions of [[candidate, candidate], [{ ...candidate, citation: 'B' }],
    [{ ...candidate, effective_from: '2024-02-30' }], [{ ...candidate, effective_through: '2022-12-31' }]])
    assert.throws(() => run({ ...scoped, candidate_versions }), /INVALID_VERSION/);
  assert.throws(() => run({ authority_citations: Array(1) }), /INVALID_CITATIONS/);
});

test('A17 checks citation-by-citation coverage even when all candidate versions are omitted', () => {
  const noVersions = run({ ...scoped, authority_citations: ['A', 'B', 'A'] }, ['doc1']);
  assert.deepEqual(noVersions.structured_data.missing_version_citations, ['A', 'B']);
  assert.deepEqual(noVersions.structured_data.missing_evidence_citations, ['A', 'B']);
  assert.deepEqual(noVersions.findings[0]?.evidence_source_ids, []);
  const partial = run({ ...scoped, authority_citations: ['A', 'B', 'C'],
    candidate_versions: [{ ...candidate, evidence_source_ids: ['doc1', 'doc1'] },
      { ...candidate, citation: 'B' }] }, ['doc1', 'doc2']);
  assert.deepEqual(partial.structured_data.missing_version_citations, ['C']);
  assert.deepEqual(partial.structured_data.missing_evidence_citations, ['B', 'C']);
  assert.deepEqual(partial.structured_data.candidate_version_checks, [
    { ...candidate, evidence_source_ids: ['doc1'], conflicts: [] },
    { ...candidate, citation: 'B', evidence_source_ids: [], conflicts: [] },
  ]);
  // Selected but uncited doc2 cannot masquerade as evidence for B or C.
  assert.deepEqual(partial.findings[0]?.evidence_source_ids, ['doc1']);
  assert.equal(partial.structured_data.authority_verified, false);
});

test('A17 validates version-linked evidence against authorized sources and does not trust caller verification', () => {
  for (const evidence_source_ids of [null, 'doc1', ['foreign'], [0], Array(1), Array(51).fill('doc1')]) {
    assert.throws(() => run({ ...scoped, candidate_versions: [{ ...candidate, evidence_source_ids }] },
      ['doc1']), /INVALID_EVIDENCE/);
  }
  const result = run({ ...scoped, authority_verified: true, position_approved: true,
    candidate_versions: [{ ...candidate, evidence_source_ids: ['doc1'], authority_verified: true }] }, ['doc1']);
  assert.deepEqual(result.structured_data.missing_version_citations, []);
  assert.deepEqual(result.structured_data.missing_evidence_citations, []);
  assert.deepEqual(result.structured_data.review_gaps, ['AUTHORITY_VERSION_UNVERIFIED']);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.authority_verified, false);
  assert.equal(result.structured_data.position_approved, false);
});

test('A17 separates historical applicability from later research and compares the correct date', () => {
  const result = run({ ...scoped, research_date: '2026-01-15', applicability_date: '2024-02-29',
    candidate_versions: [{ ...candidate, evidence_source_ids: ['doc1'] }] }, ['doc1']);
  assert.equal(result.structured_data.research_date, '2026-01-15');
  assert.equal(result.structured_data.applicability_date, '2024-02-29');
  assert.deepEqual(result.structured_data.review_gaps, ['AUTHORITY_VERSION_UNVERIFIED']);
  const expired = run({ ...scoped, research_date: '2026-01-15', applicability_date: '2024-03-01',
    candidate_versions: [{ ...candidate, evidence_source_ids: ['doc1'] }] }, ['doc1']);
  assert.deepEqual(expired.structured_data.review_gaps, ['AUTHORITY_VERSION_UNVERIFIED', 'AUTHORITY_EXPIRED']);
  assert.equal(run(scoped).structured_data.applicability_date, scoped.research_date);
  const prospective = run({ ...scoped, research_date: '2024-01-01', applicability_date: '2024-02-29',
    candidate_versions: [{ ...candidate, evidence_source_ids: ['doc1'] }] }, ['doc1']);
  assert.deepEqual(prospective.structured_data.review_gaps, ['AUTHORITY_VERSION_UNVERIFIED', 'APPLICABILITY_AFTER_RESEARCH']);
});

test('A17 rejects invalid explicit applicability dates or oversized issues', () => {
  for (const applicability_date of [null, '2024-02-30', '2025-01-01', 2024])
    assert.throws(() => run({ ...scoped, applicability_date }), /INVALID_APPLICABILITY_DATE/);
  assert.throws(() => run({ ...scoped, applicability_date: '2024-02-29', research_date: '2026-02-29' }), /INVALID_DATE/);
  assert.throws(() => run({ tax_issue: 'x'.repeat(4001) }), /INVALID_ISSUE/);
  const undated = run({ ...scoped, research_date: undefined, applicability_date: '2024-02-29' });
  assert.ok((undated.structured_data.review_gaps as string[]).includes('RESEARCH_DATE_REQUIRED'));
});

const payload = { tax_issue: 'Synthetic expense authority review', authority_citations: ['A'], jurisdiction: 'US',
  research_date: '2026-02-01', applicability_date: '2025-12-31',
  candidate_versions: [{ citation: 'A', jurisdiction: 'US', effective_from: '2025-01-01',
    effective_through: '2025-12-31', evidence_source_ids: [DOC_1] }] };
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'ACKNOWLEDGE') => ({
  request_id: 'a17-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic review of the research memo, not approval of a tax position.',
});

test('A17 canonical dispatch binds evidence, limits decision actions and rejects legacy advertised approval', async () => {
  const spec = getWorkforceAgentSpec('A17');
  assert.ok(spec.authorized_inputs.includes('candidate_versions'));
  assert.ok(spec.authorized_inputs.includes('applicability_date'));
  assert.deepEqual(spec.permitted_decisions, ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1, DOC_2] }));
  assert.deepEqual(adv.structured_data.review_gaps, ['AUTHORITY_VERSION_UNVERIFIED']);
  assert.deepEqual(adv.findings[0]?.evidence_source_ids, [DOC_1]);
  assert.equal(adv.human_review_required, true);
  assert.equal(adv.authoritative_mutation, false);
  assert.equal(adv.external_submission_allowed, false);
  assert.deepEqual(adv.permitted_decisions, spec.permitted_decisions);
  assert.deepEqual(await h.store.getAdvisory(adv.scope.tenant_id, adv.advisory_id), adv);
  assert.equal(await h.store.getAdvisory('foreign-tenant', adv.advisory_id), null);
  const legacy = { ...adv, permitted_decisions: ['APPROVE_PROPOSAL', ...adv.permitted_decisions] as WorkforceAdvisoryOutput['permitted_decisions'],
    structured_data: { ...adv.structured_data, authority_verified: true, position_approved: true } };
  h.store.advisories.set(adv.advisory_id, legacy);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(legacy, 'APPROVE_PROPOSAL')), /DECISION_NOT_PERMITTED/);
  assert.equal(h.store.decisions.size, 0);
  h.store.advisories.set(adv.advisory_id, adv);
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(adv));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, adv.evidence_pins);
  assert.equal(adv.structured_data.position_approved, false);
});

test('A17 prevents cross-tenant and unassigned execution, foreign references and reused stale evidence', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A17'));
  const input = h.input({ payload, evidence_source_ids: [DOC_1], idempotency_key: 'a17-research-memo' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', { ...input, payload: { ...payload,
    candidate_versions: [{ ...payload.candidate_versions[0], evidence_source_ids: [DOC_2] }] } }), /INVALID_EVIDENCE/);
  const corrected = { ...input, idempotency_key: 'a17-research-corrected' };
  const adv = await h.dispatcher.executeAgent('executor', corrected);
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).advisory_id, adv.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const current = await h.dispatcher.executeAgent('executor', { ...corrected, idempotency_key: 'a17-current-memo' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(current, 'RETURN_FOR_CORRECTION'));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, current.evidence_pins);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(current)), /CONCURRENT_DECISION_CONFLICT/);
});

test('A17 incomplete research remains reviewable but cannot be approved', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A17'));
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload: { tax_issue: 'Missing authority' } }));
  assert.equal(adv.structured_data.authority_verified, false);
  assert.ok((adv.structured_data.review_gaps as string[]).includes('CITATION_REQUIRED'));
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv, 'APPROVE_PROPOSAL')), /DECISION_NOT_PERMITTED/);
  const correction = await h.dispatcher.recordHumanDecision('reviewer', review(adv, 'RETURN_FOR_CORRECTION'));
  assert.equal(correction.authoritative_mutation, false);
});
