import { validA10Rationale, validA10ActiveError, A10_REVIEW_ACTIONS, validA10Actions, validA10Principal, uniqueA10ReviewHistory } from '../../../shared/a10ReviewHistory';
import { a10Instant, sameA10Instant, validA10DecisionTime } from '../../../shared/a10ReviewTime';
export { validA10DecisionTime };
import { isDeepStrictEqual } from 'node:util';
import { randomUUID } from 'node:crypto';
import { inspectSelectedDocumentDuplicates } from '../documents/DocumentDuplicateAdvisory';
import type { EvidenceMetadata } from '../capabilities/contracts';
import {
  assertActiveActor,
  hasValidA10EvidenceBinding,
  WORKFORCE_UUID_PATTERN,
  hasValidA10Pins,
  assertCaseScopeMatch,
  assertDecisionAuthority,
  permitsSyntheticReviewer,
  a10ReviewConflict,
  assertKillSwitchClear,
  assertRoleAllowed,
  assertTenantScope,
  buildEvidencePins,
  detectStaleEvidence,
  sha256Json,
  validateScope,
  validateEvidenceSelection,
  verifyAuthorizedEvidence,
} from './authority';
import {
  WorkforceError,
  type HumanDecisionAction,
  type WorkforceAdvisoryOutput,
  type WorkforceEnvironment,
  type WorkforceHumanDecisionRecord,
  type WorkforceHumanDecisionRequest,
  type WorkforceJobRecord,
  type WorkforceStaffRole,
  type WorkforceStore,
} from './contracts';

const A10_ALLOWED_ROLES: readonly WorkforceStaffRole[] = [
  'accountant',
  'bookkeeper',
  'reviewer',
  'senior_reviewer',
  'cpa',
  'ea',
];

const A10_PERMITTED_DECISIONS: readonly HumanDecisionAction[] = A10_REVIEW_ACTIONS;

export function a10Presentation(
  pins: WorkforceAdvisoryOutput['evidence_pins'],
  groups: readonly { source_hash: string; document_record_ids: readonly string[] }[],
  legacySummary?: string,
) {
  const count = new Set(pins.map(pin => pin.document_record_id.toLowerCase())).size;
  const original = `${pins.length} selected authorized document(s)`;
  const selection = count === pins.length || legacySummary ===
    `Advisory: ${groups.length} exact byte-duplicate ${groups.length ? 'group(s)' : 'groups'} found among ${original}. Fraud is not assessed; human review required.`
    ? original
    : `${count} distinct authorized document record(s) from ${pins.length} selected sources`;
  const findings = groups.length > 0
  ? groups.map(group => ({
      code: 'EXACT_BYTE_DUPLICATE_DETECTED',
      severity: 'WARNING' as const,
      summary: `Exact SHA-256 byte match across ${group.document_record_ids.length} document records (${group.source_hash.slice(0, 12)}...). Equal hashes indicate equal recorded bytes only, never fraud.`,
      evidence_source_ids: pins
        .filter(p => p.source_hash === group.source_hash)
        .map(p => p.source_id),
      recommended_human_action:
        'Inspect duplicate uploads in Stage Three and record an independent staff disposition without deleting source audit history.',
    }))
  : [
      {
        code: 'NO_EXACT_BYTE_DUPLICATE',
        severity: 'INFO' as const,
        summary: `No exact SHA-256 byte duplicates detected across ${selection}.`,
        evidence_source_ids: pins.map(p => p.source_id),
        recommended_human_action: 'Review and acknowledge Stage Three duplicate check advisory.',
      },
    ];
  return {
    summary:
    groups.length > 0
      ? `Advisory: ${groups.length} exact byte-duplicate group(s) found among ${selection}. Fraud is not assessed; human review required.`
      : `Advisory: 0 exact byte-duplicate groups found among ${selection}. Fraud is not assessed; human review required.`,
    findings,
  };
}

// Storage reads must preserve the same advisory-only boundaries as new A10 jobs.
export function hasA10ReviewBoundary(advisory: WorkforceAdvisoryOutput): boolean {
  return advisory.agent_id === 'A10' && advisory.workflow_stage === 3 &&
    advisory.batch_id === 'BATCH_1_FOUNDATION_COLLECTION' && advisory.status === 'ADVISORY' &&
    advisory.output_audience === 'STAFF_REVIEWER' && advisory.human_review_required === true &&
    advisory.authoritative_mutation === false && advisory.external_submission_allowed === false &&
    validA10Principal(advisory.requested_by);
}

export function a10CoverageCounts(pins: WorkforceAdvisoryOutput['evidence_pins']) {
  const documents = new Map<string, Set<string>>();
  for (const pin of pins) {
    const ids = documents.get(pin.source_hash) ?? new Set<string>();
    ids.add(pin.document_record_id.toLowerCase());
    documents.set(pin.source_hash, ids);
  }
  const sizes = [...documents.values()].map(ids => ids.size);
  return {
    // Count records beyond one per hash, without selecting an original or recommending deletion.
    additional_matching_record_count: sizes.reduce((sum, size) => sum + size - 1, 0),
    selected_source_count: pins.length,
    distinct_document_count: new Set(pins.map(pin => pin.document_record_id.toLowerCase())).size,
    duplicate_document_count: sizes.reduce((total, size) => total + (size > 1 ? size : 0), 0),
  };
}

export function validA10CoverageCounts(data: WorkforceAdvisoryOutput['structured_data'], pins: WorkforceAdvisoryOutput['evidence_pins']) {
  const { additional_matching_record_count, ...original } = a10CoverageCounts(pins);
  const entries = Object.entries(original);
  if ('additional_matching_record_count' in data) {
    return data.additional_matching_record_count === additional_matching_record_count &&
      entries.every(([key, value]) => data[key] === value);
  }
  // Earlier advisories omitted the entire breakdown.
  return entries.every(([key]) => !(key in data)) || entries.every(([key, value]) => data[key] === value);
}

export function buildA10Output(
  advisoryId: string, jobId: string | null, scope: WorkforceAdvisoryOutput['scope'],
  pins: WorkforceAdvisoryOutput['evidence_pins'], fingerprint: string, submissionFingerprint: unknown,
  groups: Parameters<typeof a10Presentation>[1], options: readonly HumanDecisionAction[],
  createdAt: string, requestedBy: string,
): WorkforceAdvisoryOutput {
  return {
    advisory_id: advisoryId,
    job_id: jobId,
    agent_id: 'A10',
    agent_name: 'Duplicate / Fraud Indicator Agent (Narrow Byte-Duplicate Check)',
    batch_id: 'BATCH_1_FOUNDATION_COLLECTION',
    workflow_stage: 3,
    scope,
    status: 'ADVISORY',
    ...a10Presentation(pins, groups),
    structured_data: {
      ...(typeof submissionFingerprint === 'string' && /^[0-9a-f]{64}$/.test(submissionFingerprint)
        ? { submission_request_fingerprint: submissionFingerprint }
        : {}),
      coverage: 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY',
      fraud_assessed: false,
      authoritative_mutation: false,
      document_deletion_performed: false,
      tax_record_altered: false,
      ...a10CoverageCounts(pins),
      duplicate_group_count: groups.length,
      duplicate_groups: groups.map(g => ({
        source_hash: g.source_hash,
        document_record_ids: [...g.document_record_ids],
      })),
    },
    evidence_pins: pins,
    evidence_fingerprint: fingerprint,
    authority_citations: ['TaxGuard OV-01 (Narrow Byte-Duplicate Scope)', 'TaxGuard Stage 3 Document Integrity Gate'],
    required_reviewer_role: 'PENDING_OWNER_APPROVAL',
    permitted_decisions: [...options],
    output_audience: 'STAFF_REVIEWER',
    human_review_required: true,
    authoritative_mutation: false,
    external_submission_allowed: false,
    created_at: createdAt,
    requested_by: requestedBy,
  };
}

