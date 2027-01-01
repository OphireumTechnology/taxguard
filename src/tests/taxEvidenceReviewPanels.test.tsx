import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CreditReview, DeductionReview, DepreciationReview } from '../components/workspace/CaseAiWorkforcePanel';
import { A17ResearchCitationsView, type A17ResearchData } from '../components/workspace/A17ResearchCitationsView';
import { runA22Deduction, runA23Credit, runA24Depreciation } from '../server/ai/workforce/batches/batch3TaxPreparation';

// The review panels read what the agents really return, so a change on one side fails here.
const pins = ['doc-1', 'doc-2'].map((source_id, n) => ({ source_id, document_record_id: 'record-' + n, document_version: 1, source_hash: 'hash-' + n }));
type Handler = typeof runA22Deduction;
const advisory = (agent_id: string, run: Handler, payload: Record<string, unknown>, change: Record<string, unknown> = {}) => {
  const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'k', tax_year: 2025 };
  const { structured_data } = run({ scope, evidence: pins } as unknown as Parameters<Handler>[0], payload);
  return { agent_id, scope, structured_data: { ...JSON.parse(JSON.stringify(structured_data)), ...change }, evidence_pins: pins,
    human_review_required: true, authoritative_mutation: false, external_submission_allowed: false } as never;
};
const text = (node: React.ReactElement) => renderToStaticMarkup(node).replaceAll('&#x27;', "'");

describe('A22 deduction worksheet', () => {
  const entries = { filing_status: 'SINGLE', state_local_tax_paid_cents: 4800000, salt_magi_cents: 10000000,
    mortgage_interest_cents: 10000, charitable_contributions_cents: 5000 };
  it('names what has no document and splits the candidates', () => {
    const html = text(<DeductionReview advisory={advisory('A22', runA22Deduction, { ...entries, deduction_evidence: { mortgage_interest_cents: ['doc-1'] } })} />);
    expect(html).toContain('No document named for: filing status, modified AGI, state and local taxes, gifts.');
    expect(html).toContain('With a named document · 10000 cents');
    expect(html).toContain('Without one · 4005000 cents');
  });
  it('names a missing entry, and refuses a split that does not add up', () => {
    const { mortgage_interest_cents: _, ...partial } = entries;
    expect(text(<DeductionReview advisory={advisory('A22', runA22Deduction, partial)} />)).toContain('Not entered: mortgage interest.');
    expect(text(<DeductionReview advisory={advisory('A22', runA22Deduction, entries, { linked_candidate_subtotal_cents: 1 })} />)).toContain('Inconsistent deduction worksheet');
  });
  it('still shows a worksheet saved before documents were named', () => {
    const old = { linked_candidate_subtotal_cents: undefined, unlinked_candidate_subtotal_cents: undefined, missing_facts: undefined, facts_without_evidence: undefined };
    expect(text(<DeductionReview advisory={advisory('A22', runA22Deduction, entries, old)} />)).toContain('Candidate subtotal · 4015000 cents');
  });
});

describe('A23 credit worksheet', () => {
  const entries = { filing_status: 'MFJ', credit_magi_cents: 10000000, qualifying_children_under_17: 2, other_qualifying_dependents: 1 };
  const show = (payload: Record<string, unknown>, change = {}) => text(<CreditReview advisory={advisory('A23', runA23Credit, { ...entries, ...payload }, change)} />);
  it('compares with another calculation only on the same basis', () => {
    expect(show({ engine_source_id: 'doc-2', engine_pre_limit_combined_cents: 490000 })).toContain('Other calculation doc-2 · 490000 cents · Same amount.');
    expect(show({ engine_source_id: 'doc-2', engine_pre_limit_combined_cents: 480000 })).toContain('Differs by 10000 cents.');
    expect(show({ engine_source_id: 'doc-2', engine_pre_limit_ctc_cents: 440000 })).toContain('Not comparable.');
  });
  it('says that a carryover is not applied and which entries have no document', () => {
    const html = show({ reported_carryover_cents: 700, credit_evidence: { credit_magi_cents: ['doc-1'] } });
    expect(html).toContain('Reported carryover · 700 cents · Not applied');
    expect(html).toContain('No document named for: filing status, qualifying children, other dependents, reported carryover.');
  });
  it('refuses a changed comparison or a document outside the run', () => {
    const payload = { engine_source_id: 'doc-2', engine_pre_limit_combined_cents: 480000 };
    expect(show(payload, { reconciliation: 'MATCH' })).toContain('Inconsistent credit worksheet');
    expect(show(payload, { screening_minus_engine_cents: 0 })).toContain('Inconsistent credit worksheet');
    expect(show(payload, { engine_reference: { source_id: 'elsewhere', basis: 'COMBINED_PRE_LIABILITY', reported_cents: 480000 } })).toContain('Inconsistent credit worksheet');
  });
});

describe('A24 depreciation comparison', () => {
  const entries = { cost_basis_cents: 100000, recovery_period_years: 5, placed_in_service: '2025-04-01', depreciable_basis_cents: 90000,
    full_calendar_year: true, half_year_convention: true, gds_200_eligible: true, held_at_year_end: true };
  const links = Object.fromEntries(Object.keys(entries).map(field => [field, ['doc-1']]));
  const show = (payload: Record<string, unknown>) => text(<DepreciationReview advisory={advisory('A24', runA24Depreciation, payload)} />);
  it('offers the comparison for approval only when every entry names a document', () => {
    expect(show({ ...entries, asset_evidence: links })).not.toContain('cannot be approved yet');
    const { held_at_year_end: _, ...some } = links;
    const html = show({ ...entries, asset_evidence: some });
    expect(html).toContain('No document named for: held at year end.');
    expect(html).toContain('This comparison cannot be approved yet.');
  });
  it('shows a disagreement with another calculation, and the missing entries of an unresolved one', () => {
    expect(show({ ...entries, asset_evidence: links, engine_source_id: 'doc-2', engine_first_year_straight_line_cents: 1, engine_first_year_declining_balance_200_cents: 18000 }))
      .toContain('The other calculation shows different amounts.');
    expect(show({ cost_basis_cents: 100000, recovery_period_years: 5 })).toContain('Not entered: date placed in service, adjusted basis');
  });
});

describe('A17 citations', () => {
  const check = { citation: 'IRC §274(d)', applicability: 'VERSION_REQUIRED' as const };
  const memo = (evidence_source_ids: unknown): A17ResearchData => ({ tax_issue: 'Travel records', authority_count: 1, authorities: [check.citation],
    source_checks: [{ ...check, evidence_source_ids: evidence_source_ids as string[] }], tax_year: 2025, sources_verified: false, position_approved: false });
  it('refuses a document outside the run and a damaged document list instead of failing to open', () => {
    const show = (ids: unknown) => text(<A17ResearchCitationsView data={memo(ids)} expectedTaxYear={2025} evidencePins={pins} />);
    expect(show(['doc-1'])).toContain('Evidence: doc-1');
    for (const ids of [['elsewhere'], 'doc-1', [7]]) expect(show(ids)).toContain('Citation details are inconsistent or missing');
  });
});
