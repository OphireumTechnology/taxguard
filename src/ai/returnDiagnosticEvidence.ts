import type { AuthorizedDocumentEvidence, WorkforceAgentContext } from '../server/ai/workforce/contracts';

type Dict = Record<string, unknown>;
type DiagnosticIssue = { code: string; severity: 'CRITICAL'; message: string };
type Pin = { source_id: string; document_record_id: string; document_version: number; source_hash: string };
export class ReturnDiagnosticEvidenceError extends Error {
  constructor(readonly code: string, readonly status = 400) { super(code); }
}
const invalid = (): never => { throw new ReturnDiagnosticEvidenceError('DIAG_INVALID_VERSIONED_REPORT'); };
function record(value: unknown, keys: readonly string[]): Dict {
  if (!value || typeof value !== 'object' || Array.isArray(value) ||
      Object.keys(value).length !== keys.length || keys.some(k => !Object.hasOwn(value, k))) return invalid();
  return value as Dict;
}
function ref(value: unknown): string {
  if (typeof value !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9_.:/-]{0,127}$/.test(value)) return invalid();
  return value;
}
function integer(value: unknown, signed = false): number {
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || (!signed && value < 0)) return invalid();
  return value;
}
function bool(value: unknown): boolean {
  if (typeof value !== 'boolean') return invalid();
  return value;
}
function add(a: number, b: number): number { return integer(a + b, true); }
const pinKeys = ['source_id', 'document_version', 'source_hash'] as const;
const factKeys = ['filing_status', 'taxable_income_cents', 'total_tax_cents', 'has_w2_withholding', 'w2_count',
  'w2_wages_cents', 'reported_w2_withholding_cents', 'has_schedule_c_income', 'schedule_c_attached', 'spouse_present',
  'schedule_c_count', 'schedule_c_net_cents'] as const;
const legacyFactKeys = factKeys.filter(k => k !== 'schedule_c_count' && k !== 'schedule_c_net_cents');

/** Metadata-only reconciliation. A verified document pin is not verification of the caller's transcription
 * or the tax authority of a rule profile. These checks cannot clear the authoritative case diagnostics. */
