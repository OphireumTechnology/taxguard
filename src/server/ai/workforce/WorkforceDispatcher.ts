import { a10ReviewConflict } from './authority';
import { prepareWorkforceRationale, validA10Principal } from '../../../shared/a10ReviewHistory';
import { snapshotA10Selection } from '../../../shared/a10Selection';
import { recheckCollectionAssignment } from './collectionAssignment';
import { assertCollectionReview, collectionSnapshot } from './collectionSnapshot';
import { A10DuplicateWorkflowService } from './a10DuplicateWorkflow';
import { randomUUID } from 'node:crypto';
import { findCanonicalAgent } from '../../../ai/registry';
import type { AgentId } from '../../../ai/types';
import {
  assertActiveActor,
  assertCaseScopeMatch,
  assertDecisionAuthority,
  assertKillSwitchClear,
  assertRoleAllowed,
  assertSafeMetadataPayload,
  assertTenantScope,
  buildEvidencePins,
  detectStaleEvidence,
  sha256Json,
  validateScope,
  verifyAuthorizedEvidence,
  validateEvidenceSelection,
} from './authority';
import {
  WorkforceError,
  type WorkforceAdvisoryOutput,
  type WorkforceAgentSpec,
  type WorkforceEnvironment,
  type WorkforceExecutionInput,
  type WorkforceHumanDecisionRecord,
  type WorkforceHumanDecisionRequest,
  type WorkforceStore,
} from './contracts';
import { BATCH_1_AGENT_SPECS } from './batches/batch1FoundationCollection';
import { BATCH_2_AGENT_SPECS, a14JournalApprovalBlockers, a16BridgeApprovalBlockers } from './batches/batch2Accounting';
import { BATCH_3_AGENT_SPECS } from './batches/batch3TaxPreparation';
import { BATCH_4_AGENT_SPECS } from './batches/batch4ReviewRelease';
import { BATCH_5_AGENT_SPECS } from './batches/batch5PracticeOperations';
import { BATCH_6_AGENT_SPECS } from './batches/batch6AdminGovernance';

/**
 * Complete static server-owned catalog of all 61 TaxGuard application agents (A00–A60).
 * No caller or model can ever select arbitrary handlers outside this frozen map.
 */
export const ALL_WORKFORCE_AGENT_SPECS: readonly WorkforceAgentSpec[] = Object.freeze([
  ...BATCH_1_AGENT_SPECS,
  ...BATCH_2_AGENT_SPECS,
  ...BATCH_3_AGENT_SPECS,
  ...BATCH_4_AGENT_SPECS,
  ...BATCH_5_AGENT_SPECS,
  ...BATCH_6_AGENT_SPECS,
]);

const SPEC_BY_ID: ReadonlyMap<AgentId, WorkforceAgentSpec> = new Map(
  ALL_WORKFORCE_AGENT_SPECS.map(spec => [spec.agent_id, spec]),
);

export function getWorkforceAgentSpec(agentId: string): WorkforceAgentSpec {
  const canonical = findCanonicalAgent(agentId);
  const spec = SPEC_BY_ID.get(canonical.agent_id);
  if (!spec) throw new WorkforceError('WORKFORCE_AGENT_SPEC_MISSING', 503);
  return spec;
}

/**
 * Unified server-side dispatcher for all 61 TaxGuard application agents (A00–A60).
 *
 * Enforces on every invocation:
 * 1. Verified active actor & tenant scope.
 * 2. Reserved agent fail-closed guard (A39).
 * 3. Staff role check + live kill-switch check.
 * 4. Case scope, workflow stage, maker-checker, and staff assignment checks (for case-scoped agents).
 * 5. Metadata-only payload sanitization (blocks raw document bytes, secrets, SSNs).
 * 6. Authorized clean/released/verified evidence pin validation (when evidence supplied or required).
 * 7. Bounded deterministic domain execution + immutable advisory persistence.
 * 8. Human decision recording bound to advisory ID + evidence version fingerprint with live authority recheck.
 */