// Rebuild validated stored results without forwarding adapter-specific fields.
export function a10ReviewOutput(row: WorkforceAdvisoryOutput): WorkforceAdvisoryOutput {
  const { tenant_id, client_id, tax_case_id, tax_year } = row.scope;
  const pins = row.evidence_pins.map(({ source_id, document_record_id, source_hash, document_version }) =>
    ({ source_id, document_record_id, source_hash, document_version }));
  const records = new Map<string, Set<string>>();
  for (const pin of pins) {
    const ids = records.get(pin.source_hash) ?? new Set<string>();
    ids.add(pin.document_record_id.toLowerCase());
    records.set(pin.source_hash, ids);
  }
  const groups = [...records].filter(([, ids]) => ids.size > 1)
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([source_hash, ids]) => ({ source_hash, document_record_ids: [...ids].sort() }));
  const options = row.required_reviewer_role === 'PENDING_OWNER_APPROVAL' &&
    validA10ReviewOptions(row.permitted_decisions) ? row.permitted_decisions : [];
  return buildA10Output(row.advisory_id, row.job_id, { tenant_id, client_id, tax_case_id, tax_year },
    pins, row.evidence_fingerprint, row.structured_data.submission_request_fingerprint,
    groups, options, row.created_at, row.requested_by);
}

function matchesA10Results(advisory: WorkforceAdvisoryOutput): boolean {
  if (!hasA10ReviewBoundary(advisory)) return false;
  const data = advisory.structured_data;
  if (!data || data.coverage !== 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY' ||
      data.fraud_assessed !== false || data.authoritative_mutation !== false ||
      data.document_deletion_performed !== false || data.tax_record_altered !== false ||
      !Array.isArray(data.duplicate_groups) || !Array.isArray(advisory.findings)) return false;

  const records = new Map<string, Set<string>>();
  for (const pin of advisory.evidence_pins) {
    const ids = records.get(pin.source_hash) ?? new Set<string>();
    if (typeof pin.document_record_id !== 'string') return false;
    ids.add(pin.document_record_id.toLowerCase());
    records.set(pin.source_hash, ids);
  }
  if (!validA10CoverageCounts(data, advisory.evidence_pins)) return false;
  const expected = [...records].filter(([, ids]) => ids.size > 1)
    .sort(([a], [b]) => a.localeCompare(b));
  const groups = data.duplicate_groups;
  if (data.duplicate_group_count !== expected.length || groups.length !== expected.length ||
      advisory.findings.length !== Math.max(1, expected.length)) return false;

  const presentation = a10Presentation(advisory.evidence_pins, expected.map(([source_hash, ids]) => ({
    source_hash, document_record_ids: [...ids].sort(),
  })), advisory.summary);
  if (advisory.summary !== presentation.summary) return false;
  for (const [index, canonical] of presentation.findings.entries()) {
    const finding = advisory.findings[index];
    const match = expected[index];
    if (match) {
      const group = groups[index];
      if (!group || typeof group !== 'object' || Array.isArray(group) ||
          group.source_hash !== match[0] ||
          JSON.stringify(group.document_record_ids) !== JSON.stringify([...match[1]].sort())) return false;
    }
    if (finding?.code !== canonical.code || finding.severity !== canonical.severity ||
        finding.summary !== canonical.summary ||
        finding.recommended_human_action !== canonical.recommended_human_action ||
        JSON.stringify(finding.evidence_source_ids) !== JSON.stringify(canonical.evidence_source_ids)) return false;
  }
  return true;
}

// A status transition may change progress fields, never the submitted evidence or audit identity.
export function matchesA10JobTransition(job: WorkforceJobRecord, next: WorkforceJobRecord): boolean {
  const before = job.metadata_payload;
  const after = next.metadata_payload;
  return next.job_id === job.job_id && next.tenant_id === job.tenant_id &&
    next.client_id === job.client_id && next.tax_case_id === job.tax_case_id &&
    next.tax_year === job.tax_year && next.case_record_id === job.case_record_id &&
    next.agent_id === 'A10' && next.workflow_stage === 3 &&
    next.requested_by === job.requested_by && next.idempotency_key === job.idempotency_key &&
    sameA10Instant(job.created_at, next.created_at) &&
    validA10DecisionTime(job.updated_at, next.updated_at) &&
    !!before && !!after && typeof before.evidence_fingerprint === 'string' &&
    after.evidence_fingerprint === before.evidence_fingerprint &&
    after.submission_request_fingerprint === before.submission_request_fingerprint &&
    after.purpose === before.purpose && after.evidence_count === before.evidence_count &&
    Array.isArray(job.evidence_source_ids) && Array.isArray(next.evidence_source_ids) &&
    isDeepStrictEqual(job.evidence_source_ids, next.evidence_source_ids);
}

// Legacy jobs and advisories can both predate request tracking. Never downgrade
// a tracked submission into an untracked replay.
export function matchesA10Submission(jobFingerprint: unknown, advisoryFingerprint: unknown): boolean {
  if (jobFingerprint === undefined) return advisoryFingerprint === undefined;
  return typeof jobFingerprint === 'string' && /^[0-9a-f]{64}$/.test(jobFingerprint) &&
    advisoryFingerprint === jobFingerprint;
}

function consistentA10JobState(job: WorkforceJobRecord): boolean {
  if (!validA10DecisionTime(job.created_at, job.updated_at)) return false;
  if (job.status === 'COMPLETED') {
    return typeof job.advisory_id === 'string' && WORKFORCE_UUID_PATTERN.test(job.advisory_id) &&
      job.error_code === null;
  }
  if (job.status === 'QUEUED' || job.status === 'PROCESSING') {
    return job.advisory_id === null && validA10ActiveError(job.error_code);
  }
  return job.advisory_id === null &&
    ['FAILED', 'DENIED', 'STALE'].includes(job.status);
}

// Recompute the historical comparison from pinned records. Current access and
// evidence freshness are checked separately before allowing a decision.
function matchesDuplicateReport(advisory: WorkforceAdvisoryOutput): boolean {
  if (!hasValidA10EvidenceBinding(advisory.evidence_pins, advisory.evidence_fingerprint)) return false;
  const data = advisory.structured_data;
  if (data?.coverage !== 'SELECTED_AUTHORIZED_DOCUMENTS_ONLY' || data.fraud_assessed !== false ||
      data.authoritative_mutation !== false || (data.document_deletion_performed !== undefined && data.document_deletion_performed !== false) ||
      (data.tax_record_altered !== undefined && data.tax_record_altered !== false) || !Array.isArray(data.duplicate_groups)) return false;

  const byHash = new Map<string, Set<string>>();
  for (const pin of advisory.evidence_pins) {
    const ids = byHash.get(pin.source_hash) ?? new Set<string>();
    ids.add(pin.document_record_id);
    byHash.set(pin.source_hash, ids);
  }
  const expected = [...byHash].filter(([, ids]) => ids.size > 1)
    .sort(([a], [b]) => a.localeCompare(b));
  // Dispatcher reports historically contain groups without a separate count.
  if (data.submission_request_fingerprint !== undefined || data.duplicate_group_count !== undefined) {
    if (data.duplicate_group_count !== expected.length) return false;
  }
  return data.duplicate_groups.length === expected.length &&
    data.duplicate_groups.every((group, index) => {
      const [hash, ids] = expected[index];
      const sorted = [...ids].sort();
      if (!group || typeof group !== "object" || Array.isArray(group)) return false;
      const records = group.document_record_ids;
      return group.source_hash === hash && Array.isArray(records) &&
        records.length === sorted.length &&
        sorted.every((id, position) => records[position] === id);
    });
}

