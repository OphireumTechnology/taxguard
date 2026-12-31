import { workforceStaffRoles } from '../../../shared/workforceStaffRoles';
import { workforceReviewerRoles as sharedReviewerRoles, a10ComparisonKey, validA10Principal } from '../../../shared/a10ReviewHistory';
import { createHash } from 'node:crypto';
import type { AgentId, AICaseScope, Json } from '../../../ai/types';
import {
  WorkforceError,
  type AuthorizedDocumentEvidence,
  type EvidenceVersionPin,
  type KillSwitchState,
  type SyntheticStagingPermissionConfig,
  type WorkforceActor,
  type WorkforceCaseRecord,
  type WorkforceStaffRole,
} from './contracts';

const ID_PATTERN = /^[A-Za-z0-9_-]{1,128}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const SHA256_PATTERN = /^[a-f0-9]{64}$/;

/** Patterns that must never appear in workforce job payloads, logs, or unredacted metadata. */
const FORBIDDEN_SECRET_PATTERNS: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/i,
  /\bsk-[A-Za-z0-9]{20,}\b/,
  /\bAIza[0-9A-Za-z_-]{35}\b/,
  /\bghp_[A-Za-z0-9]{30,}\b/,
  /\b\d{3}-\d{2}-\d{4}\b/, // raw SSN pattern
];

const FORBIDDEN_PAYLOAD_KEYS = new Set([
  'raw_document',
  'raw_bytes',
  'file_bytes',
  'file_content',
  'document_body',
  'base64_content',
  'api_key',
  'secret',
  'password',
  'access_token',
  'refresh_token',
  'ssn',
  'tin',
]);

export function sha256Json(value: unknown): string {
  return createHash('sha256').update(canonicalJson(value)).digest('hex');
}

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => a.localeCompare(b));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonicalJson(v)}`).join(',')}}`;
}

export function validateScope(scope: unknown): AICaseScope {
  if (!scope || typeof scope !== 'object' || Array.isArray(scope)) {
    throw new WorkforceError('WORKFORCE_INVALID_SCOPE', 400);
  }
  const s = scope as Record<string, unknown>;
  if (
    typeof s.tenant_id !== 'string' ||
    !ID_PATTERN.test(s.tenant_id) ||
    typeof s.client_id !== 'string' ||
    !ID_PATTERN.test(s.client_id) ||
    typeof s.tax_case_id !== 'string' ||
    !ID_PATTERN.test(s.tax_case_id) ||
    !Number.isInteger(s.tax_year) ||
    (s.tax_year as number) < 2000 ||
    (s.tax_year as number) > 2200
  ) {
    throw new WorkforceError('WORKFORCE_INVALID_SCOPE', 400);
  }
  return {
    tenant_id: s.tenant_id,
    client_id: s.client_id,
    tax_case_id: s.tax_case_id,
    tax_year: s.tax_year as number,
  };
}

/**
 * Rejects raw taxpayer documents, secrets, credentials, or oversized payloads before any job
 * is queued or persisted.
 */