export class WorkforceDispatcher {
  constructor(
    private readonly env: WorkforceEnvironment,
    private readonly store: WorkforceStore,
    private readonly now: () => string = () => new Date().toISOString(),
  ) {}

  async executeAgent(
    token: string,
    rawInput: WorkforceExecutionInput,
  ): Promise<WorkforceAdvisoryOutput> {
    if (!rawInput || typeof rawInput !== 'object') {
      throw new WorkforceError('WORKFORCE_INVALID_REQUEST', 400);
    }
    // Keep the validated stage and audit identity stable across authorization and retries.
    const { request_id, workflow_stage, idempotency_key } = rawInput;
    const intent = { request_id, workflow_stage, idempotency_key };
    if (typeof intent.request_id !== 'string' || !intent.request_id.trim() || intent.request_id.length > 128) {
      throw new WorkforceError('WORKFORCE_INVALID_REQUEST_ID', 400);
    }

    if (!Number.isInteger(intent.workflow_stage) || intent.workflow_stage < 1 || intent.workflow_stage > 18) {
      throw new WorkforceError('WORKFORCE_INVALID_STAGE', 400);
    }
    if (!Array.isArray(rawInput.evidence_source_ids)) {
      throw new WorkforceError('WORKFORCE_INVALID_EVIDENCE_SELECTION', 400);
    }

    let spec: WorkforceAgentSpec;
    try {
      spec = getWorkforceAgentSpec(rawInput.agent_id);
    } catch {
      throw new WorkforceError('WORKFORCE_UNKNOWN_AGENT', 404);
    }

    const sourceIds = spec.agent_id === 'A10'
      ? snapshotA10Selection(rawInput.evidence_source_ids)
      : rawInput.evidence_source_ids;
    if (!sourceIds) throw new WorkforceError('WORKFORCE_INVALID_EVIDENCE_SELECTION', 400);
    const scope = validateScope(rawInput.scope);
    const safePayload = assertSafeMetadataPayload(rawInput.payload);

    const actor = await this.env.verifyActor(token);
    assertActiveActor(actor);
    assertTenantScope(actor, scope);

    if (spec.agent_id === 'A39') {
      throw new WorkforceError('AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION', 503, {
        agent_id: 'A39',
        owner_decision: 'OV-01',
      });
    }

    assertRoleAllowed(actor, spec.allowed_roles);

    const killSwitches = await this.env.getKillSwitches(actor.tenant_id);
    assertKillSwitchClear(killSwitches, spec.agent_id, intent.workflow_stage, spec.authorized_tools);

    let caseRecord = null;
    if (spec.requires_case_scope) {
      caseRecord = await this.env.loadCase(actor.tenant_id, scope);
      assertCaseScopeMatch(caseRecord, scope, spec.workflow_stages);
      // The agent runs in the case's real stage, not the stage the caller claimed: a stopped
      // stage must not be evadable by sending a different workflow_stage.
      assertKillSwitchClear(killSwitches, spec.agent_id, caseRecord.active_stage, spec.authorized_tools);
      const assigned = await this.env.isStaffAssigned(actor, caseRecord);
      if (!assigned) {
        throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
      }
      if (spec.agent_id === 'A09' && this.env.loadCollectionManifest) {
        if (caseRecord.active_stage !== 2) throw new WorkforceError('COLLECTION_SCOPE_MISMATCH', 403);
        caseRecord = { ...caseRecord, stageTwoManifest: await this.env.loadCollectionManifest(caseRecord) };
      }
    }

    let verifiedEvidence = [] as readonly import('./contracts').AuthorizedDocumentEvidence[];
    if (spec.requires_evidence || sourceIds.length > 0) {
      const maxItems = spec.agent_id === 'A10' ? 10 : 50;
      validateEvidenceSelection(sourceIds, maxItems);
      const loaded = await this.env.loadEvidence(actor.tenant_id, scope, sourceIds);
      verifiedEvidence = verifyAuthorizedEvidence(sourceIds, loaded, scope, maxItems);
    }

    const { pins, fingerprint } = buildEvidencePins(verifiedEvidence);
    const collection = spec.agent_id === 'A09' ? collectionSnapshot(caseRecord) : null;
    const effectiveFingerprint = collection ? sha256Json({ scope, collection, fingerprint }) :
      pins.length > 0
        ? fingerprint
        : sha256Json({ scope, agent_id: spec.agent_id, payload: safePayload });

    const effectiveStage = caseRecord?.active_stage ?? intent.workflow_stage;
    const claim = await this.claimIdempotentExecution(intent.idempotency_key, {
      spec, actor, scope, caseRecord, effectiveStage, sourceIds, safePayload, effectiveFingerprint,
    });
    if (claim !== null && typeof claim === 'object') return claim.replay;
    const jobId: string | null = typeof claim === 'string' ? claim : null;

    try {
      return await this.runAndPersist(spec, actor, scope, caseRecord, intent, verifiedEvidence, safePayload, pins, effectiveFingerprint, jobId);
    } catch (error) {
      if (jobId) {
        const code = error instanceof WorkforceError ? error.code : 'WORKFORCE_EXECUTION_FAILED';
        await this.store.updateJobStatus(scope.tenant_id, jobId, 'FAILED', { error_code: code }).catch(() => undefined);
      }
      throw error;
    }
  }

