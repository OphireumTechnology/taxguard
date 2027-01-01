import { checkFormMappingEvidence, mappingProposalApproval } from '../../ai/formMappingEvidence';
import { canonical } from '../../ai/planningComparison';
import type { ClientWorkforceAdvisory } from '../../services/aiWorkforceService';

type Advisory = Pick<ClientWorkforceAdvisory, 'agent_id' | 'scope' | 'structured_data' | 'evidence_pins' | 'human_review_required' | 'authoritative_mutation' | 'external_submission_allowed'>;
type Pins = Parameters<typeof checkFormMappingEvidence>[5];
const same = (a: unknown, b: unknown) => JSON.stringify(canonical(a)) === JSON.stringify(canonical(b));
const list = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string');
const advisoryOnly = (adv: Advisory) => adv.human_review_required === true && adv.authoritative_mutation === false && adv.external_submission_allowed === false && Boolean(adv.structured_data);
const Amber = ({ title, items }: { title: string; items: string[] }) => items.length === 0 ? null :
  <><p className="text-amber-300">{title}</p><ul className="text-amber-300">{items.map(x => <li key={x}>{x}</li>)}</ul></>;

const FIELD: Record<string, string> = { w2_wages_cents: 'wages (W-2)', taxable_interest_cents: 'taxable interest', ordinary_dividends_cents: 'ordinary dividends', agi_cents: 'adjusted gross income', deduction_cents: 'deduction',
  taxable_income_cents: 'taxable income', total_tax_cents: 'total tax', filing_status: 'filing status', has_w2_withholding: 'withholding from wages', w2_count: 'number of W-2', reported_w2_withholding_cents: 'withholding',
  has_schedule_c_income: 'business income', schedule_c_attached: 'Schedule C attached', spouse_present: 'spouse on record', snapshot_source_id: 'document of the draft return', w2_workpapers: 'W-2 work papers' };
const field = (key: string) => FIELD[key] ?? key.replace(/_cents$/, '').replaceAll('_', ' ');
const MAPPING_ISSUES: Record<string, string> = { MAPPING_EVIDENCE_REQUIRED: 'No record of how the lines were filled', SCHEMA_VERSION_UNSUPPORTED_OR_CHANGED: 'The list of form lines has another version', MAPPING_APPROVAL_NOT_REPORTED: 'The rules for the lines are not entered as approved',
  MAPPING_APPROVAL_CONTEXT_MISMATCH: 'The approval belongs to other facts or another version', SCHEMA_APPROVAL_SOURCE_REUSED: 'The approval needs its own document', PREVIOUS_SNAPSHOT_CONTEXT_MISMATCH: 'The earlier draft does not belong to this one',
  PREVIOUS_SNAPSHOT_SOURCE_REUSED: 'The earlier draft needs its own document', MAPPING_REPORT_HAS_UNSTAGED_LINES: 'The record names a line that is not filled here', PREVIOUS_SNAPSHOT_HAS_UNSTAGED_LINES: 'The earlier draft has a line that is missing here',
  UNRESOLVED_FORM_FIELDS: 'Some entries have no line yet', LINE_MAPPING_EVIDENCE_INCOMPLETE: 'A line has no complete record' };
const LINE_GAPS: Record<string, string> = { STAGED_LINE_INVALID: 'the line does not fit the form', LINE_MAPPING_REPORT_REQUIRED: 'no record for this line', LINE_MAPPING_CONTEXT_MISMATCH: 'the record shows another amount, line or set of facts',
  LINE_FACT_PIN_MISMATCH: 'the record names another document or version', LINE_SOURCE_REUSES_PREREQUISITE: 'the amount needs its own document', PREVIOUS_VALUE_UNVERIFIED: 'the earlier amount is not proven', PREVIOUS_VALUE_CONFLICT: 'the earlier draft had an amount' };
type Mapped = { fact_key: string; form_line: string; value: number; previous_value: number | null };

