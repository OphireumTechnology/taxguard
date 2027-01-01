import { expect, it } from 'vitest';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { runA17TaxResearch } from '../server/ai/workforce/batches/batch3TaxPreparation';

// Cases of review/a17-research-evidence-integrity-20270101 (de1ad2ec), on the source list of this branch.
const source = { citation: 'A', jurisdiction: 'US', version: 'v1', effective_from: '2023-01-01', effective_through: '2024-02-29' };
const run = (fields: Record<string, unknown>, refs: string[] = []) => runA17TaxResearch(
  { evidence: refs.map(source_id => ({ source_id })), scope: { tax_year: 2024 } } as unknown as Parameters<typeof runA17TaxResearch>[0],
  { tax_issue: 'Expense review', authority_citations: ['A'], ...fields });

it('names every citation without a version or a document, and does not count a document that was only selected', () => {
  expect(run({ authority_citations: ['A', 'B'] }, ['doc1']).structured_data).toMatchObject({
    missing_version_citations: ['A', 'B'], missing_evidence_citations: ['A', 'B'], review_gaps: ['AUTHORITY_VERSION_MISSING', 'AUTHORITY_EVIDENCE_REQUIRED'] });
  const partial = run({ authority_citations: ['A', 'B'], authority_versions: [{ ...source, evidence_source_ids: ['doc1', 'doc1'] }, { ...source, citation: 'B' }] }, ['doc1', 'doc2']);
  expect(partial.structured_data).toMatchObject({ missing_version_citations: [], missing_evidence_citations: ['B'], sources_verified: false, position_approved: false });
  expect(partial.findings[0]?.evidence_source_ids).toEqual(['doc1']);
});

it('refuses documents outside the case selection', () => {
  for (const evidence_source_ids of ['doc1', ['foreign'], [0], Array(1), Array(51).fill('doc1')])
    expect(() => run({ authority_versions: [{ ...source, evidence_source_ids }] }, ['doc1'])).toThrow(/INVALID_EVIDENCE/);
});

it('compares the day of the event with the days on which a source was in force', () => {
  const gaps = (applicability_date: string, patch = {}) => run({ applicability_date, authority_versions: [{ ...source, evidence_source_ids: ['doc1'], ...patch }] }, ['doc1']).structured_data.review_gaps;
  expect(gaps('2024-02-29')).toEqual([]);
  expect(gaps('2024-03-01')).toEqual(['AUTHORITY_EXPIRED']);
  expect(gaps('2024-01-31', { effective_from: '2024-02-01' })).toEqual(['AUTHORITY_NOT_YET_EFFECTIVE']);
  expect(() => run({ applicability_date: '2025-01-01' })).toThrow(/INVALID_APPLICABILITY_DATE/);
  for (const applicability_date of [null, '2024-02-30', 2024]) expect(() => run({ applicability_date })).toThrow(/INVALID_SOURCE/);
  expect(() => run({ tax_issue: 'x'.repeat(4001) })).toThrow(/INVALID_ISSUE/);
});

it('lets a reviewer acknowledge a memo, never approve a tax position with it, also not a memo stored under the old rule', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A17'));
  const adv = await h.dispatcher.executeAgent('executor', h.input({ evidence_source_ids: [DOC_1, DOC_2], payload: { tax_issue: 'Synthetic expense review', authority_citations: ['A'],
    authority_versions: [{ ...source, effective_through: '2030-12-31', evidence_source_ids: [DOC_1] }] } }));
  expect(adv.permitted_decisions).toEqual(['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
  const review = (decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL') => ({ request_id: 'a17-review', advisory_id: adv.advisory_id, scope: adv.scope,
    expected_evidence_fingerprint: adv.evidence_fingerprint, decision, rationale: 'Independent synthetic review of the memo, not approval of a position.' });
  h.store.advisories.set(adv.advisory_id, { ...adv, permitted_decisions: ['APPROVE_PROPOSAL', ...adv.permitted_decisions] });
  await expect(h.dispatcher.recordHumanDecision('reviewer', review('APPROVE_PROPOSAL'))).rejects.toThrow(/DECISION_NOT_PERMITTED/);
  expect(h.store.decisions.size).toBe(0);
  await expect(h.dispatcher.recordHumanDecision('executor', review('ACKNOWLEDGE'))).rejects.toThrow(/SELF_REVIEW_DENIED/);
  expect((await h.dispatcher.recordHumanDecision('reviewer', review('ACKNOWLEDGE'))).authoritative_mutation).toBe(false);
});