  /**
   * Durable duplicate-execution protection through ai_workforce_jobs
   * (UNIQUE tenant_id, agent_id, idempotency_key). Runs only after every authorization check.
   * Returns the new job id, a stored advisory to replay, or null when no key was sent.
   */
  private async claimIdempotentExecution(
    idempotencyKey: unknown,
    ctx: {
      spec: WorkforceAgentSpec;
      actor: import('./contracts').WorkforceActor;
      scope: import('../../../ai/types').AICaseScope;
      caseRecord: import('./contracts').WorkforceCaseRecord | null;
      effectiveStage: number;
      sourceIds: readonly string[];
      safePayload: unknown;
      effectiveFingerprint: string;
    },
  ): Promise<string | { replay: WorkforceAdvisoryOutput } | null> {
    if (idempotencyKey === undefined) return null;
    if (typeof idempotencyKey !== 'string' || !/^[A-Za-z0-9_.:-]{8,128}$/.test(idempotencyKey)) {
      throw new WorkforceError('WORKFORCE_INVALID_IDEMPOTENCY_KEY', 400);
    }
    const { spec, actor, scope, caseRecord, effectiveStage, sourceIds, safePayload } = ctx;
    const requestFingerprint = sha256Json({
      agent_id: spec.agent_id, scope, workflow_stage: effectiveStage,
      evidence_source_ids: [...sourceIds].sort(), payload: safePayload,
    });
    const { job, created } = await this.store.createOrGetJob({
      job_id: randomUUID(),
      idempotency_key: idempotencyKey,
      tenant_id: scope.tenant_id,
      client_id: scope.client_id,
      tax_case_id: scope.tax_case_id,
      tax_year: scope.tax_year,
      case_record_id: caseRecord?.case_record_id ?? 'TENANT_SCOPE',
      agent_id: spec.agent_id,
      workflow_stage: effectiveStage,
      requested_by: actor.uid,
      evidence_source_ids: [...sourceIds],
      metadata_payload: { request_fingerprint: requestFingerprint },
      status: 'PROCESSING',
      advisory_id: null,
      error_code: null,
    });
    if (created) return job.job_id;

    const priorFingerprint = (job.metadata_payload as Record<string, unknown> | null)?.request_fingerprint;
    if (job.requested_by !== actor.uid || priorFingerprint !== requestFingerprint) {
      throw new WorkforceError('WORKFORCE_IDEMPOTENCY_KEY_REUSED', 409);
    }
    if (job.status === 'COMPLETED' && job.advisory_id) {
      const stored = await this.store.getAdvisory(actor.tenant_id, job.advisory_id);
      if (!stored || stored.advisory_id !== job.advisory_id || stored.job_id !== job.job_id ||
          stored.agent_id !== spec.agent_id || stored.requested_by !== actor.uid ||
          stored.workflow_stage !== effectiveStage || stored.scope?.tenant_id !== scope.tenant_id ||
          stored.scope.client_id !== scope.client_id || stored.scope.tax_case_id !== scope.tax_case_id ||
          stored.scope.tax_year !== scope.tax_year) {
        throw new WorkforceError('WORKFORCE_REPLAY_MISMATCH', 409);
      }
      // A stable source ID can point to a newer document version on retry.
      if (stored.evidence_fingerprint !== ctx.effectiveFingerprint) {
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
      }
      return { replay: stored };
    }
    throw new WorkforceError(job.status === 'FAILED' ? 'WORKFORCE_PREVIOUS_ATTEMPT_FAILED' : 'WORKFORCE_EXECUTION_IN_PROGRESS', 409);
  }