export function validA10ReviewOptions(options: unknown): options is readonly HumanDecisionAction[] {
  return validA10Actions(options);
}

export interface A10SubmitJobInput {
  readonly request_id: string;
  readonly idempotency_key?: string;
  readonly scope: {
    readonly tenant_id: string;
    readonly client_id: string;
    readonly tax_case_id: string;
    readonly tax_year: number;
  };
  readonly evidence_source_ids: readonly string[];
}

export interface A10CaseAdvisoryInspection {
  readonly advisory: WorkforceAdvisoryOutput;
  readonly decisions: readonly WorkforceHumanDecisionRecord[];
  readonly stale_evidence: boolean;
  readonly stale_reason: string | null;
  readonly live_decision_available: boolean;
  readonly live_decision_block_reason: string | null;
}

/**
 * End-to-End Pilot Workflow for A10 (Duplicate/Fraud Indicator Agent — narrow byte-duplicate check).
 *
 * Reuses `inspectSelectedDocumentDuplicates` from `src/server/ai/documents/DocumentDuplicateAdvisory.ts`.
 * Preserves:
 * - Tenant, client, case, tax year, staff assignment, Stage 3 workflow gate, document version,
 *   RELEASED/VERIFIED status, and CLEAN quarantine checks.
 * - Metadata-only job payloads (never stores raw taxpayer document bytes or secrets).
 * - Idempotency on repeated submissions.
 * - Live authority recheck both at worker start and at human decision recording.
 * - Atomic concurrent decision conflict protection and stale-evidence rejection.
 * - Live production decision action stays unavailable until owner approves A10's pending reviewer role;
 *   explicit synthetic staging permission enables full end-to-end staging/test validation.
 * - Never auto-declares fraud, deletes documents, or alters tax records.
 */
// UUIDv8 derived from the request identity. Payload changes must collide and be rejected.
export function a10DecisionId(tenant: string, advisory: string, reviewer: string, requestId: string): string {
  const hex = sha256Json(['A10:decision:v1', tenant, advisory, reviewer, requestId]);
  const variant = ((parseInt(hex[16], 16) & 3) | 8).toString(16);
  return [hex.slice(0, 8), hex.slice(8, 12), '8' + hex.slice(13, 16),
    variant + hex.slice(17, 20), hex.slice(20, 32)].join('-');
}

// Normalize synchronous adapter failures and rejected promises so each caller
// can apply its own retry, redaction or claim-release policy.
async function readA10Evidence(
  env: Pick<WorkforceEnvironment, 'loadEvidence'>,
  ...args: Parameters<WorkforceEnvironment['loadEvidence']>
): ReturnType<WorkforceEnvironment['loadEvidence']> {
  // Keep the authorization inputs independent of the storage adapter.
  const [tenantId, scope, sourceIds] = args;
  const rows = await env.loadEvidence(tenantId, Object.freeze({ ...scope }), Object.freeze([...sourceIds]));
  if (!Array.isArray(rows)) throw new Error('Invalid A10 evidence response');
  for (const row of rows) {
    if (typeof row?.source_id !== 'string' || !row.source_id.trim()) {
      throw new Error('Invalid A10 evidence response');
    }
  }
  return rows;
}

export async function handleA10EvidenceReadFailure(
  error: unknown, store: Pick<WorkforceStore, 'updateJobStatus'>,
  tenantId: string, jobId: string, claimId: string,
): Promise<never> {
  // Only the explicit transient evidence failure may override a typed error.
  if (error instanceof WorkforceError &&
      (error.code !== 'WORKFORCE_EVIDENCE_UNAVAILABLE' || error.status !== 503)) throw error;
  try {
    await store.updateJobStatus(tenantId, jobId, 'QUEUED', {
      claim_id: claimId, error_code: 'WORKFORCE_EVIDENCE_UNAVAILABLE',
    });
  } catch (releaseError) {
    // An uncertain release must not trigger a second, terminal status write.
    if (releaseError instanceof WorkforceError && releaseError.code === 'WORKFORCE_JOB_CLAIM_CONFLICT') {
      throw releaseError;
    }
  }
  throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
}

export async function verifyA10DecisionEvidence(
  env: Pick<WorkforceEnvironment, 'loadEvidence'>,
  scope: Parameters<typeof detectStaleEvidence>[2],
  pins: WorkforceAdvisoryOutput['evidence_pins'],
) {
  // Never send an empty or ambiguous selection to the evidence adapter.
  if (!hasValidA10Pins(pins)) {
    throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'EVIDENCE_SOURCE_INVALID' });
  }
  // Keep the comparison baseline private while the adapter awaits storage.
  const originalScope = { ...scope };
  const originalPins = pins.map(pin => ({ ...pin }));
  const lookupScope = { ...originalScope };
  const lookupIds = originalPins.map(pin => pin.source_id);
  const liveEvidence = await readA10Evidence(env,
    originalScope.tenant_id,
    lookupScope,
    lookupIds,
  ).catch(error => {
    if (error instanceof WorkforceError) throw error;
    throw new WorkforceError('WORKFORCE_EVIDENCE_UNAVAILABLE', 503);
  });
  if (!isDeepStrictEqual(originalScope, scope) || !isDeepStrictEqual(originalScope, lookupScope) ||
      !isDeepStrictEqual(lookupIds, originalPins.map(pin => pin.source_id)) ||
      !isDeepStrictEqual(originalPins, pins)) {
    throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'EVIDENCE_SELECTION_CHANGED' });
  }
  const staleness = detectStaleEvidence(originalPins, liveEvidence, originalScope);
  if (staleness.stale) {
    throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, {
      reason: staleness.reason,
    });
  }
}