export function assertSafeMetadataPayload(
  payload: unknown,
  maxBytes = 16_384,
): Readonly<Record<string, Json>> {
  if (payload === undefined || payload === null) return Object.freeze({});
  if (typeof payload !== 'object' || Array.isArray(payload)) {
    throw new WorkforceError('WORKFORCE_INVALID_PAYLOAD', 400);
  }
  // Validate the same snapshot that feeds idempotency, execution and audit.
  let snapshot: Record<string, Json>;
  let serialized: string;
  try {
    snapshot = structuredClone(payload) as Record<string, Json>;
    serialized = JSON.stringify(snapshot);
  } catch {
    throw new WorkforceError('WORKFORCE_INVALID_PAYLOAD', 400);
  }
  if (Buffer.byteLength(serialized, 'utf8') > maxBytes) {
    throw new WorkforceError('WORKFORCE_PAYLOAD_TOO_LARGE', 400);
  }

  const walk = (node: unknown, depth: number): void => {
    if (depth > 8) throw new WorkforceError('WORKFORCE_PAYLOAD_TOO_DEEP', 400);
    if (typeof node === 'string') {
      for (const pattern of FORBIDDEN_SECRET_PATTERNS) {
        if (pattern.test(node)) {
          throw new WorkforceError('WORKFORCE_SENSITIVE_CONTENT_BLOCKED', 400);
        }
      }
      return;
    }
    if (node === null || typeof node === 'boolean' || Number.isFinite(node)) return;
    if (typeof node !== 'object') throw new WorkforceError('WORKFORCE_INVALID_PAYLOAD', 400);
    if (Array.isArray(node)) {
      if (Object.keys(node).length !== node.length) throw new WorkforceError('WORKFORCE_INVALID_PAYLOAD', 400);
      if (node.length > 250) throw new WorkforceError('WORKFORCE_PAYLOAD_ARRAY_TOO_LARGE', 400);
      for (const item of node) walk(item, depth + 1);
      Object.freeze(node);
      return;
    }
    if (node && typeof node === 'object') {
      if (Object.getPrototypeOf(node) !== Object.prototype) throw new WorkforceError('WORKFORCE_INVALID_PAYLOAD', 400);
      Object.freeze(node);
      for (const [k, v] of Object.entries(node as Record<string, unknown>)) {
        if (FORBIDDEN_PAYLOAD_KEYS.has(k.toLowerCase())) {
          throw new WorkforceError('WORKFORCE_RAW_CONTENT_OR_SECRET_FORBIDDEN', 400);
        }
        walk(v, depth + 1);
      }
    }
  };

  walk(snapshot, 0);
  return snapshot;
}

export function assertActiveActor(actor: WorkforceActor | null): asserts actor is WorkforceActor {
  if (!actor) throw new WorkforceError('WORKFORCE_AUTH_REQUIRED', 401);
  if (actor.session_revoked) throw new WorkforceError('WORKFORCE_SESSION_REVOKED', 401);
  if (actor.status !== 'active') throw new WorkforceError('WORKFORCE_ACTOR_INACTIVE', 403);
}

export function assertTenantScope(actor: WorkforceActor, scope: AICaseScope): void {
  if (actor.tenant_id !== scope.tenant_id) {
    throw new WorkforceError('WORKFORCE_CROSS_TENANT_DENIED', 403);
  }
}

export function assertRoleAllowed(
  actor: WorkforceActor,
  allowedRoles: readonly WorkforceStaffRole[],
): void {
  if (!allowedRoles.includes(actor.role)) {
    throw new WorkforceError('WORKFORCE_ROLE_DENIED', 403);
  }
}

export function assertKillSwitchClear(
  killSwitches: KillSwitchState,
  agentId: AgentId,
  workflowStage: number,
  tools: readonly string[],
): void {
  if (killSwitches.global_stop) {
    throw new WorkforceError('WORKFORCE_KILL_SWITCH_ACTIVE', 403);
  }
  if (killSwitches.stopped_agents.includes(agentId)) {
    throw new WorkforceError('WORKFORCE_KILL_SWITCH_ACTIVE', 403);
  }
  if (killSwitches.stopped_stages.includes(workflowStage)) {
    throw new WorkforceError('WORKFORCE_KILL_SWITCH_ACTIVE', 403);
  }
  if (tools.some(t => killSwitches.stopped_tools.includes(t))) {
    throw new WorkforceError('WORKFORCE_KILL_SWITCH_ACTIVE', 403);
  }
}

