import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export const AUTHORITY_LEVELS = ['AUTHORITATIVE', 'SECONDARY', 'INTERNAL_GUIDANCE', 'AI_INFERENCE'] as const;
export type AuthorityLevel = (typeof AUTHORITY_LEVELS)[number];

export const AUTHORITY_LABELS: Record<AuthorityLevel, string> = {
  AUTHORITATIVE: 'Authoritative law / IRS guidance',
  SECONDARY: 'Secondary commentary',
  INTERNAL_GUIDANCE: 'Internal practice guidance',
  AI_INFERENCE: 'AI inference (non-authoritative)',
};

export const AUTHORITY_TYPES = [
  'irc_section',
  'treasury_regulation',
  'revenue_ruling',
  'revenue_procedure',
  'notice',
  'publication',
  'form_instructions',
  'state_statute',
] as const;

export const CONCLUSION_TYPES = [
  'INCOME_INCLUSION',
  'DEDUCTION_ELIGIBILITY',
  'CREDIT_ELIGIBILITY',
  'FILING_STATUS',
  'ELECTION',
  'BASIS_DETERMINATION',
  'OTHER',
] as const;

export const RETURN_PROBLEM_LABELS: Record<string, string> = {
  STALE_MAPPING: 'Underlying form mapping is stale',
  DIAGNOSTIC_BLOCKER: 'Case has blocking diagnostics',
  UNVERIFIED_CALCULATIONS: 'Return calculations have not been verified',
  CALCULATION_DISCREPANCY: 'Calculated line differs from verified rule output',
};

export const RETURN_RISK_REASON_LABELS: Record<string, string> = {
  RETURN_HUMAN_REVIEW_REQUIRED: 'Independent human review required.',
  UNSUPPORTED_POSITION: 'One or more positions lack verified support.',
  HIGH_MATERIALITY: 'Amount at stake exceeds practice materiality threshold.',
  MISSING_POLICY: 'No approved materiality policy configured.',
  CALCULATION_DISCREPANCY: 'Calculation verification found a discrepancy.',
};

export const RISK_OUTCOME_LABELS: Record<string, string> = {
  HUMAN_REVIEW_REQUIRED: 'Human review required',
  BLOCKED: 'Blocked',
  CLEARED_FOR_REVIEW: 'Cleared for reviewer',
};

export const RISK_REASON_LABELS: Record<string, string> = {
  NO_APPROVED_POLICY: 'No approved materiality policy is in effect.',
  ABOVE_MATERIALITY: 'Amount exceeds practice materiality threshold.',
  UNSUPPORTED_POSITION: 'A position lacks verified support.',
};

export type ConclusionLinkType = 'EVIDENCE' | 'CALCULATION' | 'RESEARCH' | 'WORKPAPER';
export type FinalOutcome = 'AUTHORIZED' | 'DECLINED';

export interface CalculationRun {
  run_id: string;
  created_at: string;
  synthetic?: boolean;
  outputs: Record<string, unknown>;
  status: string;
  review_note?: string | null;
  requested_by: string;
  reviewed_by?: string | null;
}

export interface RunLineage {
  recorded: boolean;
  complete: boolean;
  citations: Array<{
    factPath: string;
    value?: string | number | boolean | null;
    ref: string;
    resolution: Record<string, unknown>;
  }>;
}

export interface TaxConclusion {
  conclusionId: string;
  type: string;
  version: number;
  status: string;
  statement: string;
  amount?: string | null;
  preparedBy: string;
  reviewedBy?: string | null;
  reviewNote?: string | null;
  stale: Array<{ type: ConclusionLinkType; ref: string; reason: string }>;
}

export interface ConclusionInput {
  type: string;
  statement: string;
  amount?: string | null;
  links: Array<{ type: ConclusionLinkType; ref: string }>;
}

export interface ConclusionReadiness {
  ready: boolean;
  conclusions: number;
  blockers: Array<{ conclusionId: string; version: number; reasons: string[] }>;
}