export async function persistA10Decision(
  store: Pick<WorkforceStore, 'listAdvisoryDecisions' | 'recordDecisionAtomic'>,
  submitted: WorkforceHumanDecisionRecord,
  reauthorize?: () => Promise<void>,
): Promise<{ recorded: WorkforceHumanDecisionRecord; replay: boolean }> {
  try {
    // Pin the reviewer's intent before any asynchronous policy or storage call.
    const record = a10DecisionReceipt(submitted);
    const loadHistory = () => store.listAdvisoryDecisions(record.tenant_id, record.advisory_id);
    const read = async (afterWrite = false) => {
      let rows: Awaited<ReturnType<typeof loadHistory>>;
      try {
        rows = await loadHistory();
      } catch (error) {
        // A fresh preflight transaction can recover from an aborted transaction
        // only after checking current access. Never retry the decision write.
        // Each history lookup starts a fresh SQL transaction. PostgreSQL may abort
        // the previous one for serialization failure (40001) or deadlock (40P01).
        if (!(error instanceof Error) || error instanceof WorkforceError ||
            !('code' in error) || typeof error.code !== 'string') throw error;
        const aborted = error.code === '40001' || error.code === '40P01';
        const disconnected = ['ECONNRESET', 'ETIMEDOUT', 'EPIPE', '08006'].includes(error.code);
        if (afterWrite ? !(aborted || disconnected) : !(aborted && reauthorize)) throw error;
        if (reauthorize) await reauthorize();
        rows = await loadHistory();
      }
      // Reject changes to adapter-owned history while reviewer access is refreshed.
      const snapshot = structuredClone(rows);
      // Assignment or staging policy can change during either history lookup.
      if (reauthorize) await reauthorize();
      if (!isDeepStrictEqual(snapshot, rows)) {
        throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
      }
      return snapshot;
    };
    let history = await read();
    let acknowledged = false;
    let receipt: WorkforceHumanDecisionRecord | undefined;
    if (Array.isArray(history) && history.length === 0) {
      try {
        receipt = await store.recordDecisionAtomic(structuredClone(record));
        acknowledged = true;
      } catch (error) {
        // Another request may have committed after the initial read. Never retry the write here.
        // A transport failure can lose the acknowledgement after commit.
        // Preserve explicit policy failures and reconcile ambiguous writes by read only.
        if (error instanceof WorkforceError && error.code !== 'CONCURRENT_DECISION_CONFLICT' &&
            error.code !== 'WORKFORCE_DECISION_UNCONFIRMED') throw error;
        history = await read(true);
        if (!Array.isArray(history) || !history.length) throw error;
      }
      // Confirm the write independently, outside the write recovery handler.
      if (acknowledged) {
        // Preserve the original acknowledgement before the adapter can reuse its row buffer.
        const originalReceipt = receipt && a10DecisionReceipt(receipt);
        history = await read(true);
        if (!originalReceipt || !Array.isArray(history) || !history.length) {
          throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
        }
        if (history.length === 1) {
          const normalize = (row: WorkforceHumanDecisionRecord) => ({
            ...a10DecisionReceipt(row), recorded_at: a10Instant(row.recorded_at),
          });
          if (!a10Instant(originalReceipt.recorded_at) || !isDeepStrictEqual(normalize(originalReceipt), normalize(history[0]))) {
            throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
          }
        }
      }
    }
    if (!Array.isArray(history)) throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
    if (history.length > 1) throw new WorkforceError('WORKFORCE_DECISION_HISTORY_CONFLICT', 409);
    const prior = history[0];
    // Compare only the original intent. A retry has a new server timestamp.
    const intent = (row: WorkforceHumanDecisionRecord) => ({
      ...a10DecisionReceipt(row), recorded_at: undefined,
    });
    if (!isDeepStrictEqual(intent(prior), intent(record))) {
      throw new WorkforceError('CONCURRENT_DECISION_CONFLICT', 409);
    }
    // A lost acknowledgement can only be reconciled against a dated durable decision.
    if (!a10Instant(prior.recorded_at)) {
      throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
    }
    return { recorded: a10DecisionReceipt(prior), replay: !acknowledged };
  } catch (error) {
    if (error instanceof WorkforceError) throw error;
    throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
  }
}

// Only expose contract fields. Storage adapters may attach internal columns.
export function a10DecisionReceipt(row: WorkforceHumanDecisionRecord): WorkforceHumanDecisionRecord {
  const {
    decision_id, advisory_id, tenant_id, client_id, tax_case_id, tax_year, agent_id,
    bound_evidence_fingerprint, reviewer_uid, reviewer_role, decision, rationale,
    synthetic_staging_gate_used, authoritative_mutation, recorded_at,
  } = row;
  return Object.freeze({
    decision_id, advisory_id, tenant_id, client_id, tax_case_id, tax_year, agent_id,
    bound_evidence_fingerprint, reviewer_uid, reviewer_role, decision, rationale,
    synthetic_staging_gate_used, authoritative_mutation, recorded_at,
    bound_evidence_versions: Object.freeze(row.bound_evidence_versions.map(pin => Object.freeze({
      source_id: pin.source_id, document_record_id: pin.document_record_id,
      document_version: pin.document_version, source_hash: pin.source_hash,
    }))),
  });
}

// A broken binding invalidates every derived finding, including source IDs in summaries.
export function unavailableA10Inspection(
  advisoryId: string, scope: WorkforceAdvisoryOutput['scope'],
  failure: 'binding' | 'stale' | 'unavailable' = 'binding',
): A10CaseAdvisoryInspection {
  const reason = failure === 'unavailable' ? 'WORKFORCE_EVIDENCE_UNAVAILABLE'
    : failure === 'stale' ? 'STALE_EVIDENCE_CONFLICT' : 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH';
  const { tenant_id, client_id, tax_case_id, tax_year } = scope;
  return {
    advisory: {
      advisory_id: advisoryId, job_id: null, agent_id: 'A10',
      agent_name: 'Duplicate / Fraud Indicator Agent (Narrow Byte-Duplicate Check)',
      batch_id: 'BATCH_1_FOUNDATION_COLLECTION', workflow_stage: 3,
      scope: { tenant_id, client_id, tax_case_id, tax_year },
      status: 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED',
      summary: failure === 'unavailable'
        ? 'Evidence is temporarily unavailable. Retry loading this review.'
        : 'Evidence could not be verified. Request a new duplicate check.',
      findings: [], structured_data: {}, evidence_pins: [], evidence_fingerprint: '',
      authority_citations: [], required_reviewer_role: 'PENDING_OWNER_APPROVAL',
      permitted_decisions: [], output_audience: 'STAFF_REVIEWER', human_review_required: true,
      authoritative_mutation: false, external_submission_allowed: false, created_at: '', requested_by: '',
    },
    decisions: [], stale_evidence: true, stale_reason: reason,
    live_decision_available: false, live_decision_block_reason: reason,
  };
}

function validRetryIdentifier(value: unknown): value is string {
  return typeof value === 'string' && value.length <= 128 && validA10Principal(value);
}