export function assertCaseScopeMatch(
  caseRecord: WorkforceCaseRecord | null,
  scope: AICaseScope,
  allowedStages?: readonly number[],
): asserts caseRecord is WorkforceCaseRecord {
  if (!caseRecord) throw new WorkforceError('WORKFORCE_CASE_NOT_FOUND', 403);
  if (
    caseRecord.tenant_id !== scope.tenant_id ||
    caseRecord.client_id !== scope.client_id ||
    caseRecord.tax_case_id !== scope.tax_case_id ||
    caseRecord.tax_year !== scope.tax_year
  ) {
    throw new WorkforceError('WORKFORCE_CASE_SCOPE_MISMATCH', 403);
  }
  if (sameWorkforcePrincipal(caseRecord.preparer_uid, caseRecord.reviewer_uid)) {
    throw new WorkforceError('WORKFORCE_MAKER_CHECKER_VIOLATION', 403);
  }
  assertOpenWorkforceCase(caseRecord);
  if (allowedStages && allowedStages.length > 0 && !allowedStages.includes(caseRecord.active_stage)) {
    throw new WorkforceError('WORKFORCE_STAGE_MISMATCH', 403);
  }
}

export function validateEvidenceSelection(requestedSourceIds: unknown, maxItems = 50): asserts requestedSourceIds is readonly string[] {
  if (!Number.isSafeInteger(maxItems) || maxItems < 1 || !Array.isArray(requestedSourceIds) ||
      Object.getPrototypeOf(requestedSourceIds) !== Array.prototype || requestedSourceIds.length === 0 || requestedSourceIds.length > maxItems ||
      Reflect.ownKeys(requestedSourceIds).length !== requestedSourceIds.length + 1) {
    throw new WorkforceError('WORKFORCE_INVALID_EVIDENCE_SELECTION', 400);
  }
  const seen = new Set<string>();
  // Validate the indexed UUIDs the adapter will receive without running caller code.
  for (let index = 0; index < requestedSourceIds.length; index++) {
    const slot = Object.getOwnPropertyDescriptor(requestedSourceIds, index);
    if (!slot?.enumerable || !('value' in slot)) {
      throw new WorkforceError('WORKFORCE_INVALID_EVIDENCE_SELECTION', 400);
    }
    const id: unknown = slot.value;
    if (typeof id !== 'string' || !UUID_PATTERN.test(id)) {
      throw new WorkforceError('WORKFORCE_INVALID_EVIDENCE_ID', 400);
    }
    const key = id.toLowerCase();
    if (seen.has(key)) throw new WorkforceError('WORKFORCE_DUPLICATE_EVIDENCE_IDS', 400);
    seen.add(key);
  }
}

/**
 * Validates that every requested evidence source belongs to the exact tenant, client, case,
 * and tax year, is CLEAN of quarantine, has status RELEASED or VERIFIED, has valid SHA-256
 * hash, and has a valid integer document_version >= 1.
 */
// The evidence compared during review must be the indexed records returned by storage.
function indexedEvidence(rows: unknown): boolean {
  if (!Array.isArray(rows) || Object.getPrototypeOf(rows) !== Array.prototype ||
      Reflect.ownKeys(rows).length !== rows.length + 1) return false;
  for (let index = 0; index < rows.length; index++) {
    const slot = Object.getOwnPropertyDescriptor(rows, index);
    if (!slot?.enumerable || !('value' in slot)) return false;
    // A source must not change between lookup, authorization and pin creation.
    const row = slot.value;
    if (!row || typeof row !== 'object') return false;
    const prototype = Object.getPrototypeOf(row);
    if (prototype !== null && prototype !== Object.prototype) return false;
    for (const key of Object.getOwnPropertyNames(row)) {
      const field = Object.getOwnPropertyDescriptor(row, key);
      if (!field || !('value' in field)) return false;
    }
  }
  return true;
}

