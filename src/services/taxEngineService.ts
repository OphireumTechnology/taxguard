import { apiRequest } from './api';

export const CONCLUSION_TYPES = [
  'INCOME_INCLUSION',
  'FILING_STATUS',
  'INCOME_CHARACTER',
  'DEDUCTION_ELIGIBILITY',
  'CREDIT_QUALIFICATION',
  'STATE_NEXUS',
  'BASIS_ADJUSTMENT',
] as const;

export const AUTHORITY_LEVELS = [
  'AUTHORITATIVE',
  'SECONDARY',
  'INTERNAL_GUIDANCE',
  'AI_INFERENCE',
  'IRC_STATUTE',
  'TREASURY_REGULATION',
  'IRS_RULING',
  'CASE_LAW',
  'IRS_PUBLICATION',
] as const;

export type AuthorityLevel = (typeof AUTHORITY_LEVELS)[number];

export const AUTHORITY_TYPES = [
  'statute',
  'regulation',
  'ruling',
  'case_law',
  'publication',
  'instructions',
] as const;

export const AUTHORITY_LABELS: Record<string, string> = {
  AUTHORITATIVE: 'Authoritative Primary Source',
  SECONDARY: 'Secondary Authority',
  INTERNAL_GUIDANCE: 'Internal Guidance',
  AI_INFERENCE: 'AI Inference (Non-Authoritative)',
  IRC_STATUTE: 'IRC Statute',
  TREASURY_REGULATION: 'Treasury Regulation',
  IRS_RULING: 'IRS Ruling / Notice',
  CASE_LAW: 'Judicial Authority',
  IRS_PUBLICATION: 'IRS Publication',
};

export const RETURN_PROBLEM_LABELS: Record<string, string> = {
  UNVERIFIED_SOURCE: 'Unverified source data',
  MISSING_CONCLUSION: 'Missing tax conclusion',
  STALE_CALCULATION: 'Calculation out of date',
  BLOCKING_DIAGNOSTIC: 'Blocking diagnostic open',
};

export const RETURN_RISK_REASON_LABELS: Record<string, string> = {
  HIGH_VARIANCE: 'High variance vs prior year',
  UNSUPPORTED_POSITION: 'Unsupported tax position',
  MISSING_DOCUMENTATION: 'Missing documentation',
};

export const RISK_OUTCOME_LABELS: Record<string, string> = {
  LOW: 'Low Risk',
  MODERATE: 'Moderate Risk',
  ELEVATED: 'Elevated Risk',
  HIGH: 'High Risk',
};

export const RISK_REASON_LABELS: Record<string, string> = {
  ...RETURN_RISK_REASON_LABELS,
};

export type ConclusionLinkType =
  | 'EVIDENCE'
  | 'CALCULATION'
  | 'RESEARCH'
  | 'WORKPAPER'
  | 'SOURCE'
  | 'DOCUMENT';

export interface ConclusionInput {
  type: string;
  statement: string;
  amount?: string | null;
  links: Array<{ type: ConclusionLinkType; ref: string }>;
  conclusionType?: string;
  title?: string;
  position?: string;
  rationale?: string;
  citation?: string;
  [key: string]: any;
}

export interface TaxConclusion {
  conclusionId: string;
  caseId: string;
  version: number;
  status: string;
  type: string;
  statement: string;
  amount?: string | null;
  preparedBy: string;
  reviewedBy?: string | null;
  reviewNote?: string | null;
  stale: Array<{ type: ConclusionLinkType; ref: string; reason?: string | null }>;
  [key: string]: any;
}

export interface ConclusionReadiness {
  ready: boolean;
  conclusions: number;
  blockers: Array<{ version: number; reasons: string[] }>;
  [key: string]: any;
}

export interface ConclusionTrace {
  conclusion: TaxConclusion;
  sources: Array<{
    type: ConclusionLinkType;
    ref: string;
    snapshot: Record<string, any>;
    current: Record<string, any>;
    detail?: Record<string, any>;
  }>;
  versions: TaxConclusion[];
  audit: Array<{ action: string; version?: number; actorUid: string; at: string }>;
  formLines: Array<{ formId: string; line: string }>;
  [key: string]: any;
}

export interface ReturnTemplate {
  templateRuleId: string;
  templateId: string;
  returnFamily: string;
  status: string;
  version: number;
  forms: number;
  jurisdiction: string;
  jurisdictionCode: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  formNumber?: string;
  title?: string;
  taxYear?: number;
  [key: string]: any;
}