export class A10DuplicateWorkflowService {
  constructor(
    private readonly env: WorkforceEnvironment,
    private readonly store: WorkforceStore,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async submitDuplicateCheckJob(
    token: string,
    rawInput: A10SubmitJobInput,
  ): Promise<{ job: WorkforceJobRecord; created: boolean }> {
    const scope = { ...validateScope(rawInput?.scope) };
    // Use the exact identifiers validated here for storage and audit correlation.
    const requestId = rawInput.request_id;
    const suppliedKey = rawInput.idempotency_key;
    if (!validRetryIdentifier(requestId)) {
      throw new WorkforceError('WORKFORCE_INVALID_REQUEST_ID', 400);
    }
    if (suppliedKey !== undefined && !validRetryIdentifier(suppliedKey)) {
      throw new WorkforceError('WORKFORCE_INVALID_IDEMPOTENCY_KEY', 400);
    }
    const requestFingerprint = sha256Json({ tenant_id: scope.tenant_id, request_id: requestId });
    const selection = Object.getOwnPropertyDescriptor(rawInput, 'evidence_source_ids');
    const ids: unknown = selection?.enumerable && 'value' in selection ? selection.value : undefined;
    validateEvidenceSelection(ids, 10);
    const selectedSourceIds = Object.freeze(ids.map(id => id.toLowerCase()));

    const actor = await this.env.verifyActor(token);
    assertActiveActor(actor);
    assertTenantScope(actor, scope);
    assertRoleAllowed(actor, A10_ALLOWED_ROLES);

    const killSwitches = await this.env.getKillSwitches(actor.tenant_id);
    assertKillSwitchClear(killSwitches, 'A10', 3, ['document.read']);

    const caseRecord = await this.env.loadCase(actor.tenant_id, scope);
    assertCaseScopeMatch(caseRecord, scope, [3]);

    const assigned = await this.env.isStaffAssigned(actor, caseRecord);
    if (!assigned) {
      throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
    }

    const loadedEvidence = await readA10Evidence(this.env, actor.tenant_id, scope, selectedSourceIds)
      .catch(error => {
        if (error instanceof WorkforceError) throw error;
        throw new WorkforceError('WORKFORCE_EVIDENCE_UNAVAILABLE', 503);
      });
    const verifiedEvidence = verifyAuthorizedEvidence(selectedSourceIds, loadedEvidence, scope, 10);
    const { pins, fingerprint } = buildEvidencePins(verifiedEvidence);

    const idempotencyKey =
      suppliedKey || sha256Json({
            agent_id: 'A10',
            scope,
            evidence_fingerprint: fingerprint,
          });

    const freshActor = await this.env.verifyActor(token);
    assertActiveActor(freshActor);
    if (!validA10Principal(freshActor.uid) || freshActor.uid !== actor.uid || freshActor.tenant_id !== actor.tenant_id || freshActor.role !== actor.role) {
      throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    }
    const freshCase = await this.env.loadCase(freshActor.tenant_id, scope);
    assertCaseScopeMatch(freshCase, scope, [3]);
    if (freshCase.case_record_id !== caseRecord.case_record_id || !await this.env.isStaffAssigned(freshActor, freshCase)) {
      throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    }
    assertKillSwitchClear(await this.env.getKillSwitches(freshActor.tenant_id), 'A10', 3, ['document.read']);

    const proposedJobId = randomUUID();
    const submitted = await this.store.createOrGetJob({
      job_id: proposedJobId,
      idempotency_key: idempotencyKey,
      tenant_id: scope.tenant_id,
      client_id: scope.client_id,
      tax_case_id: scope.tax_case_id,
      tax_year: scope.tax_year,
      case_record_id: caseRecord.case_record_id,
      agent_id: 'A10',
      workflow_stage: 3,
      requested_by: actor.uid,
      evidence_source_ids: pins.map(p => p.source_id),
      metadata_payload: {
        purpose: 'DOCUMENT_DUPLICATE_CHECK',
        evidence_count: pins.length,
        submission_request_fingerprint: requestFingerprint,
        evidence_fingerprint: fingerprint,
      },
      status: 'QUEUED',
      advisory_id: null,
      error_code: null,
    }).catch((error: unknown) => {
      if (error instanceof WorkforceError) throw error;
      throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
    });
    const job = submitted?.job;
    if (typeof submitted?.created !== 'boolean' || !job ||
      typeof job.job_id !== 'string' || !WORKFORCE_UUID_PATTERN.test(job.job_id) ||
      job.idempotency_key !== idempotencyKey || job.agent_id !== 'A10' || job.workflow_stage !== 3 ||
      job.tenant_id !== scope.tenant_id || job.client_id !== scope.client_id ||
      job.tax_case_id !== scope.tax_case_id || job.tax_year !== scope.tax_year ||
      job.case_record_id !== caseRecord.case_record_id ||
      job.requested_by !== actor.uid ||
      job.metadata_payload?.evidence_fingerprint !== fingerprint ||
      job.metadata_payload.purpose !== 'DOCUMENT_DUPLICATE_CHECK' ||
      job.metadata_payload.evidence_count !== pins.length ||
      typeof job.metadata_payload.submission_request_fingerprint !== 'string' ||
      !/^[0-9a-f]{64}$/.test(job.metadata_payload.submission_request_fingerprint) ||
      (submitted.created && job.metadata_payload.submission_request_fingerprint !== requestFingerprint) ||
      !Array.isArray(job.evidence_source_ids) ||
      job.evidence_source_ids.length !== pins.length ||
      pins.some((pin, index) => pin.source_id !== job.evidence_source_ids[index])) {
      throw new WorkforceError('WORKFORCE_IDEMPOTENCY_SCOPE_CONFLICT', 409);
    }
    // Only a fresh INSERT must echo this attempt's ID and initial queue state.
    // A retry may legitimately return an earlier job that has already advanced.
    if (submitted.created && (job.job_id !== proposedJobId || job.status !== 'QUEUED' ||
        job.advisory_id !== null || job.error_code !== null)) {
      throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
    }
    if (!consistentA10JobState(job)) throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
    return submitted;
  }

  async processDuplicateCheckJob(
    token: string,
    tenantId: string,
    jobId: string,
  ): Promise<{ job: WorkforceJobRecord; advisory: WorkforceAdvisoryOutput; replayed: boolean }> {
    const actor = await this.env.verifyActor(token);
    assertActiveActor(actor);
    if (actor.tenant_id !== tenantId) {
      throw new WorkforceError('WORKFORCE_CROSS_TENANT_DENIED', 403);
    }

    if (typeof jobId !== 'string' || !WORKFORCE_UUID_PATTERN.test(jobId)) {
      throw new WorkforceError('WORKFORCE_INVALID_JOB_ID', 400);
    }

    const job = await this.store.getJob(actor.tenant_id, jobId);
    if (!job || job.job_id !== jobId || job.tenant_id !== actor.tenant_id ||
        job.agent_id !== 'A10' || job.workflow_stage !== 3) {
      throw new WorkforceError('WORKFORCE_JOB_NOT_FOUND', 404);
    }

    const scope = {
      tenant_id: job.tenant_id,
      client_id: job.client_id,
      tax_case_id: job.tax_case_id,
      tax_year: job.tax_year,
    };

    assertRoleAllowed(actor, A10_ALLOWED_ROLES);
    const killSwitches = await this.env.getKillSwitches(actor.tenant_id);
    assertKillSwitchClear(killSwitches, 'A10', 3, ['document.read']);

    const caseRecord = await this.env.loadCase(actor.tenant_id, scope);
    assertCaseScopeMatch(caseRecord, scope, [3]);

    const assigned = await this.env.isStaffAssigned(actor, caseRecord);
    if (!assigned) {
      throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
    }

    if (caseRecord.case_record_id !== job.case_record_id) {
      throw new WorkforceError('WORKFORCE_JOB_CASE_CHANGED', 409);
    }

    if (!validA10DecisionTime(job.created_at, job.updated_at)) {
      throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
    }

    const recheckProcessorAuthority = async () => {
      const freshActor = await this.env.verifyActor(token);
      assertActiveActor(freshActor);
      if (!validA10Principal(freshActor.uid) || freshActor.uid !== actor.uid || freshActor.tenant_id !== actor.tenant_id || freshActor.role !== actor.role) {
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      }
      const freshCase = await this.env.loadCase(freshActor.tenant_id, scope);
      assertCaseScopeMatch(freshCase, scope, [3]);
      if (freshCase.case_record_id !== job.case_record_id || !await this.env.isStaffAssigned(freshActor, freshCase)) {
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      }
      assertKillSwitchClear(await this.env.getKillSwitches(freshActor.tenant_id), 'A10', 3, ['document.read']);
    };

    if (job.status === 'STALE') {
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
    }

    if (job.status === 'FAILED' || job.status === 'DENIED') {
      throw new WorkforceError('A10_JOB_TERMINAL', 409);
    }

    // Replays use current case authorization and preserve the completed record.
    const replayCompleted = async (completed: WorkforceJobRecord) => {
      if (!consistentA10JobState(completed)) throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
      const advisory = completed.advisory_id
        ? await this.store.getAdvisory(actor.tenant_id, completed.advisory_id).catch(() => {
            throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
          })
        : null;
      if (!advisory || advisory.advisory_id !== completed.advisory_id || advisory.job_id !== completed.job_id || advisory.agent_id !== 'A10' ||
          advisory.requested_by !== completed.requested_by ||
          advisory.workflow_stage !== 3 || advisory.scope?.tenant_id !== scope.tenant_id ||
          advisory.scope.client_id !== scope.client_id || advisory.scope.tax_case_id !== scope.tax_case_id ||
          advisory.scope.tax_year !== scope.tax_year ||
          advisory.evidence_fingerprint !== completed.metadata_payload?.evidence_fingerprint ||
          !Array.isArray(completed.evidence_source_ids) ||
          !matchesDuplicateReport(advisory) ||
          !hasValidA10EvidenceBinding(advisory.evidence_pins, advisory.evidence_fingerprint) ||
          !matchesA10Results(advisory) ||
          advisory.evidence_pins.length !== completed.evidence_source_ids.length ||
          advisory.evidence_pins.some((pin, index) => pin.source_id !== completed.evidence_source_ids[index])) {
        throw new WorkforceError('WORKFORCE_PROCESSING_FAILED', 503);
      }
      const submissionFingerprint = advisory.structured_data?.submission_request_fingerprint;
      if (!matchesA10Submission(completed.metadata_payload.submission_request_fingerprint, submissionFingerprint)) {
        throw new WorkforceError('WORKFORCE_PROCESSING_FAILED', 503);
      }
      // The completed advisory lookup may span an assignment or kill-switch change.
      await recheckProcessorAuthority();
      const liveEvidence = await readA10Evidence(this.env, actor.tenant_id, scope, completed.evidence_source_ids)
        .catch(error => {
          if (error instanceof WorkforceError) throw error;
          throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
        });
      const staleness = detectStaleEvidence(advisory.evidence_pins, liveEvidence, scope);
      if (staleness.stale) {
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: staleness.reason });
      }
      await recheckProcessorAuthority();
      return { job: completed, advisory: a10ReviewOutput(advisory), replayed: true };
    };