export function verifyAuthorizedEvidence(
  requestedSourceIds: readonly string[],
  loadedEvidence: readonly AuthorizedDocumentEvidence[],
  scope: AICaseScope,
  maxItems = 50,
): readonly AuthorizedDocumentEvidence[] {
  validateEvidenceSelection(requestedSourceIds, maxItems);
  scope = validateScope(scope);
  const byId = new Map<string, AuthorizedDocumentEvidence>();
  if (!indexedEvidence(loadedEvidence)) throw new WorkforceError('WORKFORCE_EVIDENCE_METADATA_INVALID', 400);
  for (const row of loadedEvidence) {
    if (typeof row?.source_id !== 'string' || !UUID_PATTERN.test(row.source_id)) {
      throw new WorkforceError('WORKFORCE_EVIDENCE_METADATA_INVALID', 400);
    }
    byId.set(row.source_id.toLowerCase(), Object.freeze({ ...row }));
  }
  if (byId.size !== loadedEvidence.length) {
    throw new WorkforceError('WORKFORCE_EVIDENCE_METADATA_INVALID', 400);
  }
  const documents = new Map<string, EvidenceVersionPin>();
  const verified: AuthorizedDocumentEvidence[] = [];

  for (const sourceId of requestedSourceIds) {
    const item = byId.get(sourceId.toLowerCase());
    if (!item) {
      throw new WorkforceError('WORKFORCE_EVIDENCE_NOT_AUTHORIZED', 403);
    }
    if (
      item.tenant_id !== scope.tenant_id ||
      item.client_id !== scope.client_id ||
      item.tax_case_id !== scope.tax_case_id ||
      item.tax_year !== scope.tax_year
    ) {
      throw new WorkforceError('WORKFORCE_EVIDENCE_SCOPE_MISMATCH', 403);
    }
    if (item.quarantine_status !== 'CLEAN') {
      throw new WorkforceError('WORKFORCE_EVIDENCE_QUARANTINED', 403);
    }
    if (item.document_status === 'SUPERSEDED') {
      throw new WorkforceError('WORKFORCE_EVIDENCE_SUPERSEDED', 409);
    }
    if (!['RELEASED', 'VERIFIED'].includes(item.document_status)) {
      throw new WorkforceError('WORKFORCE_EVIDENCE_NOT_RELEASED', 403);
    }
    if (!validEvidenceMetadata(item) || !consistentDocumentVersion(documents, item)) {
      throw new WorkforceError('WORKFORCE_EVIDENCE_METADATA_INVALID', 400);
    }
    verified.push(item);
  }

  if (byId.size !== verified.length) {
    throw new WorkforceError('WORKFORCE_EVIDENCE_NOT_AUTHORIZED', 403);
  }
  return Object.freeze(verified);
}

export function buildEvidencePins(evidence: readonly AuthorizedDocumentEvidence[]): {
  pins: readonly EvidenceVersionPin[];
  fingerprint: string;
} {
  if (!indexedEvidence(evidence)) throw new WorkforceError('WORKFORCE_EVIDENCE_METADATA_INVALID', 400);
  const pins: EvidenceVersionPin[] = [...evidence]
    .sort((a, b) => a.source_id.localeCompare(b.source_id))
    .map(item => Object.freeze({
      source_id: item.source_id,
      document_record_id: item.document_record_id,
      document_version: item.document_version,
      source_hash: item.source_hash,
    }));
  return Object.freeze({
    pins: Object.freeze(pins),
    fingerprint: sha256Json(pins),
  });
}

/**
 * Checks whether any underlying document version, status, quarantine status, or hash changed
 * since the advisory was produced.
 */
