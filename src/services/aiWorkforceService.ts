import { workforceStaffRoles } from '../shared/workforceStaffRoles';
import { a10ComparisonKey, validA10Rationale, validA10ActiveError, validA10Actions, validA10Principal, uniqueA10ReviewHistory } from '../shared/a10ReviewHistory';
import { a10Instant, sameA10Instant, validA10DecisionTime } from '../shared/a10ReviewTime';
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
  tenant_id?: string;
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

export interface ClientCaseDocument { source_id: string; document_id: string; document_version: number; file_name: string; category: string | null }

export interface ClientPracticeResult { advisory: ClientWorkforceAdvisory; decisions: ClientWorkforceDecision[]; own: boolean }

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
    if (getStoredToken() !== token) throw new AiWorkforceRequestError(409, 'SESSION_CHANGED');
    if (!retrySubmission || !(error instanceof TypeError)) throw error;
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

  listCaseDocuments: (scope: ClientWorkforceScope) =>
    request<{ items: ClientCaseDocument[] }>('POST', '/case-documents', { scope }).then(result => {
      if (!Array.isArray(result?.items) || result.items.some(d => typeof d?.source_id !== 'string' || typeof d.file_name !== 'string' || !Number.isSafeInteger(d.document_version))) {
        throw new AiWorkforceRequestError(503, 'AI_WORKFORCE_UNAVAILABLE');
      }
      return result.items;
    }),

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

  listPracticeResults: () => request<{ items: ClientPracticeResult[] }>('GET', '/practice-results').then(result => {
    if (!Array.isArray(result?.items) || result.items.some(r => typeof r?.advisory?.advisory_id !== 'string' || !Array.isArray(r.decisions) || typeof r.own !== 'boolean')) {
      throw new AiWorkforceRequestError(503, 'AI_WORKFORCE_UNAVAILABLE');
    }
    return result.items;
  }),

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
      WORKFORCE_AUTH_REQUIRED: 'Your session has ended. Sign in again.',
      WORKFORCE_SESSION_REVOKED: 'Your session has ended. Sign in again.',
      WORKFORCE_ROLE_DENIED: 'Your role may not run this agent.',
      WORKFORCE_STAGE_MISMATCH: 'This agent does not work in the current stage of the case.',
      WORKFORCE_KILL_SWITCH_ACTIVE: 'An administrator has stopped this agent. Nothing was run or recorded.',
      WORKFORCE_INVALID_EVIDENCE_SELECTION: 'Select at least one checked document of this case.',
      WORKFORCE_RAW_CONTENT_OR_SECRET_FORBIDDEN: 'The input contains document content or a secret. Enter amounts and references only.',
      WORKFORCE_SENSITIVE_CONTENT_BLOCKED: 'The input contains a taxpayer number or other sensitive data. Remove it and try again.',
      WORKFORCE_EXECUTION_IN_PROGRESS: 'This request is still running. Try again in five minutes if no result appears.',
      WORKFORCE_PREVIOUS_ATTEMPT_FAILED: 'The first attempt with this input failed. Reload the case and run it again.',
      WORKFORCE_REVIEWER_ROLE_DENIED: 'Your role may not judge this result. It needs the reviewer named on the result.',
      WORKFORCE_MAKER_CHECKER_PREPARER_REVIEW_DENIED: 'The preparer of the case cannot judge this result. The assigned reviewer has to do it.',
      COLLECTION_REVIEW_UNAVAILABLE: 'Nothing has been requested from this client yet, so there is nothing to judge.',
      PRACTICE_MANAGER_CAPABILITY_DENIED: 'AI advice is not open to practice managers. The rest of the case works as usual.',
      WORKFORCE_DATABASE_UNAVAILABLE:
        'The AI workforce database store is not configured in this environment.',
    };
    return map[error.code] ?? `AI workforce request refused (${error.code}).`;
  }
  return 'The AI workforce service is currently unavailable.';
}

// Match the document capability's UUID versions and variant, not job or decision IDs.
const a10DocumentId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