  private async runAndPersist(
    spec: WorkforceAgentSpec,
    actor: import('./contracts').WorkforceActor,
    scope: import('../../../ai/types').AICaseScope,
    caseRecord: import('./contracts').WorkforceCaseRecord | null,
    intent: Pick<WorkforceExecutionInput, 'request_id' | 'workflow_stage'>,
    verifiedEvidence: readonly import('./contracts').AuthorizedDocumentEvidence[],
    safePayload: Readonly<Record<string, unknown>>,
    pins: WorkforceAdvisoryOutput['evidence_pins'],
    effectiveFingerprint: string,
    jobId: string | null,
  ): Promise<WorkforceAdvisoryOutput> {
    const domainResult = await spec.handler(
      {
        actor,
        caseRecord,
        evidence: verifiedEvidence,
        scope,
        workflow_stage: caseRecord?.active_stage ?? intent.workflow_stage,
        request_id: intent.request_id,
        ocrConfig: this.env.getOcrProviderConfig(),
        gatewayConfigured: this.env.isLlmGatewayConfigured(),
      },
      safePayload,
    );

    const advisory: WorkforceAdvisoryOutput = {
      advisory_id: randomUUID(),
      job_id: jobId,
      agent_id: spec.agent_id,
      agent_name: spec.overview_name,
      batch_id: spec.batch_id,
      workflow_stage: caseRecord?.active_stage ?? intent.workflow_stage,
      scope,
      status: domainResult.status,
      summary: domainResult.summary,
      findings: domainResult.findings,
      structured_data: domainResult.structured_data,
      evidence_pins: pins,
      evidence_fingerprint: effectiveFingerprint,
      authority_citations: domainResult.authority_citations ?? [],
      required_reviewer_role: spec.required_reviewer_role,
      permitted_decisions: ((spec.agent_id === 'A14' &&
        a14JournalApprovalBlockers(domainResult.structured_data, pins).length) ||
        (spec.agent_id === 'A16' && a16BridgeApprovalBlockers(domainResult.structured_data, pins).length))
        ? spec.permitted_decisions.filter(decision => decision !== 'APPROVE_PROPOSAL')
        : spec.permitted_decisions,
      output_audience: spec.output_audience,
      human_review_required: true,
      authoritative_mutation: false,
      external_submission_allowed: false,
      created_at: this.now(),
      requested_by: actor.uid,
    };

    const saved = await this.store.saveAdvisory(advisory);
    if (jobId) await this.store.updateJobStatus(scope.tenant_id, jobId, 'COMPLETED', { advisory_id: saved.advisory_id });
    return saved;
  }