/** The same calculation as on the server, so a changed or contradicting answer is not shown as a result. */
export function mappingDetails(adv: Advisory) {
  const d = adv.structured_data, stored = d?.mapping_evidence as { report?: unknown } | undefined;
  if (adv.agent_id !== 'A30' || !advisoryOnly(adv) || d.return_mutated !== false || d.return_use !== 'BLOCKED' || typeof d.form_id !== 'string' || !stored || !Array.isArray(d.mapped_lines) || !list(d.unmapped_keys)) return null;
  try {
    const check = checkFormMappingEvidence(stored.report ?? undefined, d.form_id, adv.scope.tax_year, d.mapped_lines, d.unmapped_keys, adv.evidence_pins as unknown as Pins);
    return same(check, stored) ? { lines: d.mapped_lines as Mapped[], unmapped: d.unmapped_keys, supported: d.schema_version !== null, ...check } : null;
  } catch { return null; }
}
export const canApproveMapping = (adv: Advisory) => mappingProposalApproval(adv.structured_data, adv.scope.tax_year, adv.evidence_pins as unknown as Pins);

export function MappingReview({ advisory }: { advisory: Advisory }) {
  const d = mappingDetails(advisory);
  if (!d) return <p role="alert">These form lines are inconsistent. Rerun A30 before review.</p>;
  return <section aria-label="Form lines">
    {!d.supported && <p className="text-amber-300">There is no list of lines for this form and year. Fill it in by hand.</p>}
    {d.lines.length > 0 && <ul>{d.lines.map(row => {
      const gaps = d.line_checks.find(c => c.fact_key === row.fact_key)?.gaps ?? [];
      return <li key={row.fact_key} className={gaps.length ? 'text-amber-300' : undefined}>{row.form_line} · {field(row.fact_key)} · {row.value} cents{row.previous_value === null ? '' : row.previous_value === row.value ? ' (unchanged)' : ` (before: ${row.previous_value})`}{gaps.length > 0 && ` · ${gaps.map(g => LINE_GAPS[g] ?? g).join(', ')}`}</li>;
    })}</ul>}
    {d.unmapped.length > 0 && <p className="text-amber-300">No line or no usable document: {d.unmapped.map(field).join(', ')}.</p>}
    <Amber title="Still open:" items={d.issues.map(x => MAPPING_ISSUES[x] ?? x)} />
    {!canApproveMapping(advisory) && <p role="status" className="text-amber-300">These lines cannot be approved yet. Add what is missing and rerun A30.</p>}
    <p>Approval accepts this draft only. It changes no return and does not confirm the tax rules behind the lines.</p>
  </section>;
}

const DIAGNOSTIC: Record<string, string> = { DIAG_VERSIONED_REPORT_REQUIRED: 'The draft return and its work papers are not named with their versions', DIAG_REPORT_UNSUPPORTED_CONTEXT: 'Only Form 1040 for 2024 and 2025 can be checked', DIAG_REPORT_UNSUPPORTED_PROFILE: 'The list of checks has another version',
  DIAG_REPORT_SNAPSHOT_MISMATCH: 'The entries differ from the draft return', DIAG_REPORT_WORKPAPER_SNAPSHOT_MISMATCH: 'A work paper belongs to another draft', DIAG_REPORT_W2_LINK_MISMATCH: 'The W-2 work papers differ from the entries',
  DIAG_REPORT_W2_TOTAL_MISMATCH: 'Wages, withholding or the number of W-2 differ from the work papers', DIAG_REPORT_SCHEDULE_C_MISMATCH: 'Schedule C differs from its work papers', DIAG_W2_WAGE_MISMATCH: 'Wages differ from the W-2 work papers',
  DIAG_W2_MISMATCH: 'The W-2 work papers do not agree with the withholding or the number of W-2', DIAG_MISSING_SCHEDULE_C: 'Business income without a Schedule C', DIAG_WITHHOLDING_WITHOUT_W2: 'Withholding from wages without a W-2',
  DIAG_MFJ_MISSING_SPOUSE: 'Married filing jointly without a spouse on record', DIAG_ZERO_TAX_ON_POSITIVE_INCOME: 'Taxable income, but no tax. Check credits and capital gains' };