export function evaluateReturnDiagnosticEvidence(ctx: Pick<WorkforceAgentContext, 'scope' | 'evidence'>,
  payload: Readonly<Dict>) {
  const report = payload.diagnostic_evidence;
  const issues: DiagnosticIssue[] = [];
  const issue = (code: string, message: string) => { issues.push({ code, severity: 'CRITICAL', message }); };
  if (report === undefined) {
    issue('DIAG_VERSIONED_REPORT_REQUIRED', 'Attach a versioned draft snapshot, diagnostic profile and linked workpapers.');
    return { issues, pins: [] as Pin[], report: null, linksMatch: false };
  }
  const raw = record(report, ['snapshot_ref', 'tax_year', 'return_form', 'snapshot', 'rule_profile', 'w2_workpapers', 'schedule_c_workpapers']);
  const snapshotRef = ref(raw.snapshot_ref);
  const year = integer(raw.tax_year);
  const form = ref(raw.return_form);
  if (year !== ctx.scope.tax_year) throw new ReturnDiagnosticEvidenceError('DIAG_REPORT_SCOPE_MISMATCH', 403);
  if (form !== 'FORM_1040' || ![2024, 2025].includes(year))
    issue('DIAG_REPORT_UNSUPPORTED_CONTEXT', 'This versioned diagnostic profile is limited to FORM_1040 for 2024/2025.');
  const pins: Pin[] = [];
  function pin(row: Dict): Pin {
    const source = ref(row.source_id);
    const version = integer(row.document_version);
    if (version < 1 || typeof row.source_hash !== 'string' || !/^[0-9a-f]{64}$/.test(row.source_hash)) return invalid();
    const matches = ctx.evidence.filter(e => e.source_id === source);
    const e: AuthorizedDocumentEvidence | undefined = matches[0];
    if (matches.length !== 1 || !e || e.tenant_id !== ctx.scope.tenant_id || e.client_id !== ctx.scope.client_id ||
        e.tax_case_id !== ctx.scope.tax_case_id || e.tax_year !== ctx.scope.tax_year ||
        e.document_status !== 'VERIFIED' || e.quarantine_status !== 'CLEAN' ||
        typeof e.document_record_id !== 'string' || !e.document_record_id.trim() ||
        !Number.isSafeInteger(e.document_version) || e.document_version < 1 || !/^[0-9a-f]{64}$/.test(e.source_hash))
      throw new ReturnDiagnosticEvidenceError('DIAG_REPORT_SOURCE_UNAVAILABLE', 403);
    if (e.document_version !== version || e.source_hash !== row.source_hash)
      throw new ReturnDiagnosticEvidenceError('DIAG_REPORT_STALE_PIN', 409);
    if (pins.some(p => p.source_id === source || p.document_record_id === e.document_record_id || p.source_hash === e.source_hash))
      throw new ReturnDiagnosticEvidenceError('DIAG_REPORT_REUSED_EVIDENCE', 400);
    const result = { source_id: source, document_record_id: e.document_record_id, document_version: version, source_hash: e.source_hash };
    pins.push(result);
    return result;
  }
  function rows(value: unknown): unknown[] {
    if (!Array.isArray(value) || value.length > 100) return invalid();
    return Array.from(value);
  }
  const snapshot = record(raw.snapshot, [...pinKeys, 'facts']);
  const snapshotPin = pin(snapshot);
  const f = record(snapshot.facts, factKeys);
  const status = ref(f.filing_status);
  if (!['SINGLE', 'S', 'MFJ', 'MFS', 'HOH', 'QSS', 'QW'].includes(status)) return invalid();
  const facts = {
    filing_status: status, taxable_income_cents: integer(f.taxable_income_cents),
    total_tax_cents: integer(f.total_tax_cents), has_w2_withholding: bool(f.has_w2_withholding),
    w2_count: integer(f.w2_count), w2_wages_cents: integer(f.w2_wages_cents),
    reported_w2_withholding_cents: integer(f.reported_w2_withholding_cents),
    has_schedule_c_income: bool(f.has_schedule_c_income), schedule_c_attached: bool(f.schedule_c_attached),
    spouse_present: bool(f.spouse_present), schedule_c_count: integer(f.schedule_c_count),
    schedule_c_net_cents: integer(f.schedule_c_net_cents, true),
  };
  if (facts.w2_count > 100 || facts.schedule_c_count > 100) return invalid();
  const rule = record(raw.rule_profile, [...pinKeys, 'profile_version']);
  const rulePin = pin(rule);
  const profileVersion = ref(rule.profile_version);
  if (profileVersion !== 'A31_BASELINE_V1')
    issue('DIAG_REPORT_UNSUPPORTED_PROFILE', 'Diagnostic profile version does not match the implemented baseline checks.');
  const mismatchedFacts = legacyFactKeys.filter(k => {
    if (payload[k] === undefined && ((k === 'spouse_present' && facts.filing_status !== 'MFJ') ||
      (k === 'schedule_c_attached' && !facts.has_schedule_c_income && !facts.schedule_c_attached))) return false;
    return payload[k] !== facts[k];
  });
  if (payload.snapshot_source_id !== snapshotPin.source_id || mismatchedFacts.length)
    issue('DIAG_REPORT_SNAPSHOT_MISMATCH', 'Submitted inputs do not match the reported draft snapshot facts.');
  let w2Wages = 0, w2Withholding = 0, cNet = 0;
  let wrongSnapshot = false, cMismatch = false;
  const w2 = rows(raw.w2_workpapers).map(v => {
    const row = record(v, [...pinKeys, 'snapshot_ref', 'wages_cents', 'withholding_cents']);
    const p = pin(row);
    const binding = ref(row.snapshot_ref);
    if (binding !== snapshotRef) wrongSnapshot = true;
    const wages = integer(row.wages_cents), withholding = integer(row.withholding_cents);
    w2Wages = add(w2Wages, wages); w2Withholding = add(w2Withholding, withholding);
    return { ...p, snapshot_ref: binding, wages_cents: wages, withholding_cents: withholding };
  });
  const cRows = rows(raw.schedule_c_workpapers).map(v => {
    const row = record(v, [...pinKeys, 'snapshot_ref', 'gross_income_cents', 'total_expenses_cents', 'reported_net_cents']);
    const p = pin(row);
    const binding = ref(row.snapshot_ref);
    if (binding !== snapshotRef) wrongSnapshot = true;
    const gross = integer(row.gross_income_cents), expenses = integer(row.total_expenses_cents);
    const net = integer(row.reported_net_cents, true), calculated = add(gross, -expenses);
    if (net !== calculated) cMismatch = true;
    cNet = add(cNet, calculated);
    return { ...p, snapshot_ref: binding, gross_income_cents: gross, total_expenses_cents: expenses,
      reported_net_cents: net, calculated_net_cents: calculated };
  });
  if (wrongSnapshot) issue('DIAG_REPORT_WORKPAPER_SNAPSHOT_MISMATCH', 'At least one workpaper references another return snapshot.');
  const legacyRows = payload.w2_workpapers;
  if (!Array.isArray(legacyRows) || legacyRows.length !== w2.length ||
      w2.some(row => !legacyRows.some(v => v && typeof v === 'object' &&
        v.source_id === row.source_id && v.wages_cents === row.wages_cents && v.withholding_cents === row.withholding_cents)))
    issue('DIAG_REPORT_W2_LINK_MISMATCH', 'The reported W-2 links and submitted rows do not agree.');
  if (w2.length !== facts.w2_count || w2Wages !== facts.w2_wages_cents ||
      w2Withholding !== facts.reported_w2_withholding_cents || (w2Withholding > 0) !== facts.has_w2_withholding)
    issue('DIAG_REPORT_W2_TOTAL_MISMATCH', 'Reconcile reported W-2 wages, withholding and count with versioned workpapers.');
  if (cMismatch || cRows.length !== facts.schedule_c_count || cNet !== facts.schedule_c_net_cents ||
      (cRows.length > 0) !== facts.schedule_c_attached || (facts.has_schedule_c_income && !cRows.length) ||
      (cNet > 0 && !facts.has_schedule_c_income))
    issue('DIAG_REPORT_SCHEDULE_C_MISMATCH', 'Reconcile Schedule C workpaper net amounts, schedule count and attachment.');
  return { issues, pins, linksMatch: issues.length === 0, report: {
    snapshot_ref: snapshotRef, tax_year: year, return_form: form, snapshot: { ...snapshotPin, facts },
    rule_profile: { ...rulePin, profile_version: profileVersion }, w2_workpapers: w2, schedule_c_workpapers: cRows,
    w2_wages_sum_cents: w2Wages, w2_withholding_sum_cents: w2Withholding, schedule_c_net_sum_cents: cNet,
    mismatched_snapshot_fields: mismatchedFacts,
  } };
}