export interface ReturnVersion {
  returnVersionId: string;
  caseId: string;
  taxYear: number;
  returnFamily: string;
  templateId: string;
  templateVersion: number;
  templateSha256: string;
  version: number;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RETURNED' | 'SUPERSEDED';
  stale: Array<{ reason: string; formId?: string; [key: string]: any }>;
  forms: Array<{
    formId: string;
    formVersion: string;
    mappingId: string;
    mappingVersion: number;
    valuesSha256: string;
    formNumber?: string;
    title?: string;
    [key: string]: any;
  }>;
  missing: Array<{ formId: string; formVersion: string }>;
  preparedBy: string;
  createdAt: string;
  reviewedBy?: string | null;
  reviewNote?: string | null;
  lineage?: Array<{
    mappingId: string;
    formId: string;
    formVersion: string;
    version: number;
    values?: Array<{
      schedule: string;
      line: string;
      field: string;
      value: string;
      sources: Array<{
        conclusionId: string;
        conclusionVersion: number;
        runId: string;
        ruleSetId: string;
        ruleSetVersion: number;
        evidence: Array<{ ref: string }>;
      }>;
    }>;
  }>;
  replayed?: boolean;
  [key: string]: any;
}

export interface FormRule {
  ruleId: string;
  formId: string;
  formVersion: string;
  version: number;
  lines: number;
  returnFamily: string;
  status: string;
  jurisdiction: string;
  jurisdictionCode: string;
  effectiveFrom: string;
  effectiveTo?: string | null;
  formNumber?: string;
  [key: string]: any;
}

export interface FormMapping {
  mappingId: string;
  caseId: string;
  ruleId: string;
  formId: string;
  formVersion: string;
  version: number;
  ruleVersion: number;
  ruleSha256: string;
  mappedBy: string;
  createdAt: string;
  status: 'DRAFT' | 'CURRENT' | 'ACTIVE' | 'SUPERSEDED' | string;
  stale: Array<any>;
  missing: Array<{ line: string }>;
  values?: Array<Record<string, any>>;
  lines?: Array<Record<string, any>>;
  replayed?: boolean;
  [key: string]: any;
}

export interface CaseDiagnostics {
  diagnostics: Array<Record<string, any>>;
  hasBlocking?: boolean;
  [key: string]: any;
}

export interface RiskAssessment {
  assessmentId: string;
  outcome: string;
  reason?: string;
  amountCents?: number;
  createdAt: string;
  [key: string]: any;
}

export interface TaxSource {
  source_id: string;
  jurisdiction: string;
  jurisdiction_code: string;
  authority_type: string;
  title: string;
  issuer: string;
  citation: string;
  status: string;
  tax_years: number[];
  verified?: boolean;
  synthetic?: boolean;
  [key: string]: any;
}

export interface ResearchMemo {
  memo_id: string;
  case_id: string;
  question: string;
  conclusion?: string | null;
  status: string;
  version: number;
  prepared_by: string;
  reviewed_by?: string | null;
  review_note?: string | null;
  created_at: string;
  returnUse?: string;
  citations: Array<Record<string, any>>;
  [key: string]: any;
}

export interface CalculationRun {
  run_id: string;
  status: string;
  outputs: Record<string, unknown>;
  created_at: string;
  requested_by: string;
  reviewed_by?: string | null;
  review_note?: string | null;
  synthetic?: boolean;
  [key: string]: any;
}

export interface RunLineage {
  runId: string;
  sources: Array<Record<string, any>>;
  inputs: Record<string, unknown>;
  [key: string]: any;
}

export interface QcQueueItem {
  assignmentId: string;
  returnVersionId: string;
  caseId: string;
  clientId: string;
  taxYear: number;
  templateId: string;
  version: number;
  latestOutcome: 'QC_PASSED' | 'QC_RETURNED' | null;
  status: string;
  [key: string]: any;
}