type Diagnostic = { code: string; severity: string; message: string };
export function diagnosticsDetails(adv: Advisory) {
  const d = adv.structured_data, rows = d?.diagnostics, missing = d?.missing_inputs;
  if (adv.agent_id !== 'A31' || !advisoryOnly(adv) || d.filing_authorized !== false || !Array.isArray(rows) || !list(missing) || !list(d.blocking_codes) || !list(d.warning_codes) ||
      !rows.every((r): r is Diagnostic => typeof r?.code === 'string' && ['CRITICAL', 'WARNING'].includes(r.severity))) return null;
  const codes = (severity: string) => rows.filter(r => r.severity === severity).map(r => r.code);
  const evidence = d.diagnostic_evidence as { mismatched_snapshot_fields?: unknown } | null | undefined, has = (code: string) => rows.some(r => r.code === code);
  if (d.diagnostic_count !== rows.length || d.blocking_count !== codes('CRITICAL').length || !same(codes('CRITICAL'), d.blocking_codes) || !same(codes('WARNING'), d.warning_codes) ||
      (missing.length > 0) !== has('DIAG_INCOMPLETE')) return null;
  // Answers from before the work papers were compared have no such record. They stay readable, but are never called complete.
  const old = d.reported_links_match === undefined;
  if (!old && (d.official_diagnostics_cleared !== false || d.source_contents_verified !== false || d.diagnostic_profile_verified !== false || (evidence === null) !== has('DIAG_VERSIONED_REPORT_REQUIRED') ||
      d.reported_links_match !== !rows.some(r => r.code.startsWith('DIAG_REPORT_') || r.code === 'DIAG_VERSIONED_REPORT_REQUIRED'))) return null;
  const differ = evidence?.mismatched_snapshot_fields ?? [];
  return list(differ) ? { rows, missing, differ, old } : null;
}
export function DiagnosticsReview({ advisory }: { advisory: Advisory }) {
  const d = diagnosticsDetails(advisory);
  if (!d) return <p role="alert">This check of the return is inconsistent. Rerun A31 before review.</p>;
  const say = (severity: string) => d.rows.filter(r => r.severity === severity && r.code !== 'DIAG_INCOMPLETE').map(r => DIAGNOSTIC[r.code] ?? r.message);
  return <section aria-label="Check of the draft return">
    <Amber title="Has to be solved:" items={say('CRITICAL')} />
    <Amber title="Look at this:" items={say('WARNING')} />
    {d.missing.length > 0 && <p className="text-amber-300">Not entered: {d.missing.map(field).join(', ')}.</p>}
    {d.differ.length > 0 && <p className="text-amber-300">Differs from the draft return: {d.differ.map(field).join(', ')}.</p>}
    {d.old && <p className="text-amber-300">This older check did not compare work papers. Rerun A31.</p>}
    {!d.rows.length && !d.old && <p>The entries, the draft return and the work papers agree.</p>}
    <p>Entered figures are compared. The official diagnostics run on the page of the case, and only they can be cleared.</p>
  </section>;
}

const ROUTE_GAPS: Record<string, string> = { TASK_REFERENCE: 'task', RULE_VERSION: 'version of the rule', FAILURE_REFERENCE: 'reference of the failed check', CURRENT_EVIDENCE_PIN: 'document with version and checksum' };
type Route = { code: string; severity: string; blocking: boolean; routed_to_role: string; next_step: string; missing_metadata?: string[] };
const whole = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const points = (n: number) => `${n} open point${n === 1 ? '' : 's'}`;
/** null: the answer contradicts itself. `old`: from before the server counted the open points of the case. */
export function exceptionDetails(adv: Advisory) {
  const d = adv.structured_data, rows = d?.routed_exceptions;
  if (adv.agent_id !== 'A32' || !advisoryOnly(adv) || d.assignment_written !== false || !Array.isArray(rows) ||
      !rows.every((r): r is Route => typeof r?.code === 'string' && typeof r.severity === 'string' && typeof r.next_step === 'string' && r.auto_resolved === false &&
        r.blocking === ['HIGH', 'CRITICAL'].includes(r.severity) && r.routed_to_role === (r.severity === 'CRITICAL' ? 'CPA_EA' : 'REVIEWER')) ||
      d.critical_count !== rows.filter(r => r.blocking).length) return null;
  const old = d.recorded_open_point_count === undefined, recorded = d.recorded_open_point_count ?? null;
  if (old) return { rows, recorded: null, old };
  const gap = recorded === null ? 'RECORDED_COUNT_UNAVAILABLE' : whole(recorded) && rows.length < recorded ? 'FEWER_DRAFTS_THAN_RECORDED_OPEN_POINTS' : null;
  if ((recorded !== null && !whole(recorded)) || d.count_gap !== gap || d.official_exceptions_cleared !== false || d.official_exception_coverage_verified !== false || !rows.every(r => list(r.missing_metadata))) return null;
  return { rows, recorded: recorded as number | null, old };
}
export function ExceptionsReview({ advisory }: { advisory: Advisory }) {
  const d = exceptionDetails(advisory);
  if (!d) return <p role="alert">This list of problems is inconsistent. Rerun A32 before review.</p>;
  return <section aria-label="Problems and who looks at them">
    {d.rows.length > 0 && <ul>{d.rows.map((r, i) => <li key={i} className={r.blocking ? 'text-amber-300' : undefined}>{DIAGNOSTIC[r.code.toUpperCase()] ?? r.code.replaceAll('_', ' ').toLowerCase()} · {r.severity.toLowerCase()} · goes to {r.routed_to_role === 'CPA_EA' ? 'a CPA or EA' : 'the reviewer'} · {r.next_step}{r.missing_metadata?.length ? ` Not entered: ${r.missing_metadata.map(x => ROUTE_GAPS[x] ?? x).join(', ')}.` : ''}</li>)}</ul>}
    {d.old ? <p className="text-amber-300">This older list was not compared with the open points of the case. Rerun A32.</p>
      : d.recorded === null ? <p className="text-amber-300">The open points of the case could not be counted.</p>
      : d.rows.length < d.recorded ? <p className="text-amber-300">The case has {points(d.recorded)} on record, but this list has only {d.rows.length}.</p>
      : <p>The case has {points(d.recorded)} on record. Equal numbers do not prove that they are the same problems.</p>}
    <p>This list assigns nothing and closes nothing. Open points are recorded and closed on the page of the case.</p>
  </section>;
}