export function parseA10EvidenceSelection(input: string): string[] | null {
  const ids = input.trim().toLowerCase().split(/[\s,]+/).filter(Boolean);
  if (ids.length < 1 || ids.length > 10 || new Set(ids).size !== ids.length ||
      ids.some(id => !a10DocumentId.test(id))) return null;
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

/** The answer covers exactly the selected records, each with a version and a checksum. */
function matchesEvidence(advisory: ClientWorkforceAdvisory, selectedIds: readonly string[]): boolean {
  const pins = advisory.evidence_pins;
  return advisory.human_review_required === true && advisory.authoritative_mutation === false &&
    advisory.external_submission_allowed === false &&
    typeof advisory.evidence_fingerprint === 'string' && /^[a-f0-9]{64}$/.test(advisory.evidence_fingerprint) &&
    Array.isArray(pins) && pins.length === selectedIds.length &&
    new Set(selectedIds).size === selectedIds.length &&
    selectedIds.every(id => pins.some(pin => pin?.source_id === id)) &&
    pins.every(pin => typeof pin.document_record_id === 'string' && !!pin.document_record_id.trim() &&
      Number.isSafeInteger(pin.document_version) && pin.document_version > 0 &&
      typeof pin.source_hash === 'string' && /^[a-f0-9]{64}$/i.test(pin.source_hash));
}

export function verifiedA10GroupCount(advisory: ClientWorkforceAdvisory): number | null {
  return verifiedA10Groups(advisory)?.length ?? null;
}

export function verifiedA10Groups(advisory: ClientWorkforceAdvisory) {
  const pins = advisory.evidence_pins;
  const data = advisory.structured_data;
  if (advisory.batch_id !== 'BATCH_1_FOUNDATION_COLLECTION' ||
      advisory.output_audience !== 'STAFF_REVIEWER' || !validA10Principal(advisory.requested_by) ||
      !matchesA10ReceiptPins(pins, pins) || advisory.agent_id !== 'A10' ||
      advisory.status !== 'ADVISORY' || advisory.workflow_stage !== 3 ||
      advisory.human_review_required !== true || advisory.authoritative_mutation !== false ||
      advisory.external_submission_allowed !== false ||
      data?.coverage !== 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY' || data.fraud_assessed !== false ||
      data.authoritative_mutation !== false || data.document_deletion_performed !== false ||
      data.tax_record_altered !== false || !Array.isArray(data.duplicate_groups)) return null;

  const documents = new Map<string, ClientWorkforceAdvisory['evidence_pins'][number]>();
  const groups = new Map<string, Set<string>>();
  for (const pin of pins) {
    const id = pin.document_record_id.toLowerCase();
    const prior = documents.get(id);
    if (prior && (prior.document_version !== pin.document_version || prior.source_hash !== pin.source_hash)) return null;
    documents.set(id, pin);
    const ids = groups.get(pin.source_hash) ?? new Set<string>();
    ids.add(id);
    groups.set(pin.source_hash, ids);
  }
  for (const [hash, ids] of groups) if (ids.size < 2) groups.delete(hash);
  const coverage = {
    selected_source_count: pins.length,
    distinct_document_count: documents.size,
    duplicate_document_count: [...groups.values()].reduce((sum, ids) => sum + ids.size, 0),
  };
  // Each distinct hash accounts for one record before counting additional matches.
  if ('additional_matching_record_count' in data &&
      (data.additional_matching_record_count !== coverage.duplicate_document_count - groups.size ||
       !('selected_source_count' in data))) return null;
  // Older reports omit all three counts. Reject partial or inconsistent snapshots.
  if (Object.keys(coverage).some(key => key in data) &&
      Object.entries(coverage).some(([key, value]) => data[key] !== value)) return null;
  const count = groups.size;
  if (data.duplicate_group_count !== count || data.duplicate_groups.length !== count) return null;
  // Legacy projections omit findings. When present, each hash group must
  // account for exactly one finding and all its selected source references.
  if ('findings' in advisory) {
    const findings = advisory.findings;
    if (!Array.isArray(findings) || findings.length !== Math.max(1, count)) return null;
    const remaining = new Set(groups.keys());
    for (const finding of findings) {
      const sources = finding?.evidence_source_ids;
      if (!Array.isArray(sources) || !sources.length ||
          finding.code !== (count ? 'EXACT_BYTE_DUPLICATE_DETECTED' : 'NO_EXACT_BYTE_DUPLICATE') ||
          finding.severity !== (count ? 'WARNING' : 'INFO')) return null;
      const hash = pins.find(pin => pin.source_id === sources[0])?.source_hash;
      if (!hash || (count && !remaining.delete(hash))) return null;
      const expected = count ? pins.filter(pin => pin.source_hash === hash) : pins;
      if (sources.length !== expected.length || !expected.every(pin => sources.includes(pin.source_id))) return null;
    }
  }
  for (const group of data.duplicate_groups) {
    const ids = groups.get(group?.source_hash);
    if (!ids || !Array.isArray(group.document_record_ids) || group.document_record_ids.length !== ids.size) return null;
    for (const id of group.document_record_ids) {
      if (typeof id !== 'string' || !ids.delete(id.toLowerCase())) return null;
    }
    groups.delete(group.source_hash);
  }
  // Use only validated pins for display. Multiple source references may name one record.
  return [...new Set([...documents.values()].map(pin => pin.source_hash))].sort()
    .map(hash => [...documents.keys()].sort().filter(id => documents.get(id)?.source_hash === hash)
      .map(id => ({
        id,
        version: documents.get(id)!.document_version,
        sources: pins.filter(pin => pin.document_record_id.toLowerCase() === id)
          .map(pin => pin.source_id).sort(),
      })))
    .filter(records => records.length > 1);
}

export function matchesA10AdvisoryEvidence(advisory: ClientWorkforceAdvisory, selectedIds: readonly string[]): boolean {
  if (!Array.isArray(selectedIds) || selectedIds.length < 1 || selectedIds.length > 10) return false;
  const selected = new Set<string>();
  for (const id of selectedIds) {
    if (typeof id !== 'string' || !a10DocumentId.test(id)) return false;
    selected.add(id.toLowerCase());
  }
  if (selected.size !== selectedIds.length) return false;
  return verifiedA10GroupCount(advisory) !== null && advisory.human_review_required === true &&
    advisory.authoritative_mutation === false &&
    advisory.external_submission_allowed === false &&
    typeof advisory.evidence_fingerprint === 'string' && /^[a-f0-9]{64}$/.test(advisory.evidence_fingerprint) &&
    Array.isArray(advisory.evidence_pins) && advisory.evidence_pins.length === selectedIds.length &&
    advisory.evidence_pins.every(pin => selected.delete(pin.source_id.toLowerCase()));
}

function matchesA10ReceiptPins(pins: ClientWorkforceAdvisory['evidence_pins'], versions: unknown): boolean {
  if (!Array.isArray(pins) || pins.length < 1 || pins.length > 10 ||
      !Array.isArray(versions) || versions.length !== pins.length) return false;
  const pending = new Map<string, ClientWorkforceAdvisory['evidence_pins'][number]>();
  for (const pin of pins) {
    if (typeof pin?.source_id !== 'string' || !a10DocumentId.test(pin.source_id) ||
        typeof pin.document_record_id !== 'string' || !a10DocumentId.test(pin.document_record_id) ||
        !Number.isSafeInteger(pin.document_version) || pin.document_version < 1 ||
        typeof pin.source_hash !== 'string' || !/^[a-f0-9]{64}$/.test(pin.source_hash)) return false;
    pending.set(pin.source_id.toLowerCase(), pin);
  }
  if (pending.size !== pins.length) return false;
  for (const version of versions) {
    if (typeof version?.source_id !== 'string') return false;
    const key = version.source_id.toLowerCase();
    const pin = pending.get(key);
    if (!pin || version.document_record_id !== pin.document_record_id ||
        version.document_version !== pin.document_version || version.source_hash !== pin.source_hash) return false;
    pending.delete(key);
  }
  return pending.size === 0;
}

export function matchesA10DecisionReceipt(
  receipt: unknown,
  expected: ClientWorkforceScope & { advisory_id: string; decision: string; evidence_fingerprint: string; rationale?: string; advisory?: ClientWorkforceAdvisory },
): boolean {
  if (!receipt || typeof receipt !== 'object') return false;
  const row = receipt as Record<string, unknown>;
  const advisory = expected.advisory;
  if (advisory !== undefined) {
    if (!advisory || verifiedA10GroupCount(advisory) === null ||
        !advisory.scope || advisory.scope.tenant_id !== expected.tenant_id ||
        advisory.scope.client_id !== expected.client_id || advisory.scope.tax_case_id !== expected.tax_case_id ||
        advisory.scope.tax_year !== expected.tax_year ||
        advisory.required_reviewer_role !== 'PENDING_OWNER_APPROVAL' ||
        row.synthetic_staging_gate_used !== true || !matchesA10ReceiptPins(advisory.evidence_pins, row.bound_evidence_versions) ||
        advisory.advisory_id !== expected.advisory_id ||
        advisory.evidence_fingerprint !== expected.evidence_fingerprint ||
        typeof advisory.created_at !== 'string' || typeof row.recorded_at !== 'string' ||
        !validA10DecisionTime(advisory.created_at, row.recorded_at) ||
        !validA10Principal(advisory.requested_by) ||
        typeof row.reviewer_uid !== 'string' ||
        a10ComparisonKey(row.reviewer_uid) === a10ComparisonKey(advisory.requested_by) ||
        !validA10Actions(advisory.permitted_decisions) ||
        !advisory.permitted_decisions.some(action => action === expected.decision)) return false;
  }
  return validA10Principal(row.decision_id) &&
    validA10Principal(row.reviewer_uid) &&
    workforceStaffRoles.some(role => role === row.reviewer_role) &&
    typeof row.recorded_at === 'string' && a10Instant(row.recorded_at) !== null &&
    validA10Rationale(row.rationale) &&
    typeof row.synthetic_staging_gate_used === 'boolean' && row.authoritative_mutation === false &&
    row.agent_id === 'A10' && row.advisory_id === expected.advisory_id &&
    row.decision === expected.decision &&
    (expected.rationale === undefined || row.rationale === expected.rationale) && row.tenant_id === expected.tenant_id &&
    row.client_id === expected.client_id && row.tax_case_id === expected.tax_case_id &&
    row.tax_year === expected.tax_year && row.bound_evidence_fingerprint === expected.evidence_fingerprint;
}


// One pending review per advisory, held only for the lifetime of the scoped panel.
export function lostA10Access(error: unknown): boolean {
  // A stopped agent is refused with 403 too, but the person still has access: they are told that it was stopped.
  return error instanceof AiWorkforceRequestError &&
    (error.status === 401 || (error.status === 403 && error.code !== 'WORKFORCE_KILL_SWITCH_ACTIVE') || error.code === 'SESSION_CHANGED');
}

export function shouldRecheckA10Decision(error: unknown, requestId: string): boolean {
  if (!requestId) return false;
  if (!(error instanceof AiWorkforceRequestError)) return true;
  if (lostA10Access(error) || error.code === 'STALE_EVIDENCE_CONFLICT') return false;
  // Evidence may become unavailable during the post-commit read. Never repeat the write.
  return error.status >= 500 || error.status === 408 || error.code === 'WORKFORCE_DECISION_UNCONFIRMED' ||
    error.code === 'CONCURRENT_DECISION_CONFLICT';
}

export function retainA10Drafts(
  drafts: Record<string, string>,
  editable: ReadonlySet<string>,
): Record<string, string> {
  const keys = Object.keys(drafts);
  if (keys.every(key => editable.has(key))) return drafts;
  return Object.fromEntries(keys.filter(key => editable.has(key)).map(key => [key, drafts[key]]));
}

export function createA10DecisionRequests(uuid: () => string = () => crypto.randomUUID()) {
  // Keep recent attempts only within the current evidence snapshot. An edited
  // draft must not displace a request whose acknowledgement may have been lost.
  const pending = new Map<string, { fingerprint: string; attempts: Map<string, string> }>();
  const limit = 8;
  return {
    requestId(advisoryId: string, fingerprint: string, decision: string, rationale: string) {
      let entry = pending.get(advisoryId);
      if (!entry || entry.fingerprint !== fingerprint) {
        entry = { fingerprint, attempts: new Map<string, string>() };
        pending.set(advisoryId, entry);
      }
      const intent = JSON.stringify([decision, rationale.trim()]);
      const attempts = entry.attempts;
      const id = attempts.get(intent) ?? 'a10-dec-' + uuid();
      attempts.delete(intent);
      attempts.set(intent, id);
      if (attempts.size > limit) {
        const oldest = attempts.keys().next();
        if (!oldest.done) attempts.delete(oldest.value);
      }
      return id;
    },
    retainSnapshots(current: ReadonlyMap<string, string>) {
      for (const [id, entry] of pending) {
        if (current.get(id) !== entry.fingerprint) pending.delete(id);
      }
    },
    clear(advisoryId: string) {
      pending.delete(advisoryId);
    },
  };
}

// Inspection rows have already passed scope and evidence validation in loadAdvisories.
export { uniqueA10ReviewHistory };

export function verifiedA10ReviewSnapshot(
  items: readonly ClientA10InspectionItem[] | undefined,
  expected: ClientWorkforceAdvisory,
  receipt?: ClientWorkforceDecision,
): ClientWorkforceDecision | undefined {
  if (!uniqueA10ReviewHistory(items) || !matchesStoredA10Advisory(items, expected)) return undefined;
  const saved = items?.find(item => item.advisory.advisory_id === expected.advisory_id);
  if (!saved) return undefined;
  const decision = confirmedA10Review(items, expected.advisory_id, receipt);
  if (!decision) return undefined;
  const intent = {
    ...expected.scope, advisory_id: expected.advisory_id, evidence_fingerprint: expected.evidence_fingerprint,
    decision: decision.decision, rationale: decision.rationale,
  };
  if (!matchesA10DecisionReceipt(decision, { ...intent, advisory: saved.advisory }) ||
      !matchesA10DecisionReceipt(decision, { ...intent, advisory: expected }) ||
      (receipt && !matchesA10DecisionReceipt(receipt, { ...intent, advisory: expected }))) return undefined;
  return decision;
}

function coherentA10Scope(items: readonly ClientA10InspectionItem[] | undefined, scope: ClientWorkforceScope): boolean {
  if (!scope || !validA10Principal(scope.tenant_id) || !validA10Principal(scope.client_id) ||
      !validA10Principal(scope.tax_case_id) || !Number.isSafeInteger(scope.tax_year) || scope.tax_year <= 0) return false;
  const matches = (row: Partial<ClientWorkforceScope>) => row?.tenant_id === scope.tenant_id &&
    row.client_id === scope.client_id && row.tax_case_id === scope.tax_case_id && row.tax_year === scope.tax_year;
  return !!items?.every(({ advisory, decisions, live_decision_available, live_decision_block_reason }) => {
    if (!matches(advisory.scope) ||
        live_decision_block_reason === 'WORKFORCE_DECISION_HISTORY_CONFLICT' ||
        live_decision_block_reason === 'WORKFORCE_DECISION_BINDING_MISMATCH') return false;
    // A persisted disposition closes the review even if the advisory is now stale.
    if (decisions.length === 0) return live_decision_block_reason !== 'CONCURRENT_DECISION_CONFLICT';
    return live_decision_available === false && live_decision_block_reason === 'CONCURRENT_DECISION_CONFLICT' &&
      decisions.every(receipt =>
      matchesA10DecisionReceipt(receipt, {
        ...scope, advisory, advisory_id: advisory.advisory_id,
        evidence_fingerprint: advisory.evidence_fingerprint, decision: receipt.decision,
      }));
  });
}

export function confirmedA10Review(
  items: readonly ClientA10InspectionItem[] | undefined,
  advisoryId: string,
  receipt?: ClientWorkforceDecision,
): ClientWorkforceDecision | undefined {
  if (!uniqueA10ReviewHistory(items)) return undefined;
  const matches = items?.filter(item => item.advisory.advisory_id === advisoryId);
  if (matches?.length !== 1) return undefined;
  const item = matches[0];
  if (!item || item.stale_evidence !== false || item.live_decision_available !== false ||
      item.stale_reason !== null || item.live_decision_block_reason !== 'CONCURRENT_DECISION_CONFLICT' ||
      item.decisions.length !== 1) return undefined;
  const saved = item.decisions[0];
  if (!saved || saved.synthetic_staging_gate_used !== true || saved.advisory_id !== advisoryId) return undefined;
  const advisory = item.advisory;
  if (!coherentA10Scope(items, advisory.scope)) return undefined;
  const expected = { ...advisory.scope, advisory, advisory_id: advisoryId,
    evidence_fingerprint: advisory.evidence_fingerprint, decision: saved.decision };
  if (!matchesA10DecisionReceipt(saved, expected) ||
      (receipt && !matchesA10DecisionReceipt(receipt, expected))) return undefined;
  if (receipt && (saved.decision_id !== receipt.decision_id ||
      saved.agent_id !== 'A10' || receipt.agent_id !== 'A10' ||
      saved.advisory_id !== receipt.advisory_id || saved.tenant_id !== receipt.tenant_id ||
      saved.decision !== receipt.decision || saved.rationale !== receipt.rationale ||
      saved.reviewer_uid !== receipt.reviewer_uid || saved.reviewer_role !== receipt.reviewer_role ||
      saved.synthetic_staging_gate_used !== receipt.synthetic_staging_gate_used ||
      !sameA10Instant(saved.recorded_at, receipt.recorded_at))) return undefined;
  return saved;
}

// Processing and inspection are separate requests. Require one current copy of the same job.
export function confirmedA10Advisory(
  items: readonly ClientA10InspectionItem[] | undefined,
  expected: ClientWorkforceAdvisory,
): boolean {
  const fingerprint = expected.structured_data?.submission_request_fingerprint;
  return typeof fingerprint === 'string' && /^[0-9a-f]{64}$/.test(fingerprint) &&
    uniqueA10ReviewHistory(items) && matchesStoredA10Advisory(items, expected);
}

// Historical decisions can predate submission fingerprints.
function matchesStoredA10Advisory(
  items: readonly ClientA10InspectionItem[] | undefined,
  expected: ClientWorkforceAdvisory,
): boolean {
  if (!expected.job_id || !expected.advisory_id || !coherentA10Scope(items, expected.scope)) return false;
  const rows = items?.filter(({ advisory }) =>
    advisory.advisory_id === expected.advisory_id || advisory.job_id === expected.job_id);
  if (rows?.length !== 1 || rows[0]?.stale_evidence !== false || rows[0].stale_reason !== null) return false;
  const saved = rows[0].advisory;
  const before = expected.permitted_decisions;
  const after = saved.permitted_decisions;
  if (expected.required_reviewer_role !== 'PENDING_OWNER_APPROVAL' ||
      saved.required_reviewer_role !== expected.required_reviewer_role ||
      !validA10Actions(before) || !validA10Actions(after) || before.length !== after.length ||
      !before.every(action => after.some(candidate => candidate === action))) return false;
  // Both reports must independently reproduce the groups from the same pinned records.
  if (verifiedA10GroupCount(expected) === null) return false;
  return saved.advisory_id === expected.advisory_id && saved.job_id === expected.job_id &&
    saved.scope?.tenant_id === expected.scope.tenant_id && saved.scope.client_id === expected.scope.client_id &&
    saved.scope.tax_case_id === expected.scope.tax_case_id && saved.scope.tax_year === expected.scope.tax_year &&
    saved.requested_by === expected.requested_by && !!saved.requested_by &&
    sameA10Instant(saved.created_at, expected.created_at) &&
    typeof saved.evidence_fingerprint === 'string' && /^[a-f0-9]{64}$/.test(saved.evidence_fingerprint) &&
    saved.evidence_fingerprint === expected.evidence_fingerprint &&
    saved.structured_data?.submission_request_fingerprint === expected.structured_data?.submission_request_fingerprint &&
    matchesA10ReceiptPins(expected.evidence_pins, saved.evidence_pins) &&
    verifiedA10GroupCount(saved) !== null;
}

export function matchesA10Completion(submitted: ClientA10JobRecord, completed: ClientA10JobRecord, replayed: boolean): boolean {
  if (!submitted || !completed || typeof replayed !== 'boolean' ||
      submitted.agent_id !== 'A10' || submitted.workflow_stage !== 3 ||
      completed.agent_id !== 'A10' || completed.workflow_stage !== 3 ||
      completed.status !== 'COMPLETED' ||
      !validA10Principal(completed.advisory_id) ||
      typeof submitted.job_id !== 'string' || !submitted.job_id.trim() ||
      typeof submitted.idempotency_key !== 'string' || !submitted.idempotency_key.trim() ||
      typeof submitted.created_at !== 'string' || typeof completed.created_at !== 'string' ||
      !sameA10Instant(submitted.created_at, completed.created_at) ||
      a10SubmissionError(submitted, false) !== null || completed.error_code !== null) return false;
  // Another worker may finish a queued job between submission and processing.
  if (submitted.status === 'COMPLETED' && (!replayed || submitted.advisory_id !== completed.advisory_id)) return false;
  return submitted.job_id === completed.job_id && submitted.idempotency_key === completed.idempotency_key &&
    submitted.tenant_id === completed.tenant_id && submitted.client_id === completed.client_id &&
    submitted.tax_case_id === completed.tax_case_id && submitted.tax_year === completed.tax_year;
}

// Preserve server-side claim recovery for in-flight jobs and replay for completed jobs.
export function a10SubmissionError(job: ClientA10JobRecord, created: boolean): string | null {
  const invalid = 'A10_PROCESSING_UNCONFIRMED';
  if (!job || typeof created !== 'boolean' || job.agent_id !== 'A10' || job.workflow_stage !== 3 ||
      !validA10Principal(job.job_id) || !validA10Principal(job.idempotency_key) ||
      !validA10Principal(job.tenant_id) || !validA10Principal(job.client_id) ||
      !validA10Principal(job.tax_case_id) || !Number.isSafeInteger(job.tax_year) || job.tax_year <= 0 ||
      typeof job.created_at !== 'string' ||
      !a10Instant(job.created_at)) return invalid;
  if (created && (job.status !== 'QUEUED' || job.error_code !== null)) return invalid;
  if (job.status === 'COMPLETED') {
    return validA10Principal(job.advisory_id) && job.error_code === null
      ? null : invalid;
  }
  if (job.advisory_id !== null) return invalid;
  switch (job.status) {
    case 'QUEUED':
    case 'PROCESSING': return validA10ActiveError(job.error_code) ? null : invalid;
    case 'STALE': return 'STALE_EVIDENCE_CONFLICT';
    case 'FAILED':
    case 'DENIED': return 'A10_JOB_TERMINAL';
    default: return invalid;
  }
}

// Drafts are in memory inside a case-scoped panel. A changed review must start blank.
export function a10DraftKey(advisory: Pick<ClientWorkforceAdvisory,
  'advisory_id' | 'job_id' | 'evidence_fingerprint' | 'requested_by' | 'permitted_decisions'> &
  Partial<Pick<ClientWorkforceAdvisory, 'scope' | 'required_reviewer_role' | 'evidence_pins'>>): string {
  const scope = advisory.scope;
  // Stable across API ordering changes, distinct for any change to the reviewed snapshot.
  const pins = advisory.evidence_pins?.map(pin => JSON.stringify([
    pin.source_id, pin.document_record_id, pin.document_version, pin.source_hash,
  ])).sort();
  return JSON.stringify([scope?.tenant_id, scope?.client_id, scope?.tax_case_id, scope?.tax_year,
    advisory.required_reviewer_role, pins, advisory.advisory_id, advisory.job_id, advisory.evidence_fingerprint,
    advisory.requested_by, [...advisory.permitted_decisions].sort()]);
}

export function selectedA10Disposition<T extends string>(options: readonly T[], choice: string | undefined) {
  return options.find(option => option === choice);
}

// Match the server's a10DecisionId even when the original POST response was lost.
export async function matchesA10RequestId(
  tenant: string, advisory: string, requestId: string, receipt?: ClientWorkforceDecision,
): Promise<boolean> {
  if (!receipt || !validA10Principal(tenant) || !validA10Principal(advisory) ||
      receipt.tenant_id !== tenant || receipt.agent_id !== 'A10' || receipt.advisory_id !== advisory ||
      typeof requestId !== 'string' || !requestId.trim() || requestId.length > 128 ||
      !validA10Principal(receipt.reviewer_uid)) return false;
  const { reviewer_uid, decision_id } = receipt;
  try {
    const payload = JSON.stringify(['A10:decision:v1', tenant, advisory, reviewer_uid, requestId]);
    const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(payload)));
    const hex = Array.from(bytes, byte => byte.toString(16).padStart(2, '0')).join('');
    const variant = ((parseInt(hex.charAt(16), 16) & 3) | 8).toString(16);
    const id = [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16),
      variant + hex.slice(17, 20), hex.slice(20, 32)].join('-');
    return decision_id === id && receipt.decision_id === decision_id &&
      receipt.reviewer_uid === reviewer_uid && receipt.advisory_id === advisory &&
      receipt.tenant_id === tenant && receipt.agent_id === 'A10';
  } catch {
    return false;
  }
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

// Capture before submission. Returning to Stage Three starts a new review context.
export function createA10ProcessingGuard() {
  let generation = 0;
  return {
    invalidate() { generation++; },
    checkpoint() {
      const started = generation;
      return () => started === generation;
    },
    capture() {
      const submitted = generation;
      return async function processIfCurrent<T>(process: () => Promise<T>) {
        if (submitted !== generation) return undefined;
        try {
          const result = await process();
          return submitted === generation ? result : undefined;
        } catch (error) {
          if (submitted !== generation && !lostA10Access(error)) return undefined;
          throw error;
        }
      };
    },
  };
}
