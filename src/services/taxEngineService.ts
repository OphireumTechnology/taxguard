import { apiRequest } from './api';

export const AUTHORITY_LEVELS = [
  'IRC_STATUTE',
  'TREASURY_REGULATION',
  'REVENUE_RULING',
  'REVENUE_PROCEDURE',
  'IRS_NOTICE',
  'CASE_LAW',
  'IRS_PUBLICATION',
] as const;

export type AuthorityLevel = (typeof AUTHORITY_LEVELS)[number] | string;

export const AUTHORITY_LABELS: Record<string, string> = {
  IRC_STATUTE: 'Internal Revenue Code (Statutory)',
  TREASURY_REGULATION: 'Treasury Regulation',
  REVENUE_RULING: 'IRS Revenue Ruling',
  REVENUE_PROCEDURE: 'IRS Revenue Procedure',
  IRS_NOTICE: 'IRS Notice / Announcement',
  CASE_LAW: 'Tax Court / Federal Case Law',
  IRS_PUBLICATION: 'IRS Publication / Form Instructions',
};

export const AUTHORITY_TYPES = AUTHORITY_LEVELS;

export const CONCLUSION_TYPES = [
  'INCOME_CLASSIFICATION',
  'DEDUCTION_ELIGIBILITY',
  'CREDIT_QUALIFICATION',
  'ENTITY_TREATMENT',
  'STATE_NEXUS',
  'CARRYFORWARD',
] as const;

export const RISK_OUTCOME_LABELS: Record<string, string> = {
  LOW: 'Low Risk',
  MODERATE: 'Moderate Risk',
  ELEVATED: 'Elevated Risk',
  HIGH: 'High Risk — Reviewer Sign-Off Required',
  BLOCKED: 'Blocked — Unresolved Material Issue',
};

export const RISK_REASON_LABELS: Record<string, string> = {
  MISSING_EVIDENCE: 'Missing authoritative source evidence',
  STALE_CONCLUSION: 'Conclusion requires re-verification after input change',
  MATERIAL_VARIANCE: 'Material variance from prior year',
  HIGH_AUDIT_EXPOSURE: 'Elevated IRS audit exposure indicator',
  UNRESOLVED_DIAGNOSTIC: 'Open critical diagnostic',
};

export const RETURN_RISK_REASON_LABELS: Record<string, string> = {
  ...RISK_REASON_LABELS,
  UNVERIFIED_CALCULATION: 'Tax calculation not yet verified',
  QC_PENDING: 'Independent quality control review pending',
};

export const RETURN_PROBLEM_LABELS: Record<string, string> = {
  MISSING_INPUT: 'Missing required input',
  UNMAPPED_LINE: 'Unmapped form line',
  BALANCE_MISMATCH: 'Book-to-tax or schedule mismatch',
  DIAGNOSTIC_BLOCKER: 'Blocking return diagnostic',
  STALE_DRAFT: 'Draft return is stale relative to latest calculation',
};

export type ConclusionLinkType = 'DOCUMENT' | 'WORKPAPER' | 'CALCULATION' | 'MEMO' | string;
export type FinalOutcome = 'AUTHORIZED' | 'REJECTED' | 'CHANGES_REQUESTED' | string;

export interface TaxSource {
  id: string;
  citation: string;
  title?: string;
  authorityLevel?: AuthorityLevel;
  url?: string;
  [key: string]: any;
}

