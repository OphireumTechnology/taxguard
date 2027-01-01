import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { DiagnosticsReview, ExceptionsReview, MappingReview, ReleaseReview, RiskReview, canApproveMapping } from '../components/workspace/ReturnEvidenceReviews';
import { runA30FormMapping, runA31ReturnDiagnostics } from '../server/ai/workforce/batches/batch3TaxPreparation';
import { runA32Exception, runA33RiskMateriality, runA37FilingReadiness } from '../server/ai/workforce/batches/batch4ReviewRelease';

// The pages read what the real agents answer. Synthetic data only.
const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'k', tax_year: 2025 };
const docs = ['1', '2', '3', '4', '5'].map(c => ({ ...scope, source_id: 'doc-' + c, document_record_id: 'record-' + c, document_version: 1, source_hash: c.repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
const pin = (n: number) => ({ source_id: docs[n].source_id, document_version: 1, source_hash: docs[n].source_hash });
type Handler = typeof runA30FormMapping;
const advisory = (agent_id: string, run: Handler, payload: Record<string, unknown>, change: Record<string, unknown> = {}, context: Record<string, unknown> = {}) => ({ agent_id, scope, evidence_pins: docs,
  structured_data: { ...JSON.parse(JSON.stringify(run({ scope, evidence: docs, ...context } as unknown as Parameters<Handler>[0], payload).structured_data)), ...change },
  human_review_required: true, authoritative_mutation: false, external_submission_allowed: false }) as never;
const text = (node: React.ReactElement) => renderToStaticMarkup(node).replaceAll('&#x27;', "'").replace(/<!-- -->/g, '');

describe('A30 form lines', () => {
  const version = 'FORM_1040:2025:v1';
  const report = { form_id: 'FORM_1040', tax_year: 2025, snapshot_ref: 'facts-2', schema: { source_id: 'doc-2', version },
    rule_approval: { source_id: 'doc-3', approval_ref: 'ok-1', schema_source_id: 'doc-2', schema_version: version, snapshot_ref: 'facts-2', approved: true },
    lines: [{ fact_key: 'agi_cents', form_line: 'Line 11a', mapping_ref: 'map-1', snapshot_ref: 'facts-2', ...pin(0), value_cents: 1000 }],
    previous_snapshot: { source_id: 'doc-4', snapshot_ref: 'facts-1', schema_version: version, values: { agi_cents: 900 } } };
  const full = { form_id: 'FORM_1040', fact_values: { agi_cents: 1000 }, previous_values: { agi_cents: 900 }, fact_source_ids: { agi_cents: 'doc-1' }, fact_source_versions: { agi_cents: 1 }, mapping_evidence: report };
  const of = (payload: Record<string, unknown> = {}, change = {}) => advisory('A30', runA30FormMapping, { ...full, ...payload }, change);
  const show = (payload: Record<string, unknown> = {}, change = {}) => text(<MappingReview advisory={of(payload, change)} />);
  it('shows a complete draft, open for approval, and changes no return', () => {
    const html = show(); expect(html).toContain('Line 11a · adjusted gross income · 1000 cents (before: 900)'); expect(html).not.toContain('text-amber-300'); expect(html).toContain('It changes no return'); expect(canApproveMapping(of())).toBe(true);
  });
  it('says what is missing in plain words and offers no approval', () => {
    const bare = show({ mapping_evidence: undefined, fact_values: { agi_cents: 1000, total_tax_cents: 5 } });
    for (const part of ['No record of how the lines were filled', 'No line or no usable document: total tax.', 'cannot be approved yet']) expect(bare).toContain(part);
    const wrong = show({ mapping_evidence: { ...report, rule_approval: { ...report.rule_approval, approved: false }, lines: [{ ...report.lines[0], value_cents: 999 }] } });
    for (const part of ['not entered as approved', 'the record shows another amount, line or set of facts']) expect(wrong).toContain(part);
    expect(bare + wrong).not.toMatch(/[A-Z]+_[A-Z]+|_cents/); expect(canApproveMapping(of({ mapping_evidence: undefined }))).toBe(false);
    expect(show({ form_id: 'FORM_1120' , mapping_evidence: undefined })).toContain('no list of lines');
  });
  it('refuses a changed answer', () => {
    for (const change of [{ return_mutated: true }, { return_use: 'ALLOWED' }, { unmapped_keys: ['x'] }, { mapped_lines: [] }]) { expect(show({}, change)).toContain('Rerun A30 before review.'); expect(canApproveMapping(of({}, change))).toBe(false); }
  });
});

describe('A31 check of the draft return', () => {
  const facts = { filing_status: 'SINGLE', taxable_income_cents: 1000, total_tax_cents: 100, has_w2_withholding: true, w2_count: 1, w2_wages_cents: 1500, reported_w2_withholding_cents: 90, has_schedule_c_income: false, schedule_c_attached: false, spouse_present: false };
  const report = { snapshot_ref: 'draft-1', tax_year: 2025, return_form: 'FORM_1040', snapshot: { ...pin(0), facts: { ...facts, schedule_c_count: 0, schedule_c_net_cents: 0 } }, rule_profile: { ...pin(1), profile_version: 'A31_BASELINE_V1' },
    w2_workpapers: [{ ...pin(2), snapshot_ref: 'draft-1', wages_cents: 1500, withholding_cents: 90 }], schedule_c_workpapers: [] };
  const full = { ...facts, snapshot_source_id: 'doc-1', w2_workpapers: [{ source_id: 'doc-3', wages_cents: 1500, withholding_cents: 90 }], diagnostic_evidence: report };
  const show = (payload: Record<string, unknown> = {}, change = {}) => text(<DiagnosticsReview advisory={advisory('A31', runA31ReturnDiagnostics, { ...full, ...payload }, change)} />);
  it('shows an agreement without clearing the official diagnostics', () => {
    const html = show(); expect(html).toContain('the draft return and the work papers agree.'); expect(html).not.toContain('text-amber-300'); expect(html).toContain('only they can be cleared');
  });
  it('names differences and gaps in plain words', () => {
    const html = show({ total_tax_cents: 0, filing_status: undefined, has_schedule_c_income: true });
    for (const part of ['The entries differ from the draft return', 'Business income without a Schedule C', 'Taxable income, but no tax', 'Not entered: filing status', 'Differs from the draft return: filing status, total tax, business income.']) expect(html).toContain(part);
    const bare = show({ diagnostic_evidence: undefined }); expect(bare).toContain('not named with their versions'); expect(html + bare).not.toMatch(/[A-Z]+_[A-Z]+|_cents/); expect(bare).not.toContain('agree.');
  });
  it('refuses a contradicting answer and keeps an older one readable, never as complete', () => {
    for (const change of [{ diagnostic_count: 3 }, { blocking_codes: ['X'] }, { official_diagnostics_cleared: true }, { filing_authorized: true }, { reported_links_match: false }, { diagnostic_evidence: null }]) expect(show({}, change)).toContain('Rerun A31 before review.');
    expect(show({}, { reported_links_match: undefined, diagnostic_evidence: undefined, official_diagnostics_cleared: undefined })).toContain('This older check did not compare work papers.');
  });
});

const counted = (open_points: number | null) => ({ caseRecord: { ...scope, preparationFacts: { open_points, approved_calculations: null } } });
describe('A32 problems and who looks at them', () => {
  const row = { code: 'DIAG_REPORT_W2_TOTAL_MISMATCH', severity: 'INFO', task_id: 'task-1', rule_version: 'v1', failure_ref: 'f-1', ...pin(0) };
  const show = (exceptions: unknown[] = [row], open: number | null = 1, change = {}) => text(<ExceptionsReview advisory={advisory('A32', runA32Exception, { exceptions }, change, counted(open))} />);
  it('names the problem and the person, and closes nothing', () => {
    const html = show();
    for (const part of ['Wages, withholding or the number of W-2 differ from the work papers · critical · goes to a CPA or EA', 'The case has 1 open point on record.', 'do not prove', 'closes nothing']) expect(html).toContain(part);
    expect(html).not.toContain('Not entered'); expect(html).not.toMatch(/[A-Z]+_[A-Z]+|[a-z]+_[a-z]+/);
  });
  it('never shows a short or uncounted list as complete', () => {
    expect(show([], 2)).toContain('The case has 2 open points on record, but this list has only 0.');
    expect(show([], null)).toContain('could not be counted');
    expect(show([{ code: 'LATE_REPLY', severity: 'low' }])).toContain('late reply · low · goes to the reviewer');
    expect(show([{ code: 'LATE_REPLY', severity: 'low' }])).toContain('Not entered: task, version of the rule, reference of the failed check, document with version and checksum.');
  });
  it('refuses a contradicting answer and asks to repeat an older one', () => {
    for (const change of [{ critical_count: 0 }, { assignment_written: true }, { official_exceptions_cleared: true }, { count_gap: 'FEWER_DRAFTS_THAN_RECORDED_OPEN_POINTS' }, { recorded_open_point_count: 3 }, { routed_exceptions: [] }]) expect(show([row], 1, change)).toContain('Rerun A32 before review.');
    expect(show([row], 1, { recorded_open_point_count: undefined, count_gap: undefined })).toContain('This older list was not compared');
  });
});

describe('A33 risk of the case', () => {
  const signals = { gross_income_cents: 1_000_000, disputed_position_cents: 0, has_foreign_reporting: false, open_exceptions: 0 };
  const evidence = { gross_income_cents: pin(0), disputed_position_cents: pin(1), has_foreign_reporting: pin(2) };
  const show = (payload: Record<string, unknown> = {}, open: number | null = 0, change = {}) => text(<RiskReview advisory={advisory('A33', runA33RiskMateriality, { ...signals, risk_signal_evidence: evidence, ...payload }, change, counted(open))} />);
  it('shows a provisional score that approves nothing', () => {
    const html = show(); expect(html).toContain('Provisional score 0 of 100 · level material'); expect(html).toContain('A CPA or EA reviews every case'); expect(html).not.toMatch(/could not be counted|No document|[a-z]+_[a-z]+/);
  });
  it('shows the more careful level and every gap', () => {
    const html = show({ disputed_position_cents: 100_000, open_exceptions: 1, risk_signal_evidence: undefined }, null);
    for (const part of ['level high', 'The two calculations give different levels', 'could not be counted', 'No document named for: gross income, disputed amount, foreign reporting, open points by severity.']) expect(html).toContain(part);
    expect(show({ gross_income_cents: undefined })).toContain('Not entered: gross income.');
    const fewer = show({}, 2); expect(fewer).toContain('The case has 2 open points on record, but 0 were entered.'); expect(fewer).toContain('No score is given.');
  });
  it('refuses a contradicting answer and asks to repeat an older one', () => {
    for (const change of [{ risk_score: 101 }, { risk_score: null }, { risk_tier: 'CRITICAL' }, { risk_tier: 'LOW' }, { auto_approval_permitted: true }, { approved_thresholds_verified: true }, { recorded_open_point_count: 4 }]) expect(show({}, 0, change)).toContain('Rerun A33 before review.');
    expect(show({}, 0, { score_provisional: undefined })).toContain('This older score used only one of the two calculations.');
  });
});

describe('records of the case for the later agents', () => {
  const show = (preparationFacts: unknown) => text(<ReleaseReview advisory={advisory('A37', runA37FilingReadiness, { form_8879_signed: true }, {}, { actor: { uid: 'rev-1', tenant_id: 't', role: 'reviewer', status: 'active' },
    caseRecord: { ...scope, status: 'READY', active_stage: 16, preparer_uid: 'p', reviewer_uid: 'rev-1', client_uid: 'c', preparationFacts } })} />);
  it('shows the counts of the server and what is open', () => {
    const html = show({ open_points: 1, approved_calculations: 1, serious_diagnostics: 0, returns: { current: 2, approved: 2, quality_passed: 1, authorized: 1, released: 1, signed: 0 } });
    for (const part of ['open points 1, serious diagnostics 0, returns 2, approved 2, quality control passed 1, finally authorized 1, released for signature 1, signed 0', 'All signatures are recorded and checked', 'The case has no open points']) expect(html).toContain(part);
    expect(html).not.toMatch(/[a-z]+_[a-z]+/);
  });
  it('does not show an unknown count as zero', () => {
    expect(show({ open_points: null, approved_calculations: null, serious_diagnostics: null, returns: null })).not.toContain('On record');
    expect(show({ open_points: 0, approved_calculations: 0, serious_diagnostics: 0, returns: { current: 0, approved: 0, quality_passed: 0, authorized: 0, released: 0, signed: null } })).toContain('no return');
  });
});