  async recordHumanDecision(
    token: string,
    submitted: WorkforceHumanDecisionRequest,
  ): Promise<WorkforceHumanDecisionRecord> {
    // Bind the human decision and its evidence to the original submission before any await.
    const scope = validateScope(submitted?.scope);
    const rawRequest = Object.freeze({ ...submitted, scope: Object.freeze(scope) });
    if (
      typeof rawRequest?.request_id !== 'string' || !rawRequest.request_id.trim() ||
      typeof rawRequest.advisory_id !== 'string' || !rawRequest.advisory_id.trim() ||
      typeof rawRequest.decision !== 'string' ||
      typeof rawRequest.expected_evidence_fingerprint !== 'string' || !rawRequest.expected_evidence_fingerprint.trim() ||
      typeof rawRequest.rationale !== 'string' ||
      rawRequest.rationale.trim().length < 10 ||
      rawRequest.rationale.length > 2000
    ) {
      throw new WorkforceError('WORKFORCE_INVALID_DECISION_REQUEST', 400);
    }

    const actor = await this.env.verifyActor(token);
    assertActiveActor(actor);
    assertTenantScope(actor, scope);

    const advisory = await this.store.getAdvisory(actor.tenant_id, rawRequest.advisory_id);
    if (!advisory || advisory.advisory_id !== rawRequest.advisory_id) throw new WorkforceError('WORKFORCE_ADVISORY_NOT_FOUND', 404);
    if (
      advisory.scope.tenant_id !== scope.tenant_id ||
      advisory.scope.client_id !== scope.client_id ||
      advisory.scope.tax_case_id !== scope.tax_case_id ||
      advisory.scope.tax_year !== scope.tax_year
    ) {
      throw new WorkforceError('WORKFORCE_ADVISORY_SCOPE_MISMATCH', 403);
    }

    const preparedRationale = prepareWorkforceRationale(advisory.agent_id, rawRequest.rationale);
    if (!preparedRationale) throw new WorkforceError('WORKFORCE_INVALID_DECISION_REQUEST', 400);
    const spec = getWorkforceAgentSpec(advisory.agent_id);
    if (!spec.permitted_decisions.includes(rawRequest.decision)) {
      throw new WorkforceError('WORKFORCE_DECISION_NOT_PERMITTED', 400);
    }

    if (advisory.agent_id === 'A10') {
      return new A10DuplicateWorkflowService(this.env, this.store).recordDuplicateDecision(token, rawRequest);
    }

    if (!advisory.permitted_decisions.includes(rawRequest.decision)) {
      throw new WorkforceError('WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', 409);
    }

    const killSwitches = await this.env.getKillSwitches(actor.tenant_id);
    assertKillSwitchClear(killSwitches, spec.agent_id, advisory.workflow_stage, spec.authorized_tools);

    let caseRecord = null;
    if (spec.requires_case_scope) {
      caseRecord = await this.env.loadCase(actor.tenant_id, scope);
      assertCaseScopeMatch(caseRecord, scope);
      const assigned = await this.env.isStaffAssigned(actor, caseRecord);
      if (!assigned) throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
      if (spec.agent_id === 'A09' && this.env.loadCollectionManifest) {
        if (caseRecord.active_stage !== 2) throw new WorkforceError('COLLECTION_SCOPE_MISMATCH', 403);
        caseRecord = { ...caseRecord, stageTwoManifest: await this.env.loadCollectionManifest(caseRecord) };
      }
    }

    if (spec.agent_id === 'A09') assertCollectionReview(caseRecord, advisory);
    if (advisory.evidence_fingerprint !== rawRequest.expected_evidence_fingerprint) {
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
    }

    if (advisory.evidence_pins.length > 0) {
      const liveEvidence = await this.env.loadEvidence(
        actor.tenant_id,
        scope,
        advisory.evidence_pins.map(p => p.source_id),
      );
      const staleness = detectStaleEvidence(advisory.evidence_pins, liveEvidence, scope);
      if (staleness.stale) {
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: staleness.reason });
      }
    }

    const { syntheticUsed } = assertDecisionAuthority({
      agentId: advisory.agent_id,
      actor,
      requestedBy: advisory.requested_by,
      caseRecord,
      requiredReviewerRole: advisory.required_reviewer_role,
      syntheticStaging: this.env.getSyntheticStagingConfig(),
    });

    const freshActor = await this.env.verifyActor(token);
    assertActiveActor(freshActor);
    if (freshActor.uid !== actor.uid || freshActor.tenant_id !== actor.tenant_id || freshActor.role !== actor.role) {
      throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
    }

    if (spec.agent_id === 'A09') {
      if (advisory.required_reviewer_role !== spec.required_reviewer_role) {
        throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
      }
      await recheckCollectionAssignment(this.env, actor, freshActor, caseRecord);
    }

    if (spec.agent_id === 'A34') {
      const current = await this.env.loadCase(freshActor.tenant_id, scope);
      assertCaseScopeMatch(current, scope, spec.workflow_stages);
      if (current.active_stage !== advisory.workflow_stage ||
          advisory.required_reviewer_role !== spec.required_reviewer_role ||
          !spec.allowed_roles.includes(freshActor.role) ||
          freshActor.uid !== current.reviewer_uid || !validA10Principal(freshActor.uid) ||
          [current.client_uid, current.preparer_uid, advisory.requested_by].some(uid =>
            !validA10Principal(uid) || a10ReviewConflict(freshActor.uid, uid)) ||
          !(await this.env.isStaffAssigned(freshActor, current))) {
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      }
      assertKillSwitchClear(await this.env.getKillSwitches(scope.tenant_id),
        spec.agent_id, current.active_stage, spec.authorized_tools);
    }

    // A14 advisories persisted before the approval restriction may still advertise
    // APPROVE_PROPOSAL. Recompute from the stored lines and current authorized pins.
    if (spec.agent_id === 'A14' && rawRequest.decision === 'APPROVE_PROPOSAL') {
      const blockers = a14JournalApprovalBlockers(advisory.structured_data, advisory.evidence_pins);
      if (blockers.length) {
        throw new WorkforceError('JOURNAL_ENTRY_APPROVAL_BLOCKED', 409, { blockers });
      }
    }

    // Legacy A16 advisories may have advertised approval even without a reconciled,
    // fully referenced bridge. Always evaluate the stored proposal again.
    if (spec.agent_id === 'A16' && rawRequest.decision === 'APPROVE_PROPOSAL') {
      if (advisory.required_reviewer_role !== spec.required_reviewer_role) {
        throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
      }
      // An approvable A16 necessarily has selected evidence. A stored/replayed
      // pin list cannot silently replace the fingerprint the reviewer received.
      if (advisory.evidence_pins.length && sha256Json(advisory.evidence_pins) !== advisory.evidence_fingerprint) {
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
      }
      const blockers = a16BridgeApprovalBlockers(advisory.structured_data, advisory.evidence_pins);
      if (blockers.length) {
        throw new WorkforceError('BOOK_TO_TAX_APPROVAL_BLOCKED', 409, { blockers });
      }
    }

    return this.store.recordDecisionAtomic({
      decision_id: randomUUID(),
      advisory_id: advisory.advisory_id,
      tenant_id: scope.tenant_id,
      client_id: scope.client_id,
      tax_case_id: scope.tax_case_id,
      tax_year: scope.tax_year,
      agent_id: advisory.agent_id,
      bound_evidence_fingerprint: advisory.evidence_fingerprint,
      bound_evidence_versions: advisory.evidence_pins,
      reviewer_uid: freshActor.uid,
      reviewer_role: freshActor.role,
      decision: rawRequest.decision,
      rationale: preparedRationale,
      synthetic_staging_gate_used: syntheticUsed,
      authoritative_mutation: false,
      recorded_at: this.now(),
    });
  }
}