export interface ResearchMemo {
  id: string;
  caseId?: string;
  title: string;
  issue?: string;
  conclusion?: string;
  authorityLevel?: AuthorityLevel;
  sources?: TaxSource[];
  status?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface TaxConclusion {
  id?: string;
  conclusionId: string;
  caseId?: string;
  type: string;
  version?: number;
  title?: string;
  statement?: string;
  amount?: string;
  summary?: string;
  status: string;
  stale: Array<{ type: string; ref: string; reason: string }>;
  staleReason?: string;
  evidenceLinks?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface ConclusionInput {
  type: string;
  title?: string;
  statement?: string;
  amount?: string | number;
  summary?: string;
  links?: Array<{ type?: string; ref?: string; linkType?: ConclusionLinkType; targetId?: string; [key: string]: any }>;
  [key: string]: any;
}

export interface ConclusionReadiness {
  ready: boolean;
  approvedCount: number;
  staleCount: number;
  missingCount: number;
  [key: string]: any;
}

export interface ConclusionTrace {
  conclusionId: string;
  evidence: Array<Record<string, any>>;
  [key: string]: any;
}

export interface FormRule {
  id: string;
  formCode: string;
  lineNumber: string;
  description?: string;
  expression?: string;
  status?: string;
  [key: string]: any;
}

export interface FormMapping {
  id?: string;
  mappingId: string;
  formId?: string;
  formVersion?: string;
  formCode?: string;
  lineNumber?: string;
  valueCents?: number;
  value?: any;
  ruleId?: string;
  ruleVersion?: number;
  ruleSha256?: string;
  version?: number;
  mappedBy?: string;
  createdAt?: string;
  status: string;
  stale: Array<Record<string, any>>;
  missing: Array<{ line: string; [key: string]: any }>;
  problems?: string[];
  [key: string]: any;
}

export interface ReturnTemplate {
  id?: string;
  templateRuleId: string;
  templateId: string;
  version?: number;
  forms?: number;
  returnFamily?: string;
  jurisdiction?: string;
  jurisdictionCode?: string;
  effectiveFrom?: string;
  effectiveTo?: string | null;
  status?: string;
  formCode?: string;
  taxYear?: number;
  name?: string;
  [key: string]: any;
}

export interface ReturnVersion {
  id?: string;
  returnVersionId: string;
  caseId?: string;
  version?: number;
  versionNumber?: number;
  templateId?: string;
  templateVersion?: number;
  templateSha256?: string;
  formCode?: string;
  taxYear?: number;
  status: 'DRAFT' | 'SUBMITTED' | 'APPROVED' | 'RETURNED' | 'SUPERSEDED' | 'STALE';
  stale: Array<Record<string, any>>;
  forms: Array<{
    formId: string;
    formVersion: string;
    mappingId: string;
    mappingVersion: number;
    valuesSha256?: string;
    [key: string]: any;
  }>;
  missing: Array<{ formId: string; formVersion: string; [key: string]: any }>;
  problems?: Array<Record<string, any>>;
  verificationStatus?: string;
  riskOutcome?: string;
  finalAuthorizationStatus?: string;
  preparedBy?: string;
  reviewedBy?: string;
  reviewNote?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface CalculationRun {
  id: string;
  caseId?: string;
  status: string;
  createdAt?: string;
  outputs?: Record<string, any>;
  [key: string]: any;
}

export interface RunLineage {
  runId: string;
  inputs: Array<Record<string, any>>;
  [key: string]: any;
}

export interface CaseDiagnostics {
  caseId?: string;
  items: Array<Record<string, any>>;
  blockingCount?: number;
  warningCount?: number;
  [key: string]: any;
}

export interface RiskAssessment {
  id?: string;
  outcome: string;
  reasons: string[];
  materialityThresholdCents?: number;
  [key: string]: any;
}

export interface QcQueueItem {
  id: string;
  returnVersionId?: string;
  caseId?: string;
  clientName?: string;
  taxYear?: number;
  status: string;
  riskReasons?: string[];
  [key: string]: any;
}

export interface QcContext {
  item?: QcQueueItem;
  checklist?: {
    checklistVersion?: string;
    items: Array<Record<string, any>>;
    [key: string]: any;
  } & Record<string, any>;
  [key: string]: any;
}

export interface QcResultInput {
  outcome: string;
  notes?: string;
  [key: string]: any;
}

export interface FinalQueueItem {
  id: string;
  returnVersionId?: string;
  caseId?: string;
  clientName?: string;
  taxYear?: number;
  status: string;
  [key: string]: any;
}

export interface FinalContext {
  item?: FinalQueueItem;
  readiness?: Record<string, any>;
  [key: string]: any;
}

export interface SignatureContext {
  id?: string;
  returnVersionId?: string;
  status: string;
  signers?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface ComparisonLine {
  lineCode: string;
  label?: string;
  leftCents?: number;
  rightCents?: number;
  deltaCents?: number;
  status?: string;
  [key: string]: any;
}

export interface ReturnComparison {
  leftVersionId: string;
  rightVersionId: string;
  lines: ComparisonLine[];
  [key: string]: any;
}

export interface ReviewQueueItem {
  id: string;
  caseId?: string;
  clientId?: string;
  clientName?: string;
  taxYear?: number;
  status: string;
  verification: any;
  stale: boolean;
  risk: any;
  riskReasons?: string[];
  [key: string]: any;
}

export interface RuleSetSummary {
  id: string;
  name: string;
  taxYear: number;
  status: string;
  [key: string]: any;
}

export interface RuleSetDetail extends RuleSetSummary {
  rules?: FormRule[];
  sources?: TaxSource[];
  [key: string]: any;
}

export interface RuleSetCoverage {
  coveredCount: number;
  totalCount: number;
  items?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface RuleSetTests {
  passedCount: number;
  failedCount: number;
  cases?: Array<Record<string, any>>;
  [key: string]: any;
}

export class TaxEngineRequestError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'TAX_ENGINE_ERROR') {
    super(message);
    this.name = 'TaxEngineRequestError';
    this.status = status;
    this.code = code;
  }
}

export function taxEngineMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to complete tax engine request.';
}

export function dollarsToCents(input: string | number): number {
  const num = typeof input === 'number' ? input : Number(String(input || '').replace(/[^0-9.-]/g, ''));
  return Number.isFinite(num) ? Math.round(num * 100) : 0;
}

export function isSha256(value: string): boolean {
  return /^[a-f0-9]{64}$/i.test((value || '').trim());
}

export function parseAssignments(raw: string): Array<[string, number]> {
  const pairs: Array<[string, number]> = [];
  for (const line of (raw || '').split('\n')) {
    const idx = line.indexOf('=');
    if (idx > 0) {
      const k = line.slice(0, idx).trim();
      const v = Number(line.slice(idx + 1).trim());
      if (k) pairs.push([k, Number.isFinite(v) ? v : 0]);
    }
  }
  return pairs;
}

export function conclusionBadge(input?: string | TaxConclusion | null): string {
  const status = typeof input === 'string' ? input : input?.status;
  return (status || 'pending').replace(/_/g, ' ');
}

export function staleReason(reason?: string | null): string {
  return reason ? RISK_REASON_LABELS[reason] || reason : 'Input changed since approval';
}

export function evidenceText(item: Record<string, any>): string {
  return item?.label || item?.title || item?.documentName || item?.targetId || 'Evidence record';
}

export function formProblemText(problem: any): string {
  if (typeof problem === 'string') return RETURN_PROBLEM_LABELS[problem] || problem;
  return problem?.message || RETURN_PROBLEM_LABELS[problem?.code] || problem?.code || 'Form mapping issue';
}

export function returnProblemText(problem: any): string {
  return formProblemText(problem);
}

export function returnRiskText(outcome?: any): string {
  if (typeof outcome === 'string') return RISK_OUTCOME_LABELS[outcome] || outcome;
  if (outcome && typeof outcome === 'object') {
    const key = outcome.outcome || outcome.level || outcome.status;
    return (key && RISK_OUTCOME_LABELS[key]) || key || 'Not assessed';
  }
  return 'Not assessed';
}

export function verificationText(status?: any): string {
  const val = typeof status === 'string' ? status : status?.status || 'UNVERIFIED';
  return String(val).replace(/_/g, ' ');
}

export function readinessText(status?: any): string {
  if (typeof status === 'string') return status.replace(/_/g, ' ');
  if (status && typeof status === 'object') return status.ready ? 'Ready' : status.reason || 'Not Ready';
  return 'Not Ready';
}

export function finalAuthorizationText(status?: any): string {
  if (typeof status === 'string') return status.replace(/_/g, ' ');
  if (status && typeof status === 'object') return status.status || status.outcome || 'Pending';
  return 'Pending';
}

export function signaturePackageText(status?: any): string {
  if (typeof status === 'string') return status.replace(/_/g, ' ');
  if (status && typeof status === 'object') return status.status || 'Not Released';
  return 'Not Released';
}

export function comparisonLineText(line: ComparisonLine): string {
  return line.label || line.lineCode || 'Line item';
}

export interface TaxEngineServiceApi {
  listRuleSets: () => Promise<any>;
  listReviewQueue: () => Promise<any>;
  listQcQueue: () => Promise<any>;
  listFinalAuthorizationQueue: () => Promise<any>;
  prepareReturn: (caseId: string, templateRuleId: string) => Promise<any>;
  transitionReturn: (returnVersionId: string, action: string, note?: string) => Promise<any>;
  verifyReturn: (returnVersionId: string) => Promise<any>;
  assessReturnRisk: (returnVersionId: string, amountCents: number) => Promise<any>;
  returnReadiness: (returnVersionId: string) => Promise<any>;
  assignQc: (returnVersionId: string, qcUid: string) => Promise<any>;
  assignFinalAuthorizer: (returnVersionId: string, authorizerUid: string) => Promise<any>;
  [key: string]: (...args: any[]) => Promise<any>;
}

export const taxEngineService: TaxEngineServiceApi = {
  async listRuleSets() {
    return apiRequest('/api/tax-engine/rule-sets');
  },
  async ruleSets() {
    return apiRequest('/api/tax-engine/rule-sets');
  },
  async ruleSet(id: string) {
    return apiRequest(`/api/tax-engine/rule-sets/${encodeURIComponent(id)}`);
  },
  async draftRuleSet(payload: Record<string, any>) {
    return apiRequest('/api/tax-engine/rule-sets', { method: 'POST', body: payload });
  },
  async transition(ruleSetId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/transition`, {
      method: 'POST',
      body: payload,
    });
  },
  async coverage(ruleSetId: string) {
    return apiRequest(`/api/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/coverage`);
  },
  async tests(ruleSetId: string) {
    return apiRequest(`/api/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/tests`);
  },
  async addTest(ruleSetId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/tests`, {
      method: 'POST',
      body: payload,
    });
  },
  async removeTest(ruleSetId: string, testId: string) {
    return apiRequest(`/api/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/tests/${encodeURIComponent(testId)}`, {
      method: 'DELETE',
    });
  },
  async runTests(ruleSetId: string) {
    return apiRequest(`/api/tax-engine/rule-sets/${encodeURIComponent(ruleSetId)}/tests/run`, { method: 'POST' });
  },
  async sources(params?: Record<string, any>) {
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/tax-engine/sources${qs}`);
  },
  async registerSource(payload: Record<string, any>) {
    return apiRequest('/api/tax-engine/sources', { method: 'POST', body: payload });
  },
  async verifySource(sourceId: string, payload?: Record<string, any>) {
    return apiRequest(`/api/tax-engine/sources/${encodeURIComponent(sourceId)}/verify`, {
      method: 'POST',
      body: payload ?? {},
    });
  },
  async formRules(params?: Record<string, any>) {
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/tax-engine/form-rules${qs}`);
  },
  async returnTemplates(params?: Record<string, any>) {
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/tax-engine/return-templates${qs}`);
  },
  async listReviewQueue() {
    return apiRequest('/api/tax-engine/review-queue');
  },
  async reviewQueue() {
    return apiRequest('/api/tax-engine/review-queue');
  },
  async listQcQueue() {
    return apiRequest('/api/tax-engine/qc-queue');
  },
  async qcQueue() {
    return apiRequest('/api/tax-engine/qc-queue');
  },
  async listFinalAuthorizationQueue() {
    return apiRequest('/api/tax-engine/final-authorization-queue');
  },
  async finalQueue() {
    return apiRequest('/api/tax-engine/final-authorization-queue');
  },
  async caseRuns(caseId: string) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/runs`);
  },
  async runLineage(runId: string) {
    return apiRequest(`/api/tax-engine/runs/${encodeURIComponent(runId)}/lineage`);
  },
  async reviewRun(runId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/runs/${encodeURIComponent(runId)}/review`, { method: 'POST', body: payload });
  },
  async caseConclusions(caseId: string) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/conclusions`);
  },
  async proposeConclusion(caseId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/conclusions`, {
      method: 'POST',
      body: payload,
    });
  },
  async reviseConclusion(conclusionId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/conclusions/${encodeURIComponent(conclusionId)}/revise`, {
      method: 'POST',
      body: payload,
    });
  },
  async submitConclusion(conclusionId: string, payload?: Record<string, any>) {
    return apiRequest(`/api/tax-engine/conclusions/${encodeURIComponent(conclusionId)}/submit`, {
      method: 'POST',
      body: payload ?? {},
    });
  },
  async reviewConclusion(conclusionId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/conclusions/${encodeURIComponent(conclusionId)}/review`, {
      method: 'POST',
      body: payload,
    });
  },
  async traceConclusion(conclusionId: string) {
    return apiRequest(`/api/tax-engine/conclusions/${encodeURIComponent(conclusionId)}/trace`);
  },
  async conclusionReadiness(caseId: string) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/conclusion-readiness`);
  },
  async caseDiagnostics(caseId: string) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/diagnostics`);
  },
  async runDiagnostics(caseId: string, payload?: Record<string, any>) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/diagnostics/run`, {
      method: 'POST',
      body: payload ?? {},
    });
  },
  async acknowledgeDiagnostic(diagnosticId: string, payload?: Record<string, any>) {
    return apiRequest(`/api/tax-engine/diagnostics/${encodeURIComponent(diagnosticId)}/acknowledge`, {
      method: 'POST',
      body: payload ?? {},
    });
  },
  async caseFormMappings(caseId: string) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/form-mappings`);
  },
  async formMapping(mappingId: string) {
    return apiRequest(`/api/tax-engine/form-mappings/${encodeURIComponent(mappingId)}`);
  },
  async mapForm(caseId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/form-mappings`, {
      method: 'POST',
      body: payload,
    });
  },
  async caseResearch(caseId: string) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/research`);
  },
  async openResearch(caseId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/research`, {
      method: 'POST',
      body: payload,
    });
  },
  async citeResearch(researchId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/research/${encodeURIComponent(researchId)}/cite`, {
      method: 'POST',
      body: payload,
    });
  },
  async submitResearch(researchId: string, payload?: Record<string, any>) {
    return apiRequest(`/api/tax-engine/research/${encodeURIComponent(researchId)}/submit`, {
      method: 'POST',
      body: payload ?? {},
    });
  },
  async reviewResearch(researchId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/research/${encodeURIComponent(researchId)}/review`, {
      method: 'POST',
      body: payload,
    });
  },
  async caseRisk(caseId: string) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/risk`);
  },
  async assessRisk(caseId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/risk`, {
      method: 'POST',
      body: payload,
    });
  },
  async caseReturns(caseId: string) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/returns`);
  },
  async returnVersion(returnVersionId: string) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}`);
  },
  async returnComparison(returnVersionId: string, otherVersionId?: string) {
    const qs = otherVersionId ? `?compareTo=${encodeURIComponent(otherVersionId)}` : '';
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/comparison${qs}`);
  },
  async prepareReturn(caseId: string, templateRuleId: string) {
    return apiRequest(`/api/tax-engine/cases/${encodeURIComponent(caseId)}/returns`, {
      method: 'POST',
      body: { templateRuleId },
    });
  },
  async transitionReturn(returnVersionId: string, action: string, note?: string) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/transition`, {
      method: 'POST',
      body: { action, note },
    });
  },
  async verifyReturn(returnVersionId: string) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/verify`, { method: 'POST' });
  },
  async assessReturnRisk(returnVersionId: string, amountCents: number) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/risk`, {
      method: 'POST',
      body: { amountCents },
    });
  },
  async returnReadiness(returnVersionId: string) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/readiness`);
  },
  async assignQc(returnVersionId: string, qcUid: string) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/assign-qc`, {
      method: 'POST',
      body: { qcUid },
    });
  },
  async qcContext(returnVersionId: string) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/qc`);
  },
  async recordQc(returnVersionId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/qc`, {
      method: 'POST',
      body: payload,
    });
  },
  async assignFinalAuthorizer(returnVersionId: string, authorizerUid: string) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/assign-final-authorizer`, {
      method: 'POST',
      body: { authorizerUid },
    });
  },
  async finalContext(returnVersionId: string) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/final-authorization`);
  },
  async decideFinal(returnVersionId: string, payload: Record<string, any>) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/final-authorization`, {
      method: 'POST',
      body: payload,
    });
  },
  async signatureContext(returnVersionId: string) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/signature-package`);
  },
  async releaseSignaturePackage(returnVersionId: string, payload?: Record<string, any>) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/signature-package/release`, {
      method: 'POST',
      body: payload ?? {},
    });
  },
  async withdrawSignaturePackage(returnVersionId: string, payload?: Record<string, any>) {
    return apiRequest(`/api/tax-engine/returns/${encodeURIComponent(returnVersionId)}/signature-package/withdraw`, {
      method: 'POST',
      body: payload ?? {},
    });
  },
};
