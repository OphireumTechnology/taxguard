/** Browser client for /api/ai-workforce (61-agent application workforce A00–A60 & A10 pilot). */
import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';
import type { AgentId } from '../ai/types';
import type { WorkforceMatrixRow, WorkforceMatrixTotals } from '../ai/workforceMatrix';

export class AiWorkforceRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    public readonly details?: Record<string, unknown>,
  ) {
    super(code);
    this.name = 'AiWorkforceRequestError';
  }
}

export interface ClientWorkforceScope {
  tenant_id: string;
  client_id: string;
  tax_case_id: string;
  tax_year: number;
}

export interface ClientWorkforceFinding {
  code: string;
  severity: 'INFO' | 'WARNING' | 'HIGH' | 'CRITICAL';
  summary: string;
  evidence_source_ids: string[];
  authority_citations?: string[];
  recommended_human_action: string;
}

export interface ClientWorkforceAdvisory {
  advisory_id: string;
  job_id: string | null;
  agent_id: AgentId;
  agent_name: string;
  batch_id: string;
  workflow_stage: number;
  scope: ClientWorkforceScope;
  status: string;
  summary: string;
  findings: ClientWorkforceFinding[];
  structured_data: Record<string, unknown>;
  evidence_pins: Array<{
    source_id: string;
    document_record_id: string;
    document_version: number;
    source_hash: string;
  }>;
  evidence_fingerprint: string;
  authority_citations: string[];
  required_reviewer_role: string;
  permitted_decisions: string[];
  output_audience: string;
  human_review_required: true;
  authoritative_mutation: false;
  external_submission_allowed: false;
  created_at: string;
  requested_by: string;
}

export interface ClientWorkforceDecision {
  decision_id: string;
  advisory_id: string;
  agent_id: AgentId;
  reviewer_uid: string;
  reviewer_role: string;
  decision: string;
  rationale: string;
  synthetic_staging_gate_used: boolean;
  recorded_at: string;
}

export interface ClientA10InspectionItem {
  advisory: ClientWorkforceAdvisory;
  decisions: ClientWorkforceDecision[];
  stale_evidence: boolean;
  stale_reason: string | null;
  live_decision_available: boolean;
  live_decision_block_reason: string | null;
}

export interface ClientA10JobRecord extends ClientWorkforceScope {
  agent_id: 'A10';
  workflow_stage: 3;
  job_id: string;
  idempotency_key: string;
  status: string;
  advisory_id: string | null;
  error_code: string | null;
  created_at: string;
}

async function request<T>(method: 'GET' | 'POST', path: string, body?: unknown, retrySubmission = false): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new AiWorkforceRequestError(401, 'WORKFORCE_AUTH_REQUIRED');

  const url = apiEndpoint('/api/ai-workforce' + path);
  const options: RequestInit = {
    method,
    cache: 'no-store',
    credentials: 'omit',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  };
  // Reuse the serialized request after an uncertain transport outcome. Never retry decisions.
  const response = await fetch(url, options).catch(error => {
    if (!retrySubmission || !(error instanceof TypeError)) throw error;
    if (getStoredToken() !== token) throw new AiWorkforceRequestError(409, 'SESSION_CHANGED');
    return fetch(url, options);
  });

  const data = await response.json().catch(() => null);
  if (getStoredToken() !== token) {
    throw new AiWorkforceRequestError(409, 'SESSION_CHANGED');
  }
  if (!response.ok) {
    throw new AiWorkforceRequestError(
      response.status,
      typeof data?.code === 'string' ? data.code : 'AI_WORKFORCE_UNAVAILABLE',
      data?.details && typeof data.details === 'object' ? data.details : undefined,
    );
  }
  return data as T;
}

