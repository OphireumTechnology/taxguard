import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { CreditReview, DeductionReview, DepreciationReview, PayrollReview, EstimateReview, PlanningReview, CalculationReview, AssemblyReview } from '../components/workspace/CaseAiWorkforcePanel';
import { A17ResearchCitationsView, type A17ResearchData } from '../components/workspace/A17ResearchCitationsView';
import { runA22Deduction, runA23Credit, runA24Depreciation, runA25PayrollTax, runA26EstimatedTax, runA27TaxPlanning, runA28CalculationVerification, runA29ReturnPreparation } from '../server/ai/workforce/batches/batch3TaxPreparation';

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

describe('A25 payroll worksheet', () => {
  const quarter = (n: number, off = 0) => ({ quarter: n, tax_year: 2025, source_id: 'doc-1', register_source_id: 'doc-2',
    wages_cents: 100, register_wages_cents: 100 + off, withheld_cents: 20, register_withheld_cents: 20 });
  const entries = { form_941_total_wages_cents: 400, form_w3_total_wages_cents: 400, form_941_withheld_cents: 80, form_w3_withheld_cents: 80,
    quarters: [1, 2, 3, 4].map(n => quarter(n)),
    annual_payroll_evidence: { form_941_total_wages_cents: ['doc-1'], form_941_withheld_cents: ['doc-1'], form_w3_total_wages_cents: ['doc-2'], form_w3_withheld_cents: ['doc-2'] } };
  const show = (payload: Record<string, unknown> = {}, change = {}) => text(<PayrollReview advisory={advisory('A25', runA25PayrollTax, { ...entries, ...payload }, change)} />);
  it('has nothing to ask for when every figure has its own document', () => {
    const html = show();
    expect(html).toContain('Payroll register · doc-2');
    expect(html).not.toContain('text-amber-300');
  });
  it('names annual figures and quarters without a document, and one document used for both forms', () => {
    const html = show({ form_w3_withheld_cents: undefined, annual_payroll_evidence: { form_941_total_wages_cents: ['doc-1'], form_w3_total_wages_cents: ['doc-1'] },
      quarters: [1, 2, 3, 4].map(n => ({ ...quarter(n), register_source_id: n === 2 ? undefined : n === 3 ? 'doc-1' : 'doc-2' })) });
    expect(html).toContain('Not entered: W-3 withholding.');
    expect(html).toContain('No document named for: 941 withholding.');
    expect(html).toContain('The same document is named for the 941 and the W-3.');
    expect(html).toContain('No separate payroll register named for: Q2, Q3.');
  });
  it('does not hide differences that cancel each other out', () => {
    expect(show({ quarters: [quarter(1, 5), quarter(2, -5), quarter(3), quarter(4)] })).toContain('Differences in the quarters cancel each other out.');
  });
  it('refuses a register outside the run, and still shows a result saved before registers were named', () => {
    const rows = entries.quarters.map(({ register_source_id: _, ...q }) => ({ ...q, wage_variance_cents: 0, withholding_variance_cents: 0 }));
    expect(show({}, { quarters: rows.map(q => ({ ...q, register_source_id: 'elsewhere' })) })).toContain('Rerun A25 before review.');
    const old = show({}, { quarters: rows, missing_annual_facts: undefined, annual_facts_without_evidence: undefined, annual_sources_overlap: undefined, offsetting_quarter_variances: undefined });
    expect(old).toContain('Annual wages in cents · 941 400 · W-3 400 · Difference 0');
    expect(old).not.toContain('text-amber-300');
  });
});