export interface ConclusionTrace {
  conclusion: TaxConclusion;
  sources: Array<{
    type: ConclusionLinkType;
    ref: string;
    snapshot: Record<string, unknown>;
    current: Record<string, unknown>;
    detail?: {
      outputs?: Record<string, unknown>;
      inputs?: Array<{ factPath: string; value: unknown; ref: string; resolution: Record<string, unknown> }>;
      question?: string;
      citations?: Array<{ authorityLevel: string; sourceId?: string; reference?: string }>;
    };
  }>;
  versions: Array<{ conclusionId: string; version: number; status: string; reviewedBy?: string | null }>;
  audit: Array<{ action: string; version?: number; actorUid: string; at: string }>;
  formLines: Array<{ formId: string; line: string }>;
}

export interface FormRule {
  ruleId: string;
  status: string;
  returnFamily: string;
  formId: string;
  formVersion: string;
  version: number;
  lines: number;
  jurisdiction: string;
  jurisdictionCode: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
}

export interface FormMapping {
  mappingId: string;
  formId: string;
  formVersion: string;
  version: number;
  status: string;
  mappedBy: string;
  createdAt: string;
  ruleVersion: number;
  ruleSha256: string;
  replayed?: boolean;
  stale: Array<Record<string, unknown>>;
  missing: Array<{ line: string }>;
  values?: Array<{
    schedule: string;
    line: string;
    field: string;
    value: string;
    valueType: string;
    sources: Array<{
      conclusionId: string;
      conclusionVersion: number;
      conclusionType: string;
      value: string;
      runId: string;
      ruleSetId: string;
      ruleSetVersion: number;
      ruleSetSha256: string;
      evidence: Array<{ ref: string }>;
    }>;
  }>;
}

export interface ReturnTemplate {
  templateRuleId: string;
  templateId: string;
  status: string;
  returnFamily: string;
  version: number;
  forms: number;
  jurisdiction: string;
  jurisdictionCode: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
}

export interface ReturnVersion {
  returnVersionId: string;
  caseId?: string;
  taxYear?: number;
  templateId: string;
  version: number;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RETURNED' | 'SUPERSEDED';
  preparedBy: string;
  createdAt: string;
  templateVersion: number;
  templateSha256: string;
  reviewedBy?: string | null;
  reviewNote?: string | null;
  replayed?: boolean;
  stale: Array<{ reason: string; formId?: string; [key: string]: unknown }>;
  forms: Array<{ formId: string; formVersion: string; mappingId: string; mappingVersion: number; valuesSha256?: string }>;
  missing: Array<{ formId: string; formVersion: string }>;
  lineage?: FormMapping[];
}

export interface ComparisonLine {
  kind: 'UNCHANGED' | 'ADDED' | 'REMOVED' | 'CHANGED';
  formId: string;
  formVersion: string;
  priorFormVersion?: string;
  schedule: string;
  line: string;
  field: string;
  currentValue?: string | null;
  priorValue?: string | null;
  variance?: boolean;
}

export interface ReturnComparison {
  templateId: string;
  varianceCheck: 'APPLIED' | 'NOT_CONFIGURED';
  variancePolicyVersion?: number | null;
  previousVersion?: { version: number; lines: ComparisonLine[] } | null;
  priorYear: {
    taxYear: number;
    status: 'AVAILABLE' | 'NOT_AVAILABLE';
    templateId?: string;
    version?: number;
    stale?: boolean;
    lines: ComparisonLine[];
  };
}

export interface CaseDiagnostics {
  diagnosedAt: string | null;
  ready: boolean;
  blocking: number;
  errors: number;
  diagnostics: Array<{
    diagnostic_id: string;
    severity: 'INFO' | 'WARNING' | 'ERROR' | 'BLOCKING';
    rule_code: string;
    rule_version: number;
    message: string;
    status: 'OPEN' | 'ACKNOWLEDGED' | 'RESOLVED';
    detected_at: string;
    acknowledged_by?: string | null;
    acknowledgement_note?: string | null;
  }>;
}