export interface QcContext {
  returnVersion: ReturnVersion;
  checklist?: {
    checklistVersion: string;
    items: Array<{ code: string; text: string }>;
  } | null;
  verification?: { result: string } | null;
  risk?: { outcome: string; reasonCodes: string[] } | null;
  checks?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface QcResultInput {
  code: string;
  result: 'PASS' | 'FAIL';
  note?: string;
  checkCode?: string;
  outcome?: 'PASS' | 'FAIL' | 'WAIVED';
}

export interface ReviewQueueItem {
  returnVersionId: string;
  caseId: string;
  clientId: string;
  taxYear: number;
  templateId: string;
  version: number;
  preparedBy: string;
  submittedAt: string;
  status: string;
  stale: boolean;
  verification?: { result: string } | null;
  risk?: { outcome: string; reasonCodes: string[] } | null;
  [key: string]: any;
}

export type FinalOutcome = 'AUTHORIZED' | 'DECLINED' | 'RETURNED' | 'HOLD';

export interface FinalQueueItem {
  assignmentId: string;
  returnVersionId: string;
  caseId: string;
  clientId: string;
  taxYear: number;
  templateId: string;
  version: number;
  latestOutcome: FinalOutcome | null;
  status: string;
  [key: string]: any;
}

export interface FinalContext {
  returnVersion: ReturnVersion;
  readiness: {
    ready: boolean;
    finalAuthorization?: string;
    [key: string]: any;
  };
  attestation?: { attestationVersion: string; text: string } | null;
  [key: string]: any;
}

export interface SignatureContext {
  returnVersionId: string;
  status: string;
  packageStatus?: string | null;
  [key: string]: any;
}

export interface ComparisonLine {
  lineId?: string;
  formId: string;
  form?: string;
  formVersion: string;
  priorFormVersion?: string;
  schedule?: string;
  line: string;
  field?: string;
  label?: string;
  kind: 'UNCHANGED' | 'ADDED' | 'REMOVED' | 'CHANGED' | string;
  variance?: boolean;
  priorCents?: number | null;
  currentCents?: number | null;
  deltaCents?: number | null;
  [key: string]: any;
}

export interface ReturnComparison {
  returnVersionId: string;
  templateId: string;
  varianceCheck: 'APPLIED' | 'NOT_CONFIGURED' | string;
  variancePolicyVersion?: string | null;
  previousVersion?: { version: number; lines: ComparisonLine[] } | null;
  priorYear: {
    taxYear: number;
    status: 'AVAILABLE' | 'NOT_AVAILABLE' | string;
    templateId?: string;
    version?: number;
    stale?: boolean;
    lines: ComparisonLine[];
  };
  lines?: ComparisonLine[];
  [key: string]: any;
}

export interface RuleSetSummary {
  ruleSetId: string;
  taxYear: number;
  status: string;
  version?: number;
  [key: string]: any;
}

export interface RuleSetDetail extends RuleSetSummary {
  rules: Record<string, unknown>;
}

export interface RuleSetCoverage {
  missingOutputs: string[];
  missingFilingStatuses: string[];
  coveredForms?: number;
  totalForms?: number;
  [key: string]: any;
}

export interface RuleSetTests {
  tests: Array<{
    testId: string;
    name: string;
    filingStatus?: string | null;
    expected: Record<string, any>;
    sourceId: string;
    citation: string;
    status?: string;
    [key: string]: any;
  }>;
  testsSha256?: string;
  latestRun?: {
    passedCount: number;
    testCount: number;
    testsSha256?: string;
    engineVersion: string;
    runBy: string;
    runAt: string;
    results: Array<{
      testId: string;
      passed: boolean;
      error?: string | null;
      mismatches?: Array<{ output: string; expected: any; actual?: any }>;
    }>;
  } | null;
  [key: string]: any;
}

export class TaxEngineRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'TaxEngineRequestError';
  }
}

export function taxEngineMessage(error: unknown): string {
  if (error instanceof TaxEngineRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'The tax engine service could not confirm this request.';
}

export function dollarsToCents(raw: string): number | null {
  const cleaned = String(raw || '').trim().replace(/[$,\s]/g, '');
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num < 0) return null;
  return Math.round(num * 100);
}

export function conclusionBadge(statusOrConclusion: TaxConclusion | string): string {
  if (typeof statusOrConclusion === 'string') return statusOrConclusion.replace(/_/g, ' ');
  if (statusOrConclusion.stale?.length && statusOrConclusion.status !== 'SUPERSEDED') return 'STALE';
  return String(statusOrConclusion.status || '').replace(/_/g, ' ');
}

export function evidenceText(value: unknown): string {
  return typeof value === 'string' ? value : JSON.stringify(value ?? '');
}