describe('A26 payment estimate', () => {
  const amounts = { projected_current_tax_cents: 2000000, prior_year_tax_cents: 1500000, prior_year_agi_cents: 9000000, expected_withholding_cents: 300000, estimated_payments_cents: 300000,
    filing_status: 'SINGLE', regular_individual_rules: true, full_prior_return: true };
  const receipt = { tax_year: 2025, source_id: 'doc-2', amount_cents: 300000, payment_date: '2025-04-15' };
  const full = { ...amounts, payment_receipts: [receipt], estimate_fact_evidence: Object.fromEntries(Object.keys(amounts).map(k => [k, ['doc-1']])) };
  const show = (payload: Record<string, unknown> = {}, change = {}) => text(<EstimateReview advisory={advisory('A26', runA26EstimatedTax, { ...full, ...payload }, change)} />);
  it('shows the schedule and asks for nothing when every entry has a document', () => {
    const html = show();
    expect(html).toContain('1500000 cents · Still open 900000 cents');
    expect(html).toContain('Payment 1 · planned 300000 · already covered 300000 · open 0 cents');
    expect(html).toContain('Receipt doc-2 · 300000 cents · 2025-04-15');
    expect(html).not.toContain('text-amber-300');
  });
  it('names entries without a document, missing receipts and a difference', () => {
    const html = show({ estimate_fact_evidence: {}, payment_receipts: [{ ...receipt, amount_cents: 200000, payment_date: null }] });
    expect(html).toContain('No document named for: expected tax of this year, tax of the prior year');
    expect(html).toContain('differ from the payments entered by -100000 cents');
    expect(html).toContain('A receipt has no payment date.');
    expect(html).toContain('cannot be approved yet');
    expect(show({ payment_receipts: undefined })).toContain('No receipts were given');
  });
  it('still shows an estimate saved before receipts were named, but not as ready for approval', () => {
    const html = show({}, { payment_receipts: undefined, fact_evidence: undefined, missing_estimate_facts: undefined, estimate_facts_without_evidence: undefined });
    expect(html).toContain('Still open 900000 cents'); expect(html).toContain('cannot be approved yet');
  });
  it('refuses a changed schedule, a changed total and a receipt outside the run', () => {
    for (const change of [{ remaining_due_cents: 1 }, { receipt_total_cents: 1 }, { installments: [] }, { payment_receipts: [{ ...receipt, source_id: 'elsewhere' }] }, { payment_authorized: true }])
      expect(show({}, change)).toContain('Rerun A26 before review.');
  });
});

describe('A27 planning comparison', () => {
  const hash = ['a', 'b'].map((c, n) => ({ ...pins[n], source_hash: c.repeat(64) }));
  const calc = (ref: string, total_tax_cents: number) => ({ source_id: 'doc-1', tax_year: 2025, calculation_ref: ref, rule_set: 'rules-1', total_tax_cents });
  const full = { baseline_tax_cents: 100, scenario_tax_cents: 80, strategy_name: 'Plan: first', rule_set: 'rules-1', assumptions: 'Same income', implementation_cost_cents: 5,
    planning_evidence: { baseline: calc('base', 100), scenarios: [{ ...calc('first', 80), strategy_name: 'Plan: first', cost_evidence: { source_id: 'doc-2', amount_cents: 5 } }], assumptions_source_id: 'doc-2', rule_set_source_id: 'doc-1' } };
  const show = (payload: Record<string, unknown> = {}, change: Record<string, unknown> = {}) => {
    const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'k', tax_year: 2025 };
    const { structured_data } = runA27TaxPlanning({ scope, evidence: hash } as unknown as Parameters<Handler>[0], { ...full, ...payload });
    return text(<PlanningReview advisory={{ agent_id: 'A27', scope, structured_data: { ...JSON.parse(JSON.stringify(structured_data)), ...change }, evidence_pins: hash, human_review_required: true, authoritative_mutation: false, external_submission_allowed: false } as never} />);
  };
  it('shows the order only for a complete comparison', () => {
    const html = show(); expect(html).toContain('Plan: first · tax 80 · 20 less · cost 5 cents'); expect(html).toContain('Lowest tax and cost together · 85 cents · Plan: first'); expect(html).not.toContain('cannot be approved yet');
    expect(html).toContain('It approves no tax plan and shows nothing to the client.');
  });
  it('names what is open in plain words and gives no order', () => {
    const html = show({ planning_evidence: undefined, assumptions: undefined, implementation_cost_cents: undefined });
    for (const part of ['cost not entered', 'No order is given', 'Not entered: the assumptions.', 'baseline: no calculation is named', 'Plan: first: no calculation is named', 'No document for the rules', 'cannot be approved yet']) expect(html).toContain(part);
    expect(show({ scenario_tax_cents: 90 })).toContain('Plan: first: the tax differs from its calculation');
  });
  it('refuses changed figures, whether the comparison is complete or not', () => {
    expect(show({}, { lowest_total_cost_cents: 1 })).toContain('Rerun A27 before review.'); expect(show({ planning_evidence: undefined }, { baseline_tax_cents: 99 })).toContain('Rerun A27 before review.');
    expect(show({}, { presentation_authorized: true })).toContain('Rerun A27 before review.');
  });
});