export const aiWorkforceService = {
  getMatrix: () =>
    request<{ rows: WorkforceMatrixRow[]; totals: WorkforceMatrixTotals }>('GET', '/matrix'),

  executeAgent: (
    agentId: AgentId,
    input: {
      request_id: string;
      idempotency_key?: string;
      scope: ClientWorkforceScope;
      workflow_stage: number;
      evidence_source_ids?: string[];
      payload?: Record<string, unknown>;
    },
  ) =>
    request<{ advisory: ClientWorkforceAdvisory }>(
      'POST',
      '/agents/' + encodeURIComponent(agentId) + '/execute',
      { ...input, idempotency_key: input.idempotency_key === undefined ? crypto.randomUUID() : input.idempotency_key },
      true,
    ).then(result => {
      if (!matchesExecutionReceipt(result?.advisory, agentId, input.scope, input.evidence_source_ids ?? [])) {
        throw new AiWorkforceRequestError(503, 'WORKFORCE_ADVISORY_UNCONFIRMED');
      }
      return result;
    }),

  submitA10Job: (input: {
    request_id: string;
    idempotency_key?: string;
    scope: ClientWorkforceScope;
    evidence_source_ids: string[];
  }) => request<{ job: ClientA10JobRecord; created: boolean }>('POST', '/a10/jobs', input, true),

  processA10Job: (jobId: string, tenantId: string) =>
    request<{ job: ClientA10JobRecord; advisory: ClientWorkforceAdvisory; replayed: boolean }>(
      'POST',
      '/a10/jobs/' + encodeURIComponent(jobId) + '/process',
      { tenant_id: tenantId },
    ),

  listA10CaseAdvisories: (scope: ClientWorkforceScope) => {
    const qs = new URLSearchParams({
      tenant_id: scope.tenant_id,
      client_id: scope.client_id,
      tax_year: String(scope.tax_year),
      agent_id: 'A10',
    }).toString();
    return request<{ items: ClientA10InspectionItem[] }>(
      'GET',
      '/cases/' + encodeURIComponent(scope.tax_case_id) + '/advisories?' + qs,
    );
  },

  listCaseAdvisories: (scope: ClientWorkforceScope, agentId?: AgentId) => {
    const params: Record<string, string> = {
      tenant_id: scope.tenant_id,
      client_id: scope.client_id,
      tax_year: String(scope.tax_year),
    };
    if (agentId) params.agent_id = agentId;
    const qs = new URLSearchParams(params).toString();
    return request<{ items: ClientWorkforceAdvisory[] }>(
      'GET',
      '/cases/' + encodeURIComponent(scope.tax_case_id) + '/advisories?' + qs,
    );
  },

  recordDecision: (
    advisoryId: string,
    input: {
      request_id: string;
      agent_id: AgentId;
      scope: ClientWorkforceScope;
      expected_evidence_fingerprint: string;
      decision: string;
      rationale: string;
    },
  ) =>
    request<{ decision: ClientWorkforceDecision }>(
      'POST',
      '/advisories/' + encodeURIComponent(advisoryId) + '/decisions',
      input,
    ),
};

export function workforceErrorMessage(error: unknown): string {
  if (error instanceof AiWorkforceRequestError) {
    const map: Record<string, string> = {
      A10_LIVE_DECISION_PENDING_OWNER_APPROVAL:
        'Live A10 human decision recording is unavailable until the owner approves A10’s reviewer role policy.',
      AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION:
        'Agent A39 is reserved and unassigned pending owner definition (OV-01).',
      A10_JOB_TERMINAL:
        'This duplicate check ended without a confirmed advisory. Contact your TaxGuard administrator with the case reference.',
      WORKFORCE_JOB_CLAIM_CONFLICT:
        'Another request is processing this duplicate check or has already completed it. Refresh the advisory before retrying.',
      WORKFORCE_JOB_CASE_CHANGED:
        'The case record changed after this duplicate check was requested. Refresh the case before running a new check.',
      WORKFORCE_INVALID_EVIDENCE_ID: 'Enter valid evidence source UUIDs before running the check.',
      WORKFORCE_DUPLICATE_EVIDENCE_IDS: 'Select each evidence source only once.',
      WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH:
        'The advisory could not be verified against its recorded evidence. Run a new duplicate check before reviewing.',
      WORKFORCE_EVIDENCE_SUPERSEDED:
        'A selected document version has been superseded. Select the current released evidence before running the duplicate check again.',
      STALE_EVIDENCE_CONFLICT:
        'Underlying document version, status, or quarantine state changed after this advisory was created. Re-run the check before deciding.',
      WORKFORCE_EVIDENCE_UNAVAILABLE:
        'Evidence verification is temporarily unavailable. Your decision was not recorded. Try again when verification is available.',
      WORKFORCE_DECISION_UNCONFIRMED:
        'The decision could not be confirmed. Check the current advisory before trying again.',
      CONCURRENT_DECISION_CONFLICT:
        'A human decision has already been recorded for this advisory.',
      WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED:
        'Maker-checker separation requires an independent reviewer distinct from the requester.',
      WORKFORCE_AUTHORITY_CHANGED:
        'Your access or the case assignment changed during review. Refresh the case before trying again.',
      WORKFORCE_STAFF_ASSIGNMENT_REQUIRED:
        'You must hold an active staff assignment on this client, engagement, and tax year.',
      PRACTICE_MANAGER_CAPABILITY_DENIED: 'AI advice is not open to practice managers. The rest of the case works as usual.',
      WORKFORCE_DATABASE_UNAVAILABLE:
        'The AI workforce database store is not configured in this environment.',
    };
    return map[error.code] ?? `AI workforce request refused (${error.code}).`;
  }
  return 'The AI workforce service is currently unavailable.';
}

export function parseA10EvidenceSelection(input: string): string[] | null {
  const ids = input.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  const uuidPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
  if (ids.length < 1 || ids.length > 10 || new Set(ids).size !== ids.length ||
      ids.some(id => !uuidPattern.test(id))) return null;
  return ids;
}