export function staleReason(reason?: string | null): string {
  return reason || 'Upstream source records changed after calculation.';
}

export function finalAuthorizationText(outcome: string | { finalAuthorization?: string; [key: string]: any }): string {
  const val = typeof outcome === 'string' ? outcome : outcome?.finalAuthorization || (outcome?.ready ? 'READY' : 'NOT_READY');
  return String(val || '').replace(/_/g, ' ');
}

export function readinessText(ready: boolean | { ready: boolean; [key: string]: any }): string {
  const flag = typeof ready === 'boolean' ? ready : Boolean(ready?.ready);
  return flag ? 'Ready' : 'Not ready';
}

export function returnProblemText(code: string | { reason?: string; formId?: string; [key: string]: any }): string {
  if (typeof code !== 'string') {
    const label = RETURN_PROBLEM_LABELS[code?.reason || ''] || String(code?.reason || '').replace(/_/g, ' ');
    return code?.formId ? `${label} (${code.formId})` : label;
  }
  return RETURN_PROBLEM_LABELS[code] || String(code).replace(/_/g, ' ');
}

export function returnRiskText(code: string | { outcome?: string; [key: string]: any }): string {
  if (typeof code !== 'string') {
    return String(code?.outcome || 'UNKNOWN').replace(/_/g, ' ');
  }
  return RETURN_RISK_REASON_LABELS[code] || String(code).replace(/_/g, ' ');
}

export function verificationText(status: string | { result?: string; [key: string]: any }): string {
  const val = typeof status === 'string' ? status : status?.result || 'UNVERIFIED';
  return String(val).replace(/_/g, ' ');
}

export function formProblemText(code: string | { reason?: string; line?: string; [key: string]: any }): string {
  if (typeof code === 'object' && code !== null) {
    const label = String(code.reason || '').replace(/_/g, ' ');
    return code.line ? `${label} (line ${code.line})` : label;
  }
  return String(code).replace(/_/g, ' ');
}

export function comparisonLineText(line: ComparisonLine): string {
  return `${line.formId || line.form || ''} ${line.schedule || ''} ${line.line} ${line.field || line.label || ''}`.trim();
}

export function signaturePackageText(status: string): string {
  return status.replace(/_/g, ' ');
}

export function isSha256(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test(value.trim());
}

export function parseAssignments(raw: string): Array<[string, number | string]> | null {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return null;
  const lines = trimmed.split(/\r?\n|;/).map((l) => l.trim()).filter(Boolean);
  if (lines.length === 0) return null;
  const seen = new Set<string>();
  const out: Array<[string, number | string]> = [];
  for (const line of lines) {
    const idx = line.indexOf('=');
    if (idx <= 0) return null;
    const key = line.slice(0, idx).trim();
    const rawVal = line.slice(idx + 1).trim();
    if (!key || !rawVal || seen.has(key)) return null;
    seen.add(key);
    const num = Number(rawVal);
    out.push([key, Number.isFinite(num) ? num : rawVal]);
  }
  return out;
}