const TIERS = ['LOW', 'MATERIAL', 'HIGH', 'CRITICAL'], tierRank = (v: unknown) => TIERS.indexOf(v as string);
const SIGNAL: Record<string, string> = { gross_income_cents: 'gross income', disputed_position_cents: 'disputed amount', has_foreign_reporting: 'foreign reporting', open_exceptions: 'number of open points', open_exceptions_by_severity: 'open points by severity' };
/** null: the answer contradicts itself. The tier must be the more careful one of both calculations. */
export function riskDetails(adv: Advisory) {
  const d = adv.structured_data;
  if (adv.agent_id !== 'A33' || !advisoryOnly(adv) || d.auto_approval_permitted !== false || d.human_review_required !== true) return null;
  const old = d.score_provisional === undefined, missing = d.missing_inputs ?? [], unproven = d.missing_signal_evidence ?? [], score = d.risk_score ?? null;
  if (!list(missing) || !list(unproven) || (score === null) !== (missing.length > 0) || (score !== null && !(whole(score) && score <= 100 && tierRank(d.risk_tier) > 0))) return null;
  const recorded = d.recorded_open_point_count ?? null, entered = d.entered_open_point_count ?? null;
  if (old) return { score: score as number | null, tier: score === null ? null : d.risk_tier as string, missing, unproven, recorded: null, entered: null, differ: false, old };
  const r = (d.rationale ?? null) as Record<string, unknown> | null;
  const gap = recorded === null ? 'RECORDED_COUNT_UNAVAILABLE' : whole(entered) && entered < (recorded as number) ? 'FEWER_ENTERED_THAN_RECORDED' : null;
  if ((recorded !== null && !whole(recorded)) || (entered !== null && !whole(entered)) || d.count_gap !== gap || (gap === 'FEWER_ENTERED_THAN_RECORDED' && score !== null) ||
      d.score_provisional !== true || d.risk_signals_verified !== false || d.approved_thresholds_verified !== false) return null;
  if (score !== null && (!r || r.absolute_score !== score || tierRank(r.absolute_tier) < 1 || (r.relative_tier !== null && tierRank(r.relative_tier) < 0) ||
      tierRank(d.risk_tier) !== Math.max(tierRank(r.absolute_tier), r.relative_tier === null ? 2 : tierRank(r.relative_tier)))) return null;
  return { score: score as number | null, tier: score === null ? null : d.risk_tier as string, missing, unproven, recorded: recorded as number | null, entered: entered as number | null, differ: score !== null && r!.requires_reconciliation === true, old };
}
export function RiskReview({ advisory }: { advisory: Advisory }) {
  const d = riskDetails(advisory);
  if (!d) return <p role="alert">This risk score is inconsistent. Rerun A33 before review.</p>;
  const fewer = d.recorded !== null && d.entered !== null && d.entered < d.recorded;
  return <section aria-label="Risk of the case">
    {d.score === null ? <p className="text-amber-300">No score is given.</p> : <p className={tierRank(d.tier) > 1 ? 'text-amber-300' : undefined}>Provisional score {d.score} of 100 · level {d.tier!.toLowerCase()}</p>}
    {fewer ? <p className="text-amber-300">The case has {points(d.recorded!)} on record, but {d.entered} were entered.</p>
      : d.missing.length > 0 && <p className="text-amber-300">Not entered: {d.missing.map(x => SIGNAL[x] ?? x).join(', ')}.</p>}
    {d.old ? <p className="text-amber-300">This older score used only one of the two calculations. Rerun A33.</p>
      : d.recorded === null && <p className="text-amber-300">The open points of the case could not be counted.</p>}
    {d.differ && <p className="text-amber-300">The two calculations give different levels. The more careful one counts.</p>}
    {d.unproven.length > 0 && <p className="text-amber-300">No document named for: {d.unproven.map(x => SIGNAL[x] ?? x).join(', ')}.</p>}
    <p>The limits behind this score are not approved by a CPA. A CPA or EA reviews every case, whatever the score.</p>
  </section>;
}