export interface RiskAssessment {
  assessment_id: string;
  outcome: string;
  amount_cents: number;
  materiality: string;
  risk_level: string;
  policy_version: number | null;
  assessed_by: string;
  assessed_at: string;
  reason_codes: string[];
}

export interface ResearchMemo {
  memo_id: string;
  question: string;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'REJECTED';
  prepared_by: string;
  reviewed_by?: string | null;
  created_at: string;
  returnUse: string;
  conclusion?: string | null;
  review_note?: string | null;
  version: number;
  citations: Array<{
    citation_no: number;
    authority_level: AuthorityLevel;
    source_id?: string | null;
    reference?: string | null;
    note: string;
    added_by: string;
  }>;
}

export interface TaxSource {
  source_id: string;
  jurisdiction: 'federal' | 'state';
  jurisdiction_code: string;
  authority_type: string;
  title: string;
  issuer: string;
  citation: string;
  url?: string | null;
  tax_years: number[];
  status: 'PROPOSED' | 'VERIFIED' | 'REJECTED';
  registered_by: string;
  verified_by?: string | null;
  synthetic?: boolean;
}

export interface RuleSetSummary {
  ruleSetId: string;
  jurisdiction: string;
  jurisdictionCode: string;
  returnFamily: string;
  taxYear: number;
  version: number;
  status: 'DRAFT' | 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED';
  preparedBy: string;
  reviewedBy?: string | null;
  synthetic?: boolean;
}

export interface RuleSetDetail extends RuleSetSummary {
  contentSha256: string;
  sourceIds: string[];
  reviewNote?: string | null;
  definition: {
    parameters?: Array<{
      key: string;
      filingStatus?: string;
      value: string | number | boolean;
      unit?: string;
      sourceId?: string;
      citation?: string;
    }>;
  };
}

export interface RuleSetCoverage {
  missingOutputs: string[];
  missingFilingStatuses: string[];
}

export interface RuleSetTests {
  testsSha256: string;
  tests: Array<{
    testId: string;
    name: string;
    filingStatus?: string;
    expected: Record<string, unknown>;
    sourceId: string;
    citation: string;
  }>;
  latestRun?: {
    passedCount: number;
    testCount: number;
    testsSha256: string;
    engineVersion: string;
    runBy: string;
    runAt: string;
    results: Array<{
      testId: string;
      passed: boolean;
      error?: string;
      mismatches?: Array<{ output: string; expected: unknown; actual?: unknown }>;
    }>;
  } | null;
}

export interface QcQueueItem {
  assignmentId: string;
  returnVersionId: string;
  caseId: string;
  templateId: string;
  version: number;
  taxYear: number;
  latestOutcome: 'QC_PASSED' | 'QC_RETURNED' | null;
}

export interface QcResultInput {
  code: string;
  result: 'PASS' | 'FAIL';
  note?: string;
}

export interface QcContext {
  returnVersion: ReturnVersion;
  verification?: { result: string } | null;
  risk?: { outcome: string; reasonCodes: string[] } | null;
  checklist?: {
    checklistVersion: number;
    items: Array<{ code: string; text: string }>;
  } | null;
}

export interface FinalQueueItem {
  assignmentId: string;
  returnVersionId: string;
  caseId: string;
  templateId: string;
  version: number;
  taxYear: number;
  latestOutcome: FinalOutcome | null;
}

export interface FinalContext {
  returnVersion: ReturnVersion;
  readiness: {
    ready: boolean;
    finalAuthorization?: Record<string, unknown>;
    [key: string]: unknown;
  };
  attestation?: {
    attestationVersion: number;
    text: string;
  } | null;
}