export function detectStaleEvidence(
  pinned: readonly EvidenceVersionPin[],
  liveEvidence: readonly AuthorizedDocumentEvidence[],
  scope: AICaseScope,
): { stale: boolean; reason: string | null } {
  try {
    scope = validateScope(scope);
  } catch (error) {
    if (!(error instanceof WorkforceError)) throw error;
    return { stale: true, reason: 'EVIDENCE_SCOPE_INVALID' };
  }
  if (!indexedEvidence(pinned) || !indexedEvidence(liveEvidence)) {
    return { stale: true, reason: 'EVIDENCE_SOURCE_INVALID' };
  }
  // Array.some skips holes. Inspect every slot before constructing the lookup.
  for (const rows of [pinned, liveEvidence]) {
    for (const row of rows) {
      if (typeof row?.source_id !== 'string' || !row.source_id.trim()) {
        return { stale: true, reason: 'EVIDENCE_SOURCE_INVALID' };
      }
    }
  }
  const byId = new Map(liveEvidence.map(e => [evidenceIdentifierKey(e.source_id), e]));
  if (byId.size !== liveEvidence.length) {
    return { stale: true, reason: 'EVIDENCE_SOURCE_AMBIGUOUS' };
  }
  const documents = new Map<string, EvidenceVersionPin>();
  for (const pin of pinned) {
    const sourceKey = evidenceIdentifierKey(pin.source_id);
    const live = byId.get(sourceKey);
    if (!live) return { stale: true, reason: `EVIDENCE_MISSING:${pin.source_id}` };
    // Consume each selected source exactly once, regardless of database order.
    byId.delete(sourceKey);
    if (
      live.tenant_id !== scope.tenant_id ||
      live.client_id !== scope.client_id ||
      live.tax_case_id !== scope.tax_case_id ||
      live.tax_year !== scope.tax_year
    ) {
      return { stale: true, reason: `EVIDENCE_SCOPE_CHANGED:${pin.source_id}` };
    }
    if (live.quarantine_status !== 'CLEAN') {
      return { stale: true, reason: `EVIDENCE_QUARANTINED:${pin.source_id}` };
    }
    if (!['RELEASED', 'VERIFIED'].includes(live.document_status)) {
      return { stale: true, reason: `EVIDENCE_STATUS_CHANGED:${pin.source_id}:${live.document_status}` };
    }
    if (typeof live.document_record_id !== 'string' || typeof pin.document_record_id !== 'string') {
      return { stale: true, reason: 'EVIDENCE_METADATA_INVALID' };
    }
    if (evidenceIdentifierKey(live.document_record_id) !== evidenceIdentifierKey(pin.document_record_id)) {
      return { stale: true, reason: `EVIDENCE_DOCUMENT_CHANGED:${pin.source_id}` };
    }
    if (live.document_version !== pin.document_version || live.source_hash !== pin.source_hash) {
      return { stale: true, reason: `EVIDENCE_VERSION_CHANGED:${pin.source_id}` };
    }
    if (!validEvidenceMetadata(pin) || !consistentDocumentVersion(documents, pin)) {
      return { stale: true, reason: 'EVIDENCE_METADATA_INVALID' };
    }
  }
  if (byId.size > 0) {
    return { stale: true, reason: 'EVIDENCE_UNEXPECTED_SOURCE' };
  }
  return { stale: false, reason: null };
}

/**
 * Enforces owner-approved reviewer authority for human decision recording.
 * For A10 specifically, live decision recording stays UNAVAILABLE until the owner approves
 * A10's pending reviewer role — unless an explicit synthetic staging permission override is
 * enabled for staging/test verification.
 */
// UUID aliases cannot establish independence. Opaque account IDs remain case sensitive.
export function sameWorkforcePrincipal(a: unknown, b: unknown): boolean {
  return a === b || (typeof a === 'string' && typeof b === 'string' &&
    WORKFORCE_UUID_PATTERN.test(a) && a.toLowerCase() === b.toLowerCase());
}

// A10 rejects ambiguous identities for separation of duties only.
// This comparison must never grant an assignment or tenant access.
export function a10ReviewConflict(a: unknown, b: unknown): boolean {
  return validA10Principal(a) && validA10Principal(b) && a10ComparisonKey(a) === a10ComparisonKey(b);
}

export const workforceReviewerRoles: readonly WorkforceStaffRole[] = sharedReviewerRoles;

const staffRoles: readonly WorkforceStaffRole[] = workforceStaffRoles;

export function isWorkforceStaffRole(role: unknown): role is WorkforceStaffRole {
  return staffRoles.some(value => value === role);
}