export function matchesExecutionReceipt(
  advisory: ClientWorkforceAdvisory | undefined,
  agentId: AgentId,
  scope: ClientWorkforceScope,
  selectedIds: readonly string[],
): boolean {
  return advisory?.agent_id === agentId &&
    typeof advisory.advisory_id === 'string' && !!advisory.advisory_id.trim() &&
    typeof advisory.job_id === 'string' && !!advisory.job_id.trim() &&
    advisory.scope?.tenant_id === scope.tenant_id && advisory.scope.client_id === scope.client_id &&
    advisory.scope.tax_case_id === scope.tax_case_id && advisory.scope.tax_year === scope.tax_year &&
    matchesEvidence(advisory, selectedIds);
}

export function matchesA10AdvisoryEvidence(advisory: ClientWorkforceAdvisory, selectedIds: readonly string[]): boolean {
  return advisory?.agent_id === 'A10' && selectedIds.length > 0 && selectedIds.length <= 10 &&
    matchesEvidence(advisory, selectedIds);
}

function matchesEvidence(advisory: ClientWorkforceAdvisory, selectedIds: readonly string[]): boolean {
  const pins = advisory.evidence_pins;
  return advisory.human_review_required === true &&
    advisory.authoritative_mutation === false &&
    advisory.external_submission_allowed === false &&
    typeof advisory.evidence_fingerprint === 'string' && /^[a-f0-9]{64}$/.test(advisory.evidence_fingerprint) &&
    Array.isArray(pins) && pins.length === selectedIds.length &&
    new Set(selectedIds).size === selectedIds.length &&
    selectedIds.every(id => pins.some(pin => pin?.source_id === id)) &&
    pins.every(pin => typeof pin.document_record_id === 'string' && !!pin.document_record_id.trim() &&
      Number.isSafeInteger(pin.document_version) && pin.document_version > 0 &&
      typeof pin.source_hash === 'string' && /^[a-f0-9]{64}$/i.test(pin.source_hash));
}

export function matchesA10DecisionReceipt(
  receipt: unknown,
  expected: ClientWorkforceScope & { advisory_id: string; decision: string; evidence_fingerprint: string; rationale?: string },
): boolean {
  if (!receipt || typeof receipt !== 'object') return false;
  const row = receipt as Record<string, unknown>;
  return typeof row.decision_id === 'string' && row.decision_id.trim().length > 0 &&
    typeof row.reviewer_uid === 'string' && row.reviewer_uid.trim().length > 0 &&
    typeof row.reviewer_role === 'string' && row.reviewer_role.trim().length > 0 &&
    typeof row.recorded_at === 'string' && Number.isFinite(Date.parse(row.recorded_at)) &&
    typeof row.rationale === 'string' && row.rationale.trim().length >= 10 &&
    typeof row.synthetic_staging_gate_used === 'boolean' && row.authoritative_mutation === false &&
    row.agent_id === 'A10' && row.advisory_id === expected.advisory_id &&
    row.decision === expected.decision &&
    (expected.rationale === undefined || row.rationale === expected.rationale) && row.tenant_id === expected.tenant_id &&
    row.client_id === expected.client_id && row.tax_case_id === expected.tax_case_id &&
    row.tax_year === expected.tax_year && row.bound_evidence_fingerprint === expected.evidence_fingerprint;
}

export function a11ReviewResult(data: unknown, expected?: string) {
  const row = data as Record<string, unknown>;
  if (!row || row.human_review_required !== true || row.authoritative_mutation !== false ||
      row.external_submission_allowed !== false || typeof row.reviewFingerprint !== 'string' ||
      !/^[a-f0-9]{64}$/.test(row.reviewFingerprint)) throw new Error('Invalid review response');
  if (expected !== undefined) {
    if (expected !== row.reviewFingerprint || typeof row.advisoryId !== 'string' ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(row.advisoryId)) {
      throw new Error('Invalid snapshot receipt');
    }
    return { message: 'Snapshot saved for human review. No approval recorded.', pin: null };
  }
  if (row.reviewBlocker === null && row.linkedCount === 1) {
    return { message: 'One fact linked. Check the workpaper and source before saving.', pin: row.reviewFingerprint };
  }
  if (row.reviewBlocker === 'PREPARER_REQUIRED') return { message: 'Only the assigned preparer can save.', pin: null };
  return { message: 'Check the source version, requirement and workpaper before saving.', pin: null };
}

export async function reviewA11Link(scope: ClientWorkforceScope, fields: Record<string, string>, pin?: string) {
  const sourceVersion = Number(fields.sourceVersion);
  if (!Number.isSafeInteger(sourceVersion) || sourceVersion < 1) throw new Error('Invalid version');
  const { sourceId, factKey, value, requirementId, workpaperId } = fields;
  const data = await request<unknown>('POST', pin ? '/a11/snapshots' : '/a11/preview', {
    scope, evidence_source_ids: [sourceId],
    case_facts: [{ sourceId, sourceVersion, factKey, value, requirementId, workpaperId }],
    expectedReviewFingerprint: pin,
  });
  return a11ReviewResult(data, pin);
}