export const taxEngineService = {
  async caseReturns(caseId: string): Promise<ReturnVersion[]> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/returns`);
  },
  async returnVersion(returnVersionId: string): Promise<ReturnVersion> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}`);
  },
  async draftReturn(caseId: string, payload: Record<string, unknown>): Promise<ReturnVersion> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/returns`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async prepareReturn(caseId: string, templateRuleId: string): Promise<ReturnVersion> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/returns`, {
      method: 'POST',
      body: JSON.stringify({ templateRuleId }),
    });
  },
  async transitionReturn(
    returnVersionId: string,
    action: 'submit' | 'approve' | 'return',
    note?: string
  ): Promise<ReturnVersion> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },
  async verifyReturn(returnVersionId: string): Promise<any> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/verify`, {
      method: 'POST',
    });
  },
  async assessReturnRisk(returnVersionId: string, amountCents: number): Promise<any> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/risk`, {
      method: 'POST',
      body: JSON.stringify({ amountCents }),
    });
  },
  async returnReadiness(returnVersionId: string): Promise<any> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/readiness`);
  },
  async assignQc(returnVersionId: string, qcUid: string): Promise<{ qcUid: string; [key: string]: any }> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/assign-qc`, {
      method: 'POST',
      body: JSON.stringify({ qcUid }),
    });
  },
  async templates(taxYear?: number): Promise<ReturnTemplate[]> {
    const qs = taxYear ? `?taxYear=${taxYear}` : '';
    return apiRequest(`/tax-engine/templates${qs}`);
  },
  async returnTemplates(taxYear?: number): Promise<ReturnTemplate[]> {
    return this.templates(taxYear);
  },
  async assignFinalAuthorizer(
    returnVersionId: string,
    uid: string
  ): Promise<{ authorizerUid: string; [key: string]: any }> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/assign-final-authorizer`, {
      method: 'POST',
      body: JSON.stringify({ uid }),
    });
  },
  async caseRuns(caseId: string): Promise<CalculationRun[]> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/runs`);
  },
  async reviewRun(runId: string, decision: 'approve' | 'reject', note: string): Promise<unknown> {
    return apiRequest(`/tax-engine/runs/${encodeURIComponent(runId)}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },
  async runLineage(runId: string): Promise<RunLineage> {
    return apiRequest(`/tax-engine/runs/${encodeURIComponent(runId)}/lineage`);
  },
  async caseFormMappings(caseId: string): Promise<FormMapping[]> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/form-mappings`);
  },
  async formRules(taxYear: number): Promise<FormRule[]> {
    return apiRequest(`/tax-engine/form-rules?taxYear=${taxYear}`);
  },
  async formMapping(mappingId: string): Promise<FormMapping> {
    return apiRequest(`/tax-engine/form-mappings/${encodeURIComponent(mappingId)}`);
  },
  async mapForm(caseId: string, ruleOrId: FormRule | string): Promise<FormMapping> {
    const ruleId = typeof ruleOrId === 'string' ? ruleOrId : ruleOrId.ruleId;
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/form-mappings`, {
      method: 'POST',
      body: JSON.stringify({ ruleId }),
    });
  },
  async caseConclusions(caseId: string): Promise<TaxConclusion[]> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/conclusions`);
  },
  async conclusionReadiness(caseId: string): Promise<ConclusionReadiness> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/conclusions/readiness`);
  },
  async traceConclusion(conclusionId: string): Promise<ConclusionTrace> {
    return apiRequest(`/tax-engine/conclusions/${encodeURIComponent(conclusionId)}/trace`);
  },
  async proposeConclusion(caseId: string, payload: ConclusionInput): Promise<TaxConclusion> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/conclusions`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async reviseConclusion(conclusionId: string, payload: ConclusionInput): Promise<TaxConclusion> {
    return apiRequest(`/tax-engine/conclusions/${encodeURIComponent(conclusionId)}/revise`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async submitConclusion(conclusionId: string): Promise<unknown> {
    return apiRequest(`/tax-engine/conclusions/${encodeURIComponent(conclusionId)}/submit`, { method: 'POST' });
  },
  async reviewConclusion(conclusionId: string, decision: 'approve' | 'return' | 'reject', note?: string): Promise<unknown> {
    return apiRequest(`/tax-engine/conclusions/${encodeURIComponent(conclusionId)}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },
  async caseDiagnostics(caseId: string): Promise<CaseDiagnostics> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/diagnostics`);
  },
  async runDiagnostics(caseId: string): Promise<CaseDiagnostics> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/diagnostics`, { method: 'POST' });
  },
  async acknowledgeDiagnostic(diagnosticId: string, note: string): Promise<unknown> {
    return apiRequest(`/tax-engine/diagnostics/${encodeURIComponent(diagnosticId)}/acknowledge`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },
  async caseRisk(caseId: string): Promise<RiskAssessment[]> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/risk`);
  },
  async assessRisk(caseId: string, amountCents: number, unsupported: boolean): Promise<RiskAssessment> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/risk`, {
      method: 'POST',
      body: JSON.stringify({ amountCents, unsupported }),
    });
  },
  async sources(): Promise<TaxSource[]> {
    return apiRequest('/tax-engine/sources');
  },
  async registerSource(payload: Record<string, unknown>): Promise<TaxSource> {
    return apiRequest('/tax-engine/sources', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async verifySource(sourceId: string, sha256: string): Promise<unknown> {
    return apiRequest(`/tax-engine/sources/${encodeURIComponent(sourceId)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ sha256 }),
    });
  },
  async caseResearch(caseId: string): Promise<ResearchMemo[]> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/research`);
  },
  async openResearch(caseId: string, question: string): Promise<ResearchMemo> {
    return apiRequest(`/tax-engine/cases/${encodeURIComponent(caseId)}/research`, {
      method: 'POST',
      body: JSON.stringify({ question }),
    });
  },
  async citeResearch(memoId: string, payload: Record<string, unknown>): Promise<unknown> {
    return apiRequest(`/tax-engine/research/${encodeURIComponent(memoId)}/cite`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async submitResearch(memoId: string, conclusion: string, version: number): Promise<unknown> {
    return apiRequest(`/tax-engine/research/${encodeURIComponent(memoId)}/submit`, {
      method: 'POST',
      body: JSON.stringify({ conclusion, version }),
    });
  },
  async reviewResearch(memoId: string, decision: 'approve' | 'reject', note: string, version: number): Promise<unknown> {
    return apiRequest(`/tax-engine/research/${encodeURIComponent(memoId)}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({ note, version }),
    });
  },
  async ruleSets(taxYear?: number): Promise<RuleSetSummary[]> {
    const qs = taxYear ? `?taxYear=${taxYear}` : '';
    return apiRequest(`/tax-engine/rule-sets${qs}`);
  },
  async ruleSet(ruleSetId: string): Promise<RuleSetDetail> {
    return apiRequest(`/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}`);
  },
  async draftRuleSet(payload: unknown): Promise<RuleSetDetail> {
    return apiRequest('/tax-engine/rule-sets', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async coverage(ruleSetId: string): Promise<RuleSetCoverage> {
    return apiRequest(`/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/coverage`);
  },
  async tests(ruleSetId: string): Promise<RuleSetTests> {
    return apiRequest(`/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/tests`);
  },
  async addTest(ruleSetId: string, payload: Record<string, unknown>): Promise<unknown> {
    return apiRequest(`/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/tests`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async removeTest(ruleSetId: string, testId: string): Promise<unknown> {
    return apiRequest(`/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/tests/${encodeURIComponent(testId)}`, {
      method: 'DELETE',
    });
  },
  async runTests(ruleSetId: string): Promise<unknown> {
    return apiRequest(`/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/tests/run`, {
      method: 'POST',
    });
  },
  async transition(ruleSetId: string, action: 'submit' | 'approve' | 'reject', note?: string): Promise<unknown> {
    return apiRequest(`/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ note }),
    });
  },
  async qcQueue(): Promise<QcQueueItem[]> {
    return apiRequest('/tax-engine/qc/queue');
  },
  async qcContext(returnVersionId: string): Promise<QcContext> {
    return apiRequest(`/tax-engine/qc/${encodeURIComponent(returnVersionId)}`);
  },
  async recordQc(
    returnVersionId: string,
    results: QcResultInput[],
    note?: string
  ): Promise<{ outcome: 'QC_PASSED' | 'QC_RETURNED' | null; [key: string]: any }> {
    return apiRequest(`/tax-engine/qc/${encodeURIComponent(returnVersionId)}`, {
      method: 'POST',
      body: JSON.stringify({ results, note }),
    });
  },
  async reviewQueue(): Promise<ReviewQueueItem[]> {
    return apiRequest('/tax-engine/review-queue');
  },
  async finalQueue(): Promise<FinalQueueItem[]> {
    return apiRequest('/tax-engine/final-authorization/queue');
  },
  async finalContext(returnVersionId: string): Promise<FinalContext> {
    return apiRequest(`/tax-engine/final-authorization/${encodeURIComponent(returnVersionId)}`);
  },
  async decideFinal(
    returnVersionId: string,
    payload: Record<string, unknown>
  ): Promise<{ outcome: FinalOutcome; [key: string]: any }> {
    return apiRequest(`/tax-engine/final-authorization/${encodeURIComponent(returnVersionId)}`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async returnComparison(returnVersionId: string): Promise<ReturnComparison> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/comparison`);
  },
  async signatureContext(returnVersionId: string): Promise<SignatureContext> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/signature`);
  },
  async releaseSignaturePackage(returnVersionId: string, payload?: Record<string, unknown>): Promise<unknown> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/signature/release`, {
      method: 'POST',
      body: JSON.stringify(payload || {}),
    });
  },
  async withdrawSignaturePackage(returnVersionId: string, reason: string): Promise<unknown> {
    return apiRequest(`/tax-engine/returns/${encodeURIComponent(returnVersionId)}/signature/withdraw`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
};