    if (job.status === 'COMPLETED') return replayCompleted(job);

    const requestBinding = job.metadata_payload?.submission_request_fingerprint;
    if (requestBinding !== undefined && (typeof requestBinding !== 'string' || !/^[0-9a-f]{64}$/.test(requestBinding))) {
      throw new WorkforceError('WORKFORCE_JOB_EVIDENCE_BINDING_INVALID', 409);
    }
    const expectedFingerprint = job.metadata_payload?.evidence_fingerprint;
    if (typeof expectedFingerprint !== 'string' || !/^[0-9a-f]{64}$/.test(expectedFingerprint)) {
      throw new WorkforceError('WORKFORCE_JOB_EVIDENCE_BINDING_INVALID', 409);
    }

    if (job.status === 'PROCESSING') {
      // Another request at the same moment is no error here: the claim below decides who continues.
      await this.store.releaseAbandonedJob?.(actor.tenant_id, job.job_id).catch(error => {
        if ((error as { code?: string })?.code !== '40001') throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
      });
    }

    const readMatchingJob = async () => {
      const current = await this.store.getJob(actor.tenant_id, job.job_id).catch(() => null);
      if (current && matchesA10JobTransition(job, current)) {
        return current;
      }
      return null;
    };

    let claimId: string;
    for (let attempt = 0; ; attempt++) {
      claimId = randomUUID();
      try {
        const claimed = await this.store.updateJobStatus(actor.tenant_id, job.job_id, 'PROCESSING', { claim_id: claimId });
        if (claimed?.status !== 'PROCESSING' || !consistentA10JobState(claimed) ||
            !matchesA10JobTransition(job, claimed) || claimed.metadata_payload.processing_claim !== claimId) {
          throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
        }
        break;
      } catch (error) {
        const claimConflict = error instanceof Error && 'code' in error &&
          (error.code === '40001' || error.code === 'WORKFORCE_JOB_CLAIM_CONFLICT');
        if (error instanceof WorkforceError && !claimConflict && error.code !== 'A10_PROCESSING_UNCONFIRMED') {
          throw error;
        }
        const completed = await readMatchingJob();
        if (completed?.status === 'COMPLETED') return replayCompleted(completed);
        if (completed?.status === 'STALE') throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
        if (completed?.status === 'FAILED' || completed?.status === 'DENIED') {
          throw new WorkforceError('A10_JOB_TERMINAL', 409);
        }
        // A lost response can hide a committed claim. Never adopt a competing worker's job.
        if (!claimConflict && !(error instanceof WorkforceError) && completed?.status === 'PROCESSING' &&
            consistentA10JobState(completed) && completed.metadata_payload.processing_claim === claimId &&
            completed.metadata_payload.submission_request_fingerprint === job.metadata_payload.submission_request_fingerprint) {
          break;
        }
        if (attempt === 0 && !claimConflict && !(error instanceof WorkforceError) && completed?.status === 'QUEUED') {
          await recheckProcessorAuthority();
          continue;
        }
        if (claimConflict) throw new WorkforceError('WORKFORCE_JOB_CLAIM_CONFLICT', 409);
        throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
      }
    }