// Historical receipts can be inspected while new decisions are disabled.
export function permitsSyntheticReviewer(
  role: WorkforceStaffRole,
  policy: SyntheticStagingPermissionConfig,
): boolean {
  const roles = policy.synthetic_reviewer_roles === undefined
    ? ['reviewer', 'senior_reviewer', 'cpa', 'ea']
    : policy.synthetic_reviewer_roles;
  if (!Array.isArray(roles) || !isWorkforceStaffRole(role)) return false;
  // Validate every configured slot, including holes skipped by Array.every.
  let assigned = false;
  for (let index = 0; index < roles.length; index++) {
    if (!Object.prototype.hasOwnProperty.call(roles, index)) return false;
    const candidate = roles[index];
    if (!isWorkforceStaffRole(candidate)) return false;
    if (candidate === role) assigned = true;
  }
  return assigned;
}

function assertOpenWorkforceCase(caseRecord: WorkforceCaseRecord): void {
  if (!['ACTIVE', 'IN_REVIEW', 'READY'].includes(caseRecord.status)) {
    throw new WorkforceError('WORKFORCE_CASE_NOT_OPEN', 403);
  }
}

function assertDecisionContext(actor: WorkforceActor, caseRecord: WorkforceCaseRecord | null): void {
  assertActiveActor(actor);
  if (typeof actor.tenant_id !== 'string' || !ID_PATTERN.test(actor.tenant_id)) {
    throw new WorkforceError('WORKFORCE_CROSS_TENANT_DENIED', 403);
  }
  if (caseRecord) {
    assertTenantScope(actor, caseRecord);
    validateScope(caseRecord);
    assertOpenWorkforceCase(caseRecord);
  }
}

export function assertDecisionAuthority(params: {
  agentId: AgentId;
  actor: WorkforceActor;
  requestedBy: string;
  caseRecord: WorkforceCaseRecord | null;
  requiredReviewerRole: 'PREPARER' | 'REVIEWER' | 'CPA_EA' | 'PENDING_OWNER_APPROVAL' | 'UNASSIGNED';
  syntheticStaging: SyntheticStagingPermissionConfig;
}): { syntheticUsed: boolean } {
  const { agentId, actor, requestedBy, caseRecord, requiredReviewerRole, syntheticStaging } = params;

  if (sameWorkforcePrincipal(actor.uid, requestedBy) || (agentId === 'A10' && a10ReviewConflict(actor.uid, requestedBy))) {
    throw new WorkforceError('WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED', 403);
  }
  if (caseRecord && (sameWorkforcePrincipal(actor.uid, caseRecord.preparer_uid) ||
      (agentId === 'A10' && a10ReviewConflict(actor.uid, caseRecord.preparer_uid))) &&
      (agentId === 'A10' || requiredReviewerRole !== 'PREPARER')) {
    throw new WorkforceError('WORKFORCE_MAKER_CHECKER_PREPARER_REVIEW_DENIED', 403);
  }

  if (agentId === 'A39' || requiredReviewerRole === 'UNASSIGNED') {
    throw new WorkforceError('AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION', 503);
  }

  if (agentId === 'A10') {
    if (!syntheticStaging || typeof syntheticStaging !== 'object' || Array.isArray(syntheticStaging) ||
        !Object.prototype.hasOwnProperty.call(syntheticStaging, 'allow_a10_synthetic_staging_decisions') ||
        syntheticStaging.allow_a10_synthetic_staging_decisions !== true) {
      throw new WorkforceError('A10_LIVE_DECISION_PENDING_OWNER_APPROVAL', 503);
    }
    assertDecisionContext(actor, caseRecord);
    if (!caseRecord || caseRecord.active_stage !== 3 ||
        requiredReviewerRole !== 'PENDING_OWNER_APPROVAL' || !validA10Principal(actor.uid) ||
        !validA10Principal(requestedBy) ||
        !validA10Principal(caseRecord.client_uid) ||
        a10ReviewConflict(actor.uid, caseRecord.client_uid) ||
        !validA10Principal(caseRecord.preparer_uid) ||
        actor.uid !== caseRecord.reviewer_uid) {
      throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
    }
    if (!permitsSyntheticReviewer(actor.role, syntheticStaging)) {
      throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
    }
    return { syntheticUsed: true };
  }

  // A10 staging permission cannot resolve another agent's pending reviewer policy.
  if (requiredReviewerRole === 'PENDING_OWNER_APPROVAL') {
    throw new WorkforceError('AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION', 503);
  }

  assertDecisionContext(actor, caseRecord);
  if (agentId === 'A11' && (!caseRecord || requiredReviewerRole !== 'PREPARER' ||
      !validA10Principal(actor.uid) || !validA10Principal(requestedBy) ||
      !sameWorkforcePrincipal(actor.uid, caseRecord.preparer_uid) ||
      sameWorkforcePrincipal(actor.uid, caseRecord.client_uid) ||
      sameWorkforcePrincipal(actor.uid, caseRecord.reviewer_uid))) {
    throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
  }

  const roleMap: Record<'PREPARER' | 'REVIEWER' | 'CPA_EA', readonly WorkforceStaffRole[]> = {
    PREPARER: ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea'],
    REVIEWER: workforceReviewerRoles,
    CPA_EA: ['cpa', 'ea', 'senior_reviewer'],
  };

  if (!roleMap[requiredReviewerRole].includes(actor.role)) {
    throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
  }
  return { syntheticUsed: false };
}