export interface ReviewQueueItem {
  returnVersionId: string;
  caseId: string;
  templateId: string;
  version: number;
  taxYear: number;
  preparedBy: string;
  submittedAt: string;
  stale: boolean;
  verification?: { result: string } | null;
  risk?: { outcome: string; reasonCodes: string[] } | null;
}

export interface SignatureContext {
  readiness: {
    signaturePackage?: {
      package?: {
        releasedBy: string;
        signerUids: string[];
        consentVersion: number;
      } | null;
    } | null;
    [key: string]: unknown;
  };
  releasable: { releasable: boolean; reason?: string };
  consent?: { consentVersion: number; text: string } | null;
  candidates: Array<{ uid: string; name?: string | null }>;
}

export class TaxEngineRequestError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.name = 'TaxEngineRequestError';
    this.status = status;
    this.code = code;
  }
}

export function taxEngineMessage(err: unknown): string {
  if (err instanceof TaxEngineRequestError) {
    return err.message || err.code;
  }
  return err instanceof Error ? err.message : 'Tax engine request failed.';
}

export function dollarsToCents(raw: string): number | null {
  const cleaned = raw.trim().replace(/[$,]/g, '');
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) return null;
  const val = Math.round(Number(cleaned) * 100);
  return Number.isFinite(val) && val >= 0 ? val : null;
}

export function isSha256(val: string): boolean {
  return /^[a-f0-9]{64}$/i.test(val.trim());
}

export function parseAssignments(raw: string): Array<[string, number]> | null {
  const lines = raw
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);
  if (lines.length === 0) return [];
  const seen = new Set<string>();
  const out: Array<[string, number]> = [];
  for (const line of lines) {
    const idx = line.indexOf('=');
    if (idx <= 0) return null;
    const key = line.slice(0, idx).trim();
    const numStr = line.slice(idx + 1).trim();
    const num = Number(numStr);
    if (!key || seen.has(key) || !Number.isFinite(num)) return null;
    seen.add(key);
    out.push([key, num]);
  }
  return out;
}

export function conclusionBadge(k: Pick<TaxConclusion, 'status' | 'stale'>): string {
  if (k.status === 'SUPERSEDED') return 'SUPERSEDED';
  return k.stale.length > 0 ? 'STALE' : k.status;
}

export function evidenceText(res?: Record<string, unknown> | null): string {
  if (!res) return 'Evidence unresolved';
  if (res.resolved === false) return String(res.reason || 'Unresolved evidence');
  return String(res.label || res.status || 'Verified evidence');
}

export function staleReason(reason: string): string {
  switch (reason) {
    case 'SOURCE_UPDATED':
      return 'Source record changed after linking';
    case 'EVIDENCE_WITHDRAWN':
      return 'Cited evidence was withdrawn or superseded';
    default:
      return reason.replace(/_/g, ' ').toLowerCase();
  }
}

export function finalAuthorizationText(r: Record<string, unknown>): string {
  const fa = r.finalAuthorization as { outcome?: string } | undefined;
  return fa?.outcome ? String(fa.outcome).toLowerCase() : 'pending final authorization';
}

export function readinessText(r: Record<string, unknown>): string {
  return r.ready ? 'ready' : 'not ready';
}

export function returnProblemText(p: Record<string, unknown>): string {
  const code = String(p.code || '');
  return RETURN_PROBLEM_LABELS[code] || String(p.message || code || 'Issue detected');
}

export function returnRiskText(r: Record<string, unknown>): string {
  return `${String(r.outcome || 'UNKNOWN').toLowerCase()}`;
}

export function verificationText(r: Record<string, unknown>): string {
  return String(r.result || r.status || 'completed').toLowerCase();
}

export function formProblemText(p: Record<string, unknown>): string {
  return String(p.message || p.reason || p.code || 'Source changed');
}

export function comparisonLineText(l: ComparisonLine): string {
  return `${l.formId} ${l.schedule} line ${l.line} (${l.field}): ${l.priorValue ?? '—'} → ${l.currentValue ?? '—'}`;
}