    let savingAdvisory = false;
    try {
      // A durable claim is not an authorization grant. Recheck after every owned claim
      // (including lost-response recovery) before opening tenant document metadata.
      await recheckProcessorAuthority();
      // Re-read live evidence metadata and re-verify version, status, and quarantine.
      validateEvidenceSelection(job.evidence_source_ids, 10);
      const loadedEvidence = await readA10Evidence(this.env, actor.tenant_id, scope, job.evidence_source_ids)
        .catch(error => handleA10EvidenceReadFailure(error, this.store, actor.tenant_id, job.job_id, claimId));
      const verifiedEvidence = verifyAuthorizedEvidence(job.evidence_source_ids, loadedEvidence, scope, 10);
      const { pins, fingerprint } = buildEvidencePins(verifiedEvidence);

      if (expectedFingerprint !== fingerprint) {
        await this.store.updateJobStatus(actor.tenant_id, job.job_id, 'STALE', {
          claim_id: claimId,
          error_code: 'STALE_EVIDENCE_CONFLICT',
        });
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
      }

      // Invoke canonical deterministic A10 domain handler (byte-hash duplicate check only).
      const metadataRows: EvidenceMetadata[] = verifiedEvidence.map(e => ({
        source_id: e.source_id,
        document_record_id: e.document_record_id,
        document_version: e.document_version,
        source_hash: e.source_hash,
        document_status: e.document_status as 'RELEASED' | 'VERIFIED',
        quarantine_status: 'CLEAN',
      }));
      const report = inspectSelectedDocumentDuplicates(metadataRows);

      const submissionFingerprint = job.metadata_payload.submission_request_fingerprint;
      const advisory = buildA10Output(randomUUID(), job.job_id, scope, pins, fingerprint,
        submissionFingerprint, report.duplicate_groups, A10_PERMITTED_DECISIONS, this.now(), job.requested_by);

      await recheckProcessorAuthority();

      savingAdvisory = true;
      const completedJob = await this.store.completeJobWithAdvisory(advisory, claimId);

      if (completedJob?.status !== 'COMPLETED' || !consistentA10JobState(completedJob) ||
          completedJob.advisory_id !== advisory.advisory_id ||
          !matchesA10JobTransition(job, completedJob)) {
        throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
      }
      return { job: completedJob, advisory, replayed: false };
    } catch (error) {
      // A storage exception can arrive after the advisory transaction commits.
      if (savingAdvisory && (!(error instanceof WorkforceError) || error.code === 'A10_PROCESSING_UNCONFIRMED')) {
        const completed = await readMatchingJob();
        if (completed?.status === 'COMPLETED') return replayCompleted(completed);
        throw new WorkforceError('A10_PROCESSING_UNCONFIRMED', 503);
      }
      const code = error instanceof WorkforceError ? error.code : 'WORKFORCE_PROCESSING_FAILED';
      if (code !== 'STALE_EVIDENCE_CONFLICT' && code !== 'WORKFORCE_JOB_CLAIM_CONFLICT' &&
          code !== 'A10_PROCESSING_UNCONFIRMED') {
        const failureStatus = code === 'WORKFORCE_EVIDENCE_SUPERSEDED'
          ? 'STALE'
          : error instanceof WorkforceError && error.status === 403 ? 'DENIED' : 'FAILED';
        await this.store
          .updateJobStatus(actor.tenant_id, job.job_id, failureStatus, {
            claim_id: claimId,
            error_code: code,
          })
          .catch(() => undefined);
      }
      throw error;
    }
  }

  async getCaseDuplicateAdvisories(
    token: string,
    rawScope: { tenant_id: string; client_id: string; tax_case_id: string; tax_year: number },
  ): Promise<readonly A10CaseAdvisoryInspection[]> {
    const scope = validateScope(rawScope);
    const actor = await this.env.verifyActor(token);
    assertActiveActor(actor);
    assertTenantScope(actor, scope);
    assertRoleAllowed(actor, A10_ALLOWED_ROLES);

    const caseRecord = await this.env.loadCase(actor.tenant_id, scope);
    assertCaseScopeMatch(caseRecord, scope);
    const assigned = await this.env.isStaffAssigned(actor, caseRecord);
    if (!assigned) {
      throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
    }

    const { reviewer_uid, preparer_uid, active_stage, case_record_id } = caseRecord;
    assertKillSwitchClear(await this.env.getKillSwitches(actor.tenant_id), 'A10', 3, ['document.read']);
    const advisories = await this.store.listCaseAdvisories(actor.tenant_id, scope.tax_case_id, 'A10');
    const staging = this.env.getSyntheticStagingConfig();
    const results: A10CaseAdvisoryInspection[] = [];

    for (const advisory of advisories) {
      if (
        advisory?.agent_id !== 'A10' ||
        advisory.workflow_stage !== 3 ||
        typeof advisory.advisory_id !== 'string' ||
        !WORKFORCE_UUID_PATTERN.test(advisory.advisory_id) ||
        advisory.scope?.tenant_id !== scope.tenant_id ||
        advisory.scope.client_id !== scope.client_id ||
        advisory.scope.tax_case_id !== scope.tax_case_id ||
        advisory.scope.tax_year !== scope.tax_year
      ) {
        continue;
      }
      const reviewOptionsValid = advisory.required_reviewer_role === 'PENDING_OWNER_APPROVAL' &&
        validA10ReviewOptions(advisory.permitted_decisions);
      const reviewOptions = reviewOptionsValid ? advisory.permitted_decisions : [];
      const bindingValid = hasValidA10EvidenceBinding(advisory.evidence_pins, advisory.evidence_fingerprint) &&
        matchesA10Results(advisory);
      if (!bindingValid) {
        results.push(unavailableA10Inspection(advisory.advisory_id, scope));
        continue;
      }
      const currentEvidence = await readA10Evidence(this.env, actor.tenant_id, scope, advisory.evidence_pins.map(pin => pin.source_id))
            .catch(error => {
              if (error instanceof WorkforceError) throw error;
              return null;
            });
      const staleness = currentEvidence
        ? detectStaleEvidence(advisory.evidence_pins, currentEvidence, scope)
        : { stale: true, reason: 'WORKFORCE_EVIDENCE_UNAVAILABLE' };
      if (staleness.stale) {
        // Do not return historical source IDs or reviewer rationale without current evidence.
        results.push(unavailableA10Inspection(advisory.advisory_id, scope, currentEvidence ? 'stale' : 'unavailable'));
        continue;
      }
      const storedDecisions = await this.store.listAdvisoryDecisions(actor.tenant_id, advisory.advisory_id);
      const decisions = storedDecisions.filter(decision =>
        decision?.advisory_id === advisory.advisory_id &&
        decision.agent_id === 'A10' &&
        permitsSyntheticReviewer(decision.reviewer_role, staging) &&
        !a10ReviewConflict(decision.reviewer_uid, advisory.requested_by) &&
        validA10Principal(decision.reviewer_uid) &&
        typeof decision.decision_id === 'string' && decision.decision_id.trim().length > 0 &&
        A10_PERMITTED_DECISIONS.includes(decision.decision) &&
        reviewOptions.includes(decision.decision) &&
        validA10Rationale(decision.rationale) &&
        decision.authoritative_mutation === false &&
        decision.synthetic_staging_gate_used === true &&
        validA10DecisionTime(advisory.created_at, decision.recorded_at) &&
        decision.tenant_id === scope.tenant_id &&
        decision.client_id === scope.client_id &&
        decision.tax_case_id === scope.tax_case_id &&
        decision.tax_year === scope.tax_year &&
        decision.bound_evidence_fingerprint === advisory.evidence_fingerprint &&
        hasValidA10EvidenceBinding(decision.bound_evidence_versions, advisory.evidence_fingerprint)
      );

      const historyConflict = decisions.length > 1;
      const historyMismatch = storedDecisions.length !== decisions.length;
      let decisionBlockReason: string | null = !reviewOptionsValid
        ? 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED'
        : historyConflict
        ? 'WORKFORCE_DECISION_HISTORY_CONFLICT'
        : historyMismatch
          ? 'WORKFORCE_DECISION_BINDING_MISMATCH'
          : decisions.length > 0
            ? 'CONCURRENT_DECISION_CONFLICT'
            : staging.allow_a10_synthetic_staging_decisions !== true
              ? 'A10_LIVE_DECISION_PENDING_OWNER_APPROVAL'
              : null;

      if (decisionBlockReason === null) {
        try {
          assertCaseScopeMatch(caseRecord, scope, [3]);
          assertDecisionAuthority({
            agentId: 'A10',
            actor,
            requestedBy: advisory.requested_by,
            caseRecord,
            requiredReviewerRole: advisory.required_reviewer_role,
            syntheticStaging: staging,
          });
        } catch (error) {
          if (!(error instanceof WorkforceError)) throw error;
          decisionBlockReason = error.code;
        }
      }

      results.push({
        advisory: a10ReviewOutput(advisory),
        decisions: !reviewOptionsValid || historyConflict || historyMismatch ? [] : decisions.map(a10DecisionReceipt),
        stale_evidence: staleness.stale,
        stale_reason: staleness.reason,
        live_decision_available: decisionBlockReason === null,
        live_decision_block_reason: decisionBlockReason,
      });
    }

    const freshActor = await this.env.verifyActor(token);
    assertActiveActor(freshActor);
    if (!validA10Principal(freshActor.uid) || freshActor.uid !== actor.uid || freshActor.tenant_id !== actor.tenant_id || freshActor.role !== actor.role) {
      throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    }
    const freshCase = await this.env.loadCase(freshActor.tenant_id, scope);
    assertCaseScopeMatch(freshCase, scope);
    if (freshCase.case_record_id !== caseRecord.case_record_id || !await this.env.isStaffAssigned(freshActor, freshCase)) {
      throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    }

    if (freshCase.case_record_id !== case_record_id || freshCase.reviewer_uid !== reviewer_uid ||
        freshCase.preparer_uid !== preparer_uid || freshCase.active_stage !== active_stage) {
      throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    }
    assertKillSwitchClear(await this.env.getKillSwitches(freshActor.tenant_id), 'A10', 3, ['document.read']);
    if (!uniqueA10ReviewHistory(results)) {
      throw new WorkforceError('WORKFORCE_DECISION_HISTORY_CONFLICT', 409);
    }
    return results;
  }

  async recordDuplicateDecision(
    token: string,
    rawRequest: WorkforceHumanDecisionRequest,
  ): Promise<WorkforceHumanDecisionRecord> {
    // Pin the reviewer's selection before asynchronous authorization and evidence reads.
    const scope = { ...validateScope(rawRequest?.scope) };
    const request = { ...rawRequest, scope };
    if (
      !validRetryIdentifier(request.request_id) ||
      typeof request.advisory_id !== 'string' ||
      !WORKFORCE_UUID_PATTERN.test(request.advisory_id) ||
      typeof request.expected_evidence_fingerprint !== 'string' ||
      !/^[0-9a-f]{64}$/.test(request.expected_evidence_fingerprint) ||
      !validA10Rationale(request.rationale)
    ) {
      throw new WorkforceError('WORKFORCE_INVALID_DECISION_REQUEST', 400);
    }
    // Same refusal as the dispatcher gives for every other agent.
    if (!A10_PERMITTED_DECISIONS.includes(request.decision)) {
      throw new WorkforceError('WORKFORCE_DECISION_NOT_PERMITTED', 400);
    }

    const actor = await this.env.verifyActor(token);
    assertActiveActor(actor);
    assertTenantScope(actor, scope);

    const killSwitches = await this.env.getKillSwitches(actor.tenant_id);
    assertKillSwitchClear(killSwitches, 'A10', 3, ['document.read']);

    const caseRecord = await this.env.loadCase(actor.tenant_id, scope);
    assertCaseScopeMatch(caseRecord, scope, [3]);

    const assigned = await this.env.isStaffAssigned(actor, caseRecord);
    if (!assigned) {
      throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
    }

    const advisory = await this.store.getAdvisory(actor.tenant_id, request.advisory_id);
    if (!advisory || advisory.agent_id !== 'A10' || advisory.advisory_id !== request.advisory_id) {
      throw new WorkforceError('WORKFORCE_ADVISORY_NOT_FOUND', 404);
    }
    if (
      advisory.scope?.tenant_id !== scope.tenant_id ||
      advisory.scope.client_id !== scope.client_id ||
      advisory.scope.tax_case_id !== scope.tax_case_id ||
      advisory.scope.tax_year !== scope.tax_year
    ) {
      throw new WorkforceError('WORKFORCE_ADVISORY_SCOPE_MISMATCH', 403);
    }

    if (advisory.workflow_stage !== 3 || !matchesDuplicateReport(advisory)) {
      throw new WorkforceError('WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH', 409);
    }

    if (
      advisory.required_reviewer_role !== 'PENDING_OWNER_APPROVAL' ||
      !validA10ReviewOptions(advisory.permitted_decisions) ||
      !advisory.permitted_decisions.includes(request.decision)
    ) {
      throw new WorkforceError('WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', 409);
    }

    if (!matchesA10Results(advisory)) throw new WorkforceError('WORKFORCE_PROCESSING_FAILED', 503);

    if (advisory.evidence_fingerprint !== request.expected_evidence_fingerprint) {
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
    }

    // Re-check live evidence version, status, and quarantine before recording decision.
    const verifyEvidence = () => verifyA10DecisionEvidence(this.env, scope, advisory.evidence_pins);
    await verifyEvidence();

    // Refresh the reviewer and case authority after reading the evidence.
    const verifyReviewer = async () => {
      const freshActor = await this.env.verifyActor(token);
      assertActiveActor(freshActor);
      if (!validA10Principal(freshActor.uid) || freshActor.uid !== actor.uid || freshActor.tenant_id !== actor.tenant_id || freshActor.role !== actor.role) {
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      }
      const freshCase = await this.env.loadCase(freshActor.tenant_id, scope);
      assertCaseScopeMatch(freshCase, scope, [3]);
      if (freshCase.case_record_id !== caseRecord.case_record_id || !await this.env.isStaffAssigned(freshActor, freshCase)) {
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      }
      assertKillSwitchClear(await this.env.getKillSwitches(freshActor.tenant_id), 'A10', 3, ['document.read']);
      const { syntheticUsed } = assertDecisionAuthority({
        agentId: 'A10',
        actor: freshActor,
        requestedBy: advisory.requested_by,
        caseRecord: freshCase,
        requiredReviewerRole: advisory.required_reviewer_role,
        syntheticStaging: this.env.getSyntheticStagingConfig(),
      });
      return { freshActor, syntheticUsed };
    };
    const { freshActor, syntheticUsed } = await verifyReviewer();

    const record: WorkforceHumanDecisionRecord = {
      decision_id: a10DecisionId(scope.tenant_id, advisory.advisory_id, freshActor.uid, request.request_id),
      advisory_id: advisory.advisory_id,
      tenant_id: scope.tenant_id,
      client_id: scope.client_id,
      tax_case_id: scope.tax_case_id,
      tax_year: scope.tax_year,
      agent_id: 'A10',
      bound_evidence_fingerprint: advisory.evidence_fingerprint,
      bound_evidence_versions: advisory.evidence_pins,
      reviewer_uid: freshActor.uid,
      reviewer_role: freshActor.role,
      decision: request.decision,
      rationale: request.rationale.trim(),
      synthetic_staging_gate_used: syntheticUsed,
      authoritative_mutation: false,
      recorded_at: this.now(),
    };

    const submittedAt = a10Instant(record.recorded_at);
    if (!validA10DecisionTime(advisory.created_at, record.recorded_at)) throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
    const { recorded, replay } = await persistA10Decision(this.store, a10DecisionReceipt(record), async () => {
      await verifyEvidence();
      const current = await verifyReviewer();
      if (current.syntheticUsed !== syntheticUsed) throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    });
    if (recorded?.decision_id !== record.decision_id || recorded.advisory_id !== record.advisory_id ||
        recorded.tenant_id !== scope.tenant_id || recorded.client_id !== scope.client_id ||
        recorded.tax_case_id !== scope.tax_case_id || recorded.tax_year !== scope.tax_year ||
        recorded.agent_id !== 'A10' || recorded.reviewer_uid !== record.reviewer_uid ||
        recorded.reviewer_role !== record.reviewer_role || recorded.decision !== record.decision ||
        recorded.rationale !== record.rationale || recorded.authoritative_mutation !== false ||
        recorded.synthetic_staging_gate_used !== syntheticUsed ||
        recorded.bound_evidence_fingerprint !== record.bound_evidence_fingerprint ||
        !validA10DecisionTime(advisory.created_at, recorded.recorded_at) ||
        (!replay && !isDeepStrictEqual(a10Instant(recorded.recorded_at), submittedAt)) ||
        !hasValidA10EvidenceBinding(recorded.bound_evidence_versions, record.bound_evidence_fingerprint)) {
      throw new WorkforceError('WORKFORCE_DECISION_UNCONFIRMED', 503);
    }
    return a10DecisionReceipt(recorded);
  }
}