export const WORKFORCE_UUID_PATTERN = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export function hasValidA10Pins(pins: unknown): boolean {
  return Array.isArray(pins) && pins.length >= 1 && pins.length <= 10 && validStoredPins(pins, WORKFORCE_UUID_PATTERN);
}

export function hasValidA09Pins(pins: unknown): boolean {
  // A manifest-only review has no selected documents.
  return Array.isArray(pins) && pins.length <= 50 && validStoredPins(pins, UUID_PATTERN);
}

function validStoredPins(pins: readonly EvidenceVersionPin[], sourcePattern: RegExp): boolean {
  const sources = new Set<string>();
  const documents = new Map<string, EvidenceVersionPin>();
  for (const pin of pins) {
    // Validate the stored JSON shape independently of the digest. JSONB can reorder keys.
    if (!pin || typeof pin !== 'object' || Array.isArray(pin) ||
        Object.keys(pin).sort().join(',') !== 'document_record_id,document_version,source_hash,source_id' ||
        typeof pin.source_id !== 'string' || !sourcePattern.test(pin.source_id) ||
        typeof pin.document_record_id !== 'string' || !UUID_PATTERN.test(pin.document_record_id) ||
        !Number.isSafeInteger(pin.document_version) || pin.document_version < 1 ||
        typeof pin.source_hash !== 'string' || !/^[0-9a-f]{64}$/.test(pin.source_hash)) return false;

    const source = pin.source_id.toLowerCase();
    if (sources.has(source)) return false;
    sources.add(source);
    if (!consistentDocumentVersion(documents, pin)) return false;
  }
  return true;
}

export function hasValidA10EvidenceBinding(pins: unknown, fingerprint: string): boolean {
  if (!hasValidA10Pins(pins)) return false;
  // Keep the exact stored representation for fingerprint verification.
  return sha256Json(pins) === fingerprint;
}

function validEvidenceMetadata(item: Pick<EvidenceVersionPin, 'document_record_id' | 'document_version' | 'source_hash'>): boolean {
  return typeof item.document_record_id === 'string' && item.document_record_id.length > 0 &&
    item.document_record_id === item.document_record_id.trim() &&
    Number.isSafeInteger(item.document_version) && item.document_version >= 1 &&
    typeof item.source_hash === 'string' && SHA256_PATTERN.test(item.source_hash);
}

function consistentDocumentVersion(documents: Map<string, EvidenceVersionPin>, pin: EvidenceVersionPin): boolean {
  const id = pin.document_record_id;
  const key = evidenceIdentifierKey(id);
  const prior = documents.get(key);
  if (prior) return prior.document_version === pin.document_version && prior.source_hash === pin.source_hash;
  documents.set(key, pin);
  return true;
}

// Compare UUIDs by value without rewriting stored pins or opaque source IDs.
function evidenceIdentifierKey(id: string): string {
  return WORKFORCE_UUID_PATTERN.test(id) ? id.toLowerCase() : id;
}