export function signaturePackageText(r: Record<string, unknown>): string {
  const sp = r.signaturePackage as { status?: string } | undefined;
  return sp?.status ? String(sp.status).toLowerCase() : 'not released';
}

async function call<T>(method: 'GET' | 'POST' | 'DELETE', path: string, body?: unknown): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new TaxEngineRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/tax-engine${path}`), {
    method,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-session-token': token,
      'Content-Type': 'application/json',
    },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new TaxEngineRequestError(res.status, data?.code || 'TAX_ENGINE_FAILED', data?.error || data?.message);
  }
  return data as T;
}

export const taxEngineService = {
  caseRuns(caseId: string): Promise<CalculationRun[]> {
    return call('GET', `/cases/${encodeURIComponent(caseId)}/runs`);
  },
  runLineage(runId: string): Promise<RunLineage> {
    return call('GET', `/runs/${encodeURIComponent(runId)}/lineage`);
  },
  reviewRun(runId: string, decision: 'approve' | 'reject', note: string): Promise<unknown> {
    return call('POST', `/runs/${encodeURIComponent(runId)}/review`, { decision, note });
  },
  caseConclusions(caseId: string): Promise<TaxConclusion[]> {
    return call('GET', `/cases/${encodeURIComponent(caseId)}/conclusions`);
  },
  conclusionReadiness(caseId: string): Promise<ConclusionReadiness> {
    return call('GET', `/cases/${encodeURIComponent(caseId)}/conclusions/readiness`);
  },
  proposeConclusion(caseId: string, body: ConclusionInput): Promise<TaxConclusion> {
    return call('POST', `/cases/${encodeURIComponent(caseId)}/conclusions`, body);
  },
  reviseConclusion(conclusionId: string, body: ConclusionInput): Promise<TaxConclusion> {
    return call('POST', `/conclusions/${encodeURIComponent(conclusionId)}/revise`, body);
  },
  submitConclusion(conclusionId: string): Promise<TaxConclusion> {
    return call('POST', `/conclusions/${encodeURIComponent(conclusionId)}/submit`);
  },
  reviewConclusion(conclusionId: string, decision: 'approve' | 'return' | 'reject', note: string): Promise<TaxConclusion> {
    return call('POST', `/conclusions/${encodeURIComponent(conclusionId)}/review`, { decision, note });
  },
  traceConclusion(conclusionId: string): Promise<ConclusionTrace> {
    return call('GET', `/conclusions/${encodeURIComponent(conclusionId)}/trace`);
  },
  caseFormMappings(caseId: string): Promise<FormMapping[]> {
    return call('GET', `/cases/${encodeURIComponent(caseId)}/form-mappings`);
  },
  formMapping(mappingId: string): Promise<FormMapping> {
    return call('GET', `/form-mappings/${encodeURIComponent(mappingId)}`);
  },
  formRules(taxYear: number): Promise<FormRule[]> {
    return call('GET', `/form-rules?taxYear=${taxYear}`);
  },
  mapForm(caseId: string, ruleId: string): Promise<FormMapping> {
    return call('POST', `/cases/${encodeURIComponent(caseId)}/form-mappings`, { ruleId });
  },
  caseReturns(caseId: string): Promise<ReturnVersion[]> {
    return call('GET', `/cases/${encodeURIComponent(caseId)}/returns`);
  },
  returnVersion(returnVersionId: string): Promise<ReturnVersion> {
    return call('GET', `/returns/${encodeURIComponent(returnVersionId)}`);
  },
  returnTemplates(taxYear: number): Promise<ReturnTemplate[]> {
    return call('GET', `/return-templates?taxYear=${taxYear}`);
  },
  prepareReturn(caseId: string, templateRuleId: string): Promise<ReturnVersion> {
    return call('POST', `/cases/${encodeURIComponent(caseId)}/returns`, { templateRuleId });
  },
  transitionReturn(returnVersionId: string, action: 'submit' | 'approve' | 'return', note?: string): Promise<ReturnVersion> {
    return call('POST', `/returns/${encodeURIComponent(returnVersionId)}/transition`, { action, ...(note ? { note } : {}) });
  },
  verifyReturn(returnVersionId: string): Promise<Record<string, unknown>> {
    return call('POST', `/returns/${encodeURIComponent(returnVersionId)}/verify`);
  },
  assessReturnRisk(returnVersionId: string, amountCents: number): Promise<Record<string, unknown>> {
    return call('POST', `/returns/${encodeURIComponent(returnVersionId)}/risk`, { amountCents });
  },
  returnReadiness(returnVersionId: string): Promise<Record<string, unknown>> {
    return call('GET', `/returns/${encodeURIComponent(returnVersionId)}/readiness`);
  },
  assignQc(returnVersionId: string, qcUid: string): Promise<{ qcUid: string }> {
    return call('POST', `/returns/${encodeURIComponent(returnVersionId)}/assign-qc`, { qcUid });
  },
  assignFinalAuthorizer(returnVersionId: string, authorizerUid: string): Promise<{ authorizerUid: string }> {
    return call('POST', `/returns/${encodeURIComponent(returnVersionId)}/assign-final`, { authorizerUid });
  },
  returnComparison(returnVersionId: string): Promise<ReturnComparison> {
    return call('GET', `/returns/${encodeURIComponent(returnVersionId)}/comparison`);
  },
  reviewQueue(): Promise<ReviewQueueItem[]> {
    return call('GET', '/queues/review');
  },
  qcQueue(): Promise<QcQueueItem[]> {
    return call('GET', '/queues/qc');
  },
  qcContext(returnVersionId: string): Promise<QcContext> {
    return call('GET', `/returns/${encodeURIComponent(returnVersionId)}/qc`);
  },
  recordQc(returnVersionId: string, results: QcResultInput[], note?: string): Promise<{ outcome: 'QC_PASSED' | 'QC_RETURNED' | null }> {
    return call('POST', `/returns/${encodeURIComponent(returnVersionId)}/qc`, { results, ...(note ? { note } : {}) });
  },
  finalQueue(): Promise<FinalQueueItem[]> {
    return call('GET', '/queues/final');
  },
  finalContext(returnVersionId: string): Promise<FinalContext> {
    return call('GET', `/returns/${encodeURIComponent(returnVersionId)}/final`);
  },
  decideFinal(
    returnVersionId: string,
    body: { outcome: FinalOutcome; attestationVersion: number; acknowledged: boolean; note?: string }
  ): Promise<{ outcome: FinalOutcome | null }> {
    return call('POST', `/returns/${encodeURIComponent(returnVersionId)}/final`, body);
  },
  signatureContext(returnVersionId: string): Promise<SignatureContext> {
    return call('GET', `/returns/${encodeURIComponent(returnVersionId)}/signature`);
  },
  releaseSignaturePackage(
    returnVersionId: string,
    body: { consentVersion: number; acknowledged: boolean; signers: string[] }
  ): Promise<unknown> {
    return call('POST', `/returns/${encodeURIComponent(returnVersionId)}/signature/release`, body);
  },
  withdrawSignaturePackage(returnVersionId: string, reason: string): Promise<unknown> {
    return call('POST', `/returns/${encodeURIComponent(returnVersionId)}/signature/withdraw`, { reason });
  },
  caseDiagnostics(caseId: string): Promise<CaseDiagnostics> {
    return call('GET', `/cases/${encodeURIComponent(caseId)}/diagnostics`);
  },
  runDiagnostics(caseId: string): Promise<CaseDiagnostics> {
    return call('POST', `/cases/${encodeURIComponent(caseId)}/diagnostics/run`);
  },
  acknowledgeDiagnostic(diagnosticId: string, note: string): Promise<unknown> {
    return call('POST', `/diagnostics/${encodeURIComponent(diagnosticId)}/acknowledge`, { note });
  },
  caseRisk(caseId: string): Promise<RiskAssessment[]> {
    return call('GET', `/cases/${encodeURIComponent(caseId)}/risk`);
  },
  assessRisk(caseId: string, amountCents: number, unsupportedPosition: boolean): Promise<RiskAssessment> {
    return call('POST', `/cases/${encodeURIComponent(caseId)}/risk`, { amountCents, unsupportedPosition });
  },
  caseResearch(caseId: string): Promise<ResearchMemo[]> {
    return call('GET', `/cases/${encodeURIComponent(caseId)}/research`);
  },
  sources(): Promise<TaxSource[]> {
    return call('GET', '/sources');
  },
  openResearch(caseId: string, question: string): Promise<ResearchMemo> {
    return call('POST', `/cases/${encodeURIComponent(caseId)}/research`, { question });
  },
  citeResearch(
    memoId: string,
    body: { authorityLevel: AuthorityLevel; sourceId?: string; reference?: string; note: string }
  ): Promise<unknown> {
    return call('POST', `/research/${encodeURIComponent(memoId)}/citations`, body);
  },
  submitResearch(memoId: string, conclusion: string, version: number): Promise<unknown> {
    return call('POST', `/research/${encodeURIComponent(memoId)}/submit`, { conclusion, version });
  },
  reviewResearch(memoId: string, decision: 'approve' | 'reject', note: string, version: number): Promise<unknown> {
    return call('POST', `/research/${encodeURIComponent(memoId)}/review`, { decision, note, version });
  },
  verifySource(sourceId: string, sha256: string): Promise<TaxSource> {
    return call('POST', `/sources/${encodeURIComponent(sourceId)}/verify`, { sha256 });
  },
  registerSource(body: {
    sourceId: string;
    jurisdiction: 'federal' | 'state';
    jurisdictionCode: string;
    authorityType: string;
    title: string;
    issuer: string;
    citation: string;
    url?: string;
    taxYears: number[];
  }): Promise<TaxSource> {
    return call('POST', '/sources', body);
  },
  ruleSets(taxYear?: number): Promise<RuleSetSummary[]> {
    const q = taxYear ? `?taxYear=${taxYear}` : '';
    return call('GET', `/rule-sets${q}`);
  },
  ruleSet(ruleSetId: string): Promise<RuleSetDetail> {
    return call('GET', `/rule-sets/${encodeURIComponent(ruleSetId)}`);
  },
  coverage(ruleSetId: string): Promise<RuleSetCoverage> {
    return call('GET', `/rule-sets/${encodeURIComponent(ruleSetId)}/coverage`);
  },
  tests(ruleSetId: string): Promise<RuleSetTests> {
    return call('GET', `/rule-sets/${encodeURIComponent(ruleSetId)}/tests`);
  },
  draftRuleSet(definition: unknown): Promise<RuleSetDetail> {
    return call('POST', '/rule-sets', { definition });
  },
  addTest(ruleSetId: string, body: Record<string, unknown>): Promise<unknown> {
    return call('POST', `/rule-sets/${encodeURIComponent(ruleSetId)}/tests`, body);
  },
  removeTest(ruleSetId: string, testId: string): Promise<unknown> {
    return call('DELETE', `/rule-sets/${encodeURIComponent(ruleSetId)}/tests/${encodeURIComponent(testId)}`);
  },
  runTests(ruleSetId: string): Promise<unknown> {
    return call('POST', `/rule-sets/${encodeURIComponent(ruleSetId)}/tests/run`);
  },
  transition(ruleSetId: string, action: 'submit' | 'approve' | 'reject', note?: string): Promise<unknown> {
    return call('POST', `/rule-sets/${encodeURIComponent(ruleSetId)}/transition`, { action, ...(note ? { note } : {}) });
  },
};