const CHECKS: Record<string, string> = { second_level_review_signed: 'The return is approved by a second person', zero_critical_diagnostics: 'No serious diagnostics', reconciliations_tied: 'The reconciliations agree', citations_verified: 'The sources of law are checked',
  zero_open_exceptions: 'The case has no open points', reviewed_snapshot_supplied: 'The reviewed return and its version are named', reviewed_version_matches: 'The named version is the current document', independent_review_assignment: 'Preparer and reviewer are two people',
  case_available: 'The case is open for work', qc_approved: 'Quality control has passed', taxpayer_identity_verified: 'The identity of the taxpayer is checked', final_return_locked: 'The final authorization is recorded', consent_current: 'The consent belongs to this version',
  package_current: 'The signature package is released for this version', package_in_window: 'The signature package has not expired', sources_supplied: 'Return, package and consent name a document', approved_version_matches: 'The approved version is the current document',
  form_8879_signed: 'All signatures are recorded and checked', cpa_release_recorded: 'The final authorization is recorded', zero_blocking_diagnostics: 'No serious diagnostics', zero_open_points: 'The case has no open points', filing_authorization_confirmed: 'The permission to file is confirmed',
  package_validated: 'The package is checked', evidence_supplied: 'Every record names a document', versions_match: 'All records belong to the same version', case_ready: 'The case is ready', return_version_current: 'The version is the current document',
  PACKAGE_REFERENCE_REQUIRED: 'Name the package and its version', A37_READINESS_REQUIRED: 'The check before filing (A37) is not entered as passed', STALE_PACKAGE: 'The package has a newer version', CASE_NOT_READY: 'The case is not ready',
  CASE_RECORDS_INCOMPLETE: 'Open points, diagnostics, authorization or signatures are not finished', EXPLICIT_FILER_AUTHORIZATION_REQUIRED: 'A person who may file has to decide' };
type Returns = Record<'current' | 'approved' | 'quality_passed' | 'authorized' | 'released' | 'signed', number | null>;
/** What the server counted in the records of the case, and what is still open. null: nothing readable. */
function releaseDetails(adv: Advisory) {
  const d = adv.structured_data, facts = (d?.recorded_case_facts ?? null) as Record<string, unknown> | null, open = [d?.failed_checks, d?.unmet_prerequisites, d?.unmet_gates, d?.blockers].find(list) ?? [];
  const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0, returns = (facts?.returns ?? null) as Returns | null, rows: string[] = [];
  if (facts) for (const [key, label] of [['open_points', 'open points'], ['serious_diagnostics', 'serious diagnostics']] as const) if (count(facts[key])) rows.push(`${label} ${facts[key]}`);
  if (returns && count(returns.current)) rows.push(returns.current === 0 ? 'no return' : [`returns ${returns.current}`, ...([['approved', 'approved'], ['quality_passed', 'quality control passed'], ['authorized', 'finally authorized'], ['released', 'released for signature'], ['signed', 'signed']] as const)
    .filter(([key]) => count(returns[key])).map(([key, label]) => `${label} ${returns[key]}`)].join(', '));
  return { open, rows };
}
export function ReleaseReview({ advisory }: { advisory: Advisory }) {
  const d = releaseDetails(advisory);
  if (!d.open.length && !d.rows.length) return null;
  return <section aria-label="Records of the case">
    {d.rows.length > 0 && <p>On record for this case · {d.rows.join(', ')}</p>}
    <Amber title="Still open:" items={d.open.map(x => CHECKS[x] ?? x)} />
    <p>A record counts more than an entry. Approvals, signatures and filing are decided on the pages of the case, not here.</p>
  </section>;
}