const five = ['1', '2', '3', '4', '5'].map(c => ({ tenant_id: 't', client_id: 'c', tax_case_id: 'k', tax_year: 2025, source_id: 'doc-' + c, document_record_id: 'record-' + c, document_version: 1,
  source_hash: c.repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
const advisoryOf = (agent_id: string, run: Handler, payload: Record<string, unknown>, change: Record<string, unknown>, facts?: unknown) => {
  const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'k', tax_year: 2025 };
  const { structured_data } = run({ scope, evidence: five, caseRecord: { status: 'ACTIVE', preparationFacts: facts } } as unknown as Parameters<Handler>[0], payload);
  return { agent_id, scope, structured_data: { ...JSON.parse(JSON.stringify(structured_data)), ...change }, evidence_pins: five, human_review_required: true, authoritative_mutation: false, external_submission_allowed: false } as never;
};

describe('A28 check of a calculation', () => {
  const output = { snapshot_source_id: 'doc-1', engine_version: 'engine-1', rule_set_id: 'rules-1', snapshot_ref: 'input-5', tax_year: 2025, computed_total_tax_cents: 100, total_payments_and_credits_cents: 120, balance_due_cents: 0, refund_cents: 20 };
  const line = (component_index: number, component_id: string, amount_cents: number) => ({ component_index, component_id, amount_cents, source_id: 'doc-4' });
  const full = { snapshot_source_id: 'doc-1', engine_version: 'engine-1', rule_set_id: 'rules-1', computed_total_tax_cents: 100, total_payments_and_credits_cents: 120, reported_balance_due_cents: 0, reported_refund_cents: 20,
    tax_components_cents: [70, 30], payment_components_cents: [120], comparison_output: { ...output, source_id: 'doc-3', calculation_ref: 'second' },
    calculation_evidence: { tax_year: 2025, snapshot_ref: 'input-5', primary_output: { ...output, source_id: 'doc-2', calculation_ref: 'first' }, tax_component_evidence: [line(0, 'base', 70), line(1, 'other', 30)], payment_component_evidence: [line(0, 'paid', 120)] } };
  const show = (payload: Record<string, unknown> = {}, change: Record<string, unknown> = {}) => text(<CalculationReview advisory={advisoryOf('A28', runA28CalculationVerification, { ...full, ...payload }, change)} />);
  it('shows an agreement without calling it an approval', () => {
    const html = show(); expect(html).toContain('All entered amounts and both calculations agree.'); expect(html).toContain('this check approves no return'); expect(html).not.toContain('Missing:'); expect(html).not.toContain('Does not agree');
  });
  it('names a difference and a gap in plain words', () => {
    const wrong = show({ reported_refund_cents: 19, tax_components_cents: [60, 40], comparison_output: { ...full.comparison_output, refund_cents: 21 } });
    for (const part of ['Refund · expected 20, entered 19 cents', 'second calculation: refund', 'documents of the tax amounts, line 1']) expect(wrong).toContain(part);
    const bare = show({ calculation_evidence: undefined, comparison_output: undefined, reported_balance_due_cents: undefined, tax_components_cents: undefined });
    for (const part of ['expected 0, entered nothing cents', 'single tax amounts', 'first calculation', 'second calculation', 'documents of the payments']) expect(bare).toContain(part);
    expect(bare + wrong).not.toMatch(/_cents|_evidence|_output/); expect(bare).not.toContain('both calculations agree');
  });
  it('refuses changed figures and a claimed approval', () => {
    for (const change of [{ expected_refund_cents: 21 }, { verification_status: 'REPORTED_EVIDENCE_MATCH', missing_inputs: ['x'] }, { engine_replayed: true }, { discrepancies: ['refund'] }]) expect(show({}, change)).toContain('Rerun A28 before review.');
    expect(show({ calculation_evidence: undefined, comparison_output: undefined }, { missing_evidence: [] })).toContain('Rerun A28 before review.');
  });
});

describe('A29 checklist of a return', () => {
  const map = (form_id: string, source_id: string, depends_on: string[]) => ({ form_id, source_id, schema_version: 's1', mapping_ref: 'map-' + form_id, snapshot_ref: 'input-5', calculation_ref: 'calc', depends_on });
  const full = { verified_facts_complete: true, approved_calculation_run: true, form_mapping_complete: true, open_blocking_exceptions: 0, required_forms: ['BASE', 'DETAIL'],
    selected_forms: [{ form_id: 'BASE', mapping_source_id: 'doc-4', depends_on: ['DETAIL'] }, { form_id: 'DETAIL', mapping_source_id: 'doc-5' }],
    assembly_evidence: { tax_year: 2025, facts: { source_id: 'doc-1', snapshot_ref: 'input-5', complete: true }, calculation: { source_id: 'doc-2', snapshot_ref: 'input-5', calculation_ref: 'calc', approval_ref: 'ok-1', approved: true },
      case_approval: { source_id: 'doc-3', snapshot_ref: 'input-5', calculation_ref: 'calc', calculation_approval_ref: 'ok-1', approval_ref: 'ok-2', approved: true, open_blocking_exceptions: 0, required_forms: ['BASE', 'DETAIL'] },
      mappings: [map('BASE', 'doc-4', ['DETAIL']), map('DETAIL', 'doc-5', [])] } };
  const show = (payload: Record<string, unknown> = {}, change: Record<string, unknown> = {}, facts?: unknown) => text(<AssemblyReview advisory={advisoryOf('A29', runA29ReturnPreparation, { ...full, ...payload }, change, facts)} />);
  it('shows a complete checklist and the order of work, and writes no return', () => {
    const html = show(); expect(html).not.toContain('Open ·'); expect(html).toContain('DETAIL → BASE'); expect(html).toContain('No return was written.');
  });
  it('says what is open and why', () => {
    const html = show({ open_blocking_exceptions: 2, required_forms: ['BASE', 'EXTRA'], assembly_evidence: undefined, selected_forms: [{ form_id: 'BASE', depends_on: [] }] });
    for (const part of ['Open · The case has no open points', 'Done · Facts are entered as verified', 'No document for the approval of the case', 'Forms not selected: EXTRA.', 'BASE (no document)']) expect(html).toContain(part);
    expect(html).not.toMatch(/[A-Z]+_[A-Z]+/);
  });
  it('believes the record of the case more than the entries, and never reads "unknown" as zero', () => {
    const html = show({}, {}, { open_points: 2, approved_calculations: 0 });
    for (const part of ['On record for this case · open points 2, approved calculations 0', 'Open · The case has no open points', 'Open · The calculation is approved']) expect(html).toContain(part);
    expect(show({}, {}, { open_points: 0, approved_calculations: 1 })).not.toContain('Open ·'); expect(show({}, {}, { open_points: null, approved_calculations: null })).not.toContain('On record');
    for (const recorded_case_facts of [{ open_points: 1, approved_calculations: 1 }, { open_points: 0, approved_calculations: 0 }, { open_points: 'none', approved_calculations: 1 }]) expect(show({}, { recorded_case_facts })).toContain('Rerun A29 before review.');
  });
  it('refuses a contradicting or approving answer', () => {
    for (const change of [{ unmet_prerequisites: ['selected_forms'] }, { assembly_readiness: 'BLOCKED' }, { authoritative_approvals_verified: true }, { return_use: 'ALLOWED' }, { missing_forms: ['BASE'] }, { checks: { selected_forms: true } }])
      expect(show({}, change)).toContain('Rerun A29 before review.');
  });
});
