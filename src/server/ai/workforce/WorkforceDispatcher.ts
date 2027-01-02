import { billingInvoiceSelection, validateBillingSnapshot } from './a47RecordedBilling';
import { validateArchiveSnapshot, reviewRecordedArchive } from './a49RecordedArchive';
import { paymentInvoiceSelection, validatePaymentSnapshot, reviewRecordedPayments } from './a48RecordedPayments';
import { planningProposalApproval } from '../../../ai/planningComparison';
import { mappingProposalApproval } from '../../../ai/formMappingEvidence';
import { validEstimate } from '../../../ai/estimatedTax';
import { depreciationProposalApproval } from '../../../ai/depreciationReview';
import { a10ReviewConflict } from './authority';
import { prepareWorkforceRationale, validA10Principal } from '../../../shared/a10ReviewHistory';
import { snapshotA10Selection } from '../../../shared/a10Selection';
import { recheckCollectionAssignment } from './collectionAssignment';
import { assertCollectionReview, collectionSnapshot } from './collectionSnapshot';
import { buildA10Output, A10DuplicateWorkflowService } from './a10DuplicateWorkflow';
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
  PREPARATION_FACT_AGENTS,
  RETURN_FACT_AGENTS,
  WorkforceError,
  type WorkforceActor,
  type WorkforceAdvisoryOutput,
  type WorkforceCaseRecord,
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

/** Asked again after an agent has worked and before its result is stored. */
export async function assertStillAuthorized(env: WorkforceEnvironment, token: string, actor: WorkforceActor, spec: Pick<WorkforceAgentSpec, 'agent_id' | 'allowed_roles' | 'authorized_tools'>,
  caseRecord: WorkforceCaseRecord | null, requestedStage: number): Promise<void> {
  assertKillSwitchClear(await env.getKillSwitches(actor.tenant_id), spec.agent_id, caseRecord?.active_stage ?? requestedStage, spec.authorized_tools);
  const now = await env.verifyActor(token);
  assertActiveActor(now);
  if (now.uid !== actor.uid || now.tenant_id !== actor.tenant_id) throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
  assertRoleAllowed(now, spec.allowed_roles);
  if (caseRecord && !await env.isStaffAssigned(now, caseRecord)) throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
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
        caseRecord = { ...caseRecord, stageTwoManifest: await this.env.loadCollectionManifest(caseRecord) };
      }
      if (spec.agent_id === 'A47') {
        const selection = billingInvoiceSelection(safePayload);
        caseRecord = { ...caseRecord, recordedBilling: validateBillingSnapshot(
          await this.env.loadBillingFacts?.(caseRecord, selection) ?? null, caseRecord, selection) };
      }
      if (spec.agent_id === 'A48') {
        const selection = paymentInvoiceSelection(safePayload);
        caseRecord = { ...caseRecord, recordedPayments: validatePaymentSnapshot(selection === null ? null :
          await this.env.loadPaymentFacts?.(caseRecord, selection) ?? null, caseRecord, selection) };
      }
      if (spec.agent_id === 'A49') {
        caseRecord = {...caseRecord, recordedArchive:validateArchiveSnapshot(await this.env.loadArchiveFacts?.(caseRecord,actor) ?? null,caseRecord)};
      }
      if (PREPARATION_FACT_AGENTS.includes(spec.agent_id) && this.env.loadPreparationFacts) {
        caseRecord = { ...caseRecord, preparationFacts: await this.env.loadPreparationFacts(caseRecord, RETURN_FACT_AGENTS.includes(spec.agent_id)) };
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
    const baseFingerprint = collection ? sha256Json({ scope, collection, fingerprint }) :
      pins.length > 0
        ? fingerprint
        : sha256Json({ scope, agent_id: spec.agent_id, payload: safePayload });
    const effectiveFingerprint = spec.agent_id === 'A32'
      ? sha256Json({ scope, agent_id: spec.agent_id, fingerprint: baseFingerprint,
        recorded_case_facts: caseRecord?.preparationFacts ?? null,
        document_statuses: verifiedEvidence.map(e => [e.source_id, e.document_status]).sort((a, b) => a[0].localeCompare(b[0])) })
      : spec.agent_id === 'A33' ? sha256Json({ scope, agent_id: spec.agent_id, fingerprint: baseFingerprint,
        payload: safePayload, recorded_case_facts: caseRecord?.preparationFacts ?? null,
        document_statuses: verifiedEvidence.map(e => [e.source_id, e.document_status]).sort((a, b) => a[0].localeCompare(b[0])) })
      : spec.agent_id === 'A47' ? sha256Json({ scope, agent_id: spec.agent_id, fingerprint: baseFingerprint,
        payload: safePayload, recorded_billing_snapshot: caseRecord?.recordedBilling ?? null })
      : spec.agent_id === 'A48' ? sha256Json({ scope, agent_id: spec.agent_id, fingerprint: baseFingerprint,
        payload: safePayload, recorded_payment_snapshot: caseRecord?.recordedPayments ?? null })
      : spec.agent_id === 'A49' ? sha256Json({scope,agent_id:spec.agent_id,fingerprint:baseFingerprint,
        payload:safePayload,recorded_archive_snapshot:caseRecord?.recordedArchive ?? null,
        document_statuses:verifiedEvidence.map(e=>[e.source_id,e.document_status]).sort((a,b)=>a[0].localeCompare(b[0]))})
      : baseFingerprint;

    const effectiveStage = caseRecord?.active_stage ?? intent.workflow_stage;
    const claim = await this.claimIdempotentExecution(intent.idempotency_key, {
      spec, actor, scope, caseRecord, effectiveStage, sourceIds, pins, safePayload, effectiveFingerprint,
    });
    if (claim !== null && typeof claim === 'object') return claim.replay;
    const jobId: string | null = typeof claim === 'string' ? claim : null;

    try {
      return await this.runAndPersist(spec, token, actor, scope, caseRecord, intent, verifiedEvidence, safePayload, pins, effectiveFingerprint, jobId);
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
      pins: WorkforceAdvisoryOutput['evidence_pins'];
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
      evidence_source_ids: ctx.pins.length > 0 ? ctx.pins.map(pin => pin.source_id) : [...sourceIds],
      metadata_payload: { request_fingerprint: requestFingerprint, evidence_fingerprint: ctx.effectiveFingerprint },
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
      // The same request after the records of the case changed: the old answer may be wrong now.
      if (PREPARATION_FACT_AGENTS.includes(spec.agent_id) && this.env.loadPreparationFacts &&
          sha256Json(stored.structured_data.recorded_case_facts ?? null) !== sha256Json(caseRecord?.preparationFacts ?? null)) {
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'CASE_FACTS_CHANGED' });
      }
      return { replay: stored };
    }
    if (await this.takeOverAbandoned(scope.tenant_id, job)) {
      if (job.metadata_payload?.evidence_fingerprint !== ctx.effectiveFingerprint) {
        await this.store.updateJobStatus(scope.tenant_id, job.job_id, 'STALE', { error_code: 'STALE_EVIDENCE_CONFLICT' });
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
      }
      return job.job_id;
    }
    throw new WorkforceError(job.status === 'FAILED' ? 'WORKFORCE_PREVIOUS_ATTEMPT_FAILED' : 'WORKFORCE_EXECUTION_IN_PROGRESS', 409);
  }

  /** True when this request now owns a job whose server stopped. Of several requests at the same moment one wins. */
  private async takeOverAbandoned(tenantId: string, job: import('./contracts').WorkforceJobRecord): Promise<boolean> {
    try {
      const free = job.status === 'QUEUED' || (job.status === 'PROCESSING' && await this.store.releaseAbandonedJob?.(tenantId, job.job_id));
      if (!free) return false;
      await this.store.updateJobStatus(tenantId, job.job_id, 'PROCESSING');
      return true;
    } catch (error) {
      if (['40001', 'WORKFORCE_JOB_CLAIM_CONFLICT'].includes((error as { code?: string })?.code ?? '')) return false;
      throw error;
    }
  }

  private async runAndPersist(
    spec: WorkforceAgentSpec,
    token: string,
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

    // An emergency stop, an ended session or a withdrawn assignment during the work: nothing is kept.
    await assertStillAuthorized(this.env, token, actor, spec, caseRecord, intent.workflow_stage);

    if (spec.agent_id === 'A47' && caseRecord) {
      const current = await this.env.loadCase(actor.tenant_id, scope);
      assertCaseScopeMatch(current, scope, spec.workflow_stages);
      if (current.case_record_id !== caseRecord.case_record_id || current.engagement_id !== caseRecord.engagement_id ||
          current.active_stage !== caseRecord.active_stage || current.status !== caseRecord.status ||
          current.preparer_uid !== caseRecord.preparer_uid || current.reviewer_uid !== caseRecord.reviewer_uid ||
          current.client_uid !== caseRecord.client_uid || !(await this.env.isStaffAssigned(actor, current)))
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      const selection = billingInvoiceSelection(safePayload);
      const currentSnapshot = validateBillingSnapshot(await this.env.loadBillingFacts?.(current, selection) ?? null, current, selection);
      if (sha256Json(currentSnapshot) !== sha256Json(caseRecord.recordedBilling ?? null))
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'BILLING_RECORDS_CHANGED' });
    }

    if (spec.agent_id === 'A48' && caseRecord) {
      const current = await this.env.loadCase(actor.tenant_id, scope);
      assertCaseScopeMatch(current, scope, spec.workflow_stages);
      if (current.case_record_id !== caseRecord.case_record_id || current.engagement_id !== caseRecord.engagement_id ||
          current.active_stage !== caseRecord.active_stage || current.status !== caseRecord.status ||
          current.preparer_uid !== caseRecord.preparer_uid || current.reviewer_uid !== caseRecord.reviewer_uid ||
          current.client_uid !== caseRecord.client_uid || !(await this.env.isStaffAssigned(actor, current)))
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      const selection = paymentInvoiceSelection(safePayload);
      const currentSnapshot = validatePaymentSnapshot(selection === null ? null :
        await this.env.loadPaymentFacts?.(current, selection) ?? null, current, selection);
      if (sha256Json(currentSnapshot) !== sha256Json(caseRecord.recordedPayments ?? null))
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'PAYMENT_RECORDS_CHANGED' });
    }

    if (spec.agent_id === 'A49' && caseRecord) {
      const current=await this.env.loadCase(actor.tenant_id,scope);
      assertCaseScopeMatch(current,scope,spec.workflow_stages);
      if (current.case_record_id!==caseRecord.case_record_id || current.engagement_id!==caseRecord.engagement_id ||
          current.active_stage!==caseRecord.active_stage || current.status!==caseRecord.status ||
          current.preparer_uid!==caseRecord.preparer_uid || current.reviewer_uid!==caseRecord.reviewer_uid ||
          current.client_uid!==caseRecord.client_uid || !(await this.env.isStaffAssigned(actor,current)))
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED',403);
      const fresh=validateArchiveSnapshot(await this.env.loadArchiveFacts?.(current,actor) ?? null,current);
      if (sha256Json(fresh)!==sha256Json(caseRecord.recordedArchive ?? null))
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT',409,{reason:'ARCHIVE_RECORDS_CHANGED'});
      const liveEvidence=await this.env.loadEvidence(actor.tenant_id,scope,pins.map(p=>p.source_id));
      if (detectStaleEvidence(pins,liveEvidence,scope).stale ||
          sha256Json(liveEvidence.map(e=>[e.source_id,e.document_status]).sort((a,b)=>a[0].localeCompare(b[0])))!==
          sha256Json(verifiedEvidence.map(e=>[e.source_id,e.document_status]).sort((a,b)=>a[0].localeCompare(b[0]))))
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT',409,{reason:'ARCHIVE_SELECTED_DOCUMENTS_CHANGED'});
    }

    // A10 results are judged by the duplicate workflow, which accepts only its own exact form.
    const advisory: WorkforceAdvisoryOutput = spec.agent_id === 'A10'
      ? buildA10Output(randomUUID(), jobId, scope, pins, effectiveFingerprint, null,
          domainResult.structured_data.duplicate_groups as unknown as Parameters<typeof buildA10Output>[6],
          spec.permitted_decisions, this.now(), actor.uid)
      : {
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
      permitted_decisions: (spec.agent_id === 'A48' || spec.agent_id === 'A49') && domainResult.structured_data.recorded_acknowledgement_allowed !== true
        ? spec.permitted_decisions.filter(decision => decision !== 'ACKNOWLEDGE')
        : spec.agent_id === 'A47' || (spec.agent_id === 'A14' && a14JournalApprovalBlockers(domainResult.structured_data, pins).length > 0) ||
        (spec.agent_id === 'A16' && a16BridgeApprovalBlockers(domainResult.structured_data, pins).length > 0) ||
        (spec.agent_id === 'A30' && !mappingProposalApproval(domainResult.structured_data, scope.tax_year, pins)) ||
        (spec.agent_id === 'A27' && !planningProposalApproval(domainResult.structured_data, scope.tax_year, pins)) ||
        (spec.agent_id === 'A26' && !validEstimate(domainResult.structured_data, scope.tax_year, pins)) ||
        spec.agent_id === 'A24' && !depreciationProposalApproval(domainResult.structured_data, scope.tax_year, pins)
        ? spec.permitted_decisions.filter(decision => decision !== 'APPROVE_PROPOSAL')
        : spec.permitted_decisions,
      output_audience: spec.output_audience,
      human_review_required: true,
      authoritative_mutation: false,
      external_submission_allowed: false,
      created_at: this.now(),
      requested_by: actor.uid,
    };

    if (!jobId) return this.store.saveAdvisory(advisory);
    await this.store.completeJobWithAdvisory(advisory);
    return advisory;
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

    if (advisory.agent_id === 'A10') {
      return new A10DuplicateWorkflowService(this.env, this.store).recordDuplicateDecision(token, rawRequest);
    }

    const preparedRationale = prepareWorkforceRationale(advisory.agent_id, rawRequest.rationale);
    if (!preparedRationale) throw new WorkforceError('WORKFORCE_INVALID_DECISION_REQUEST', 400);
    const spec = getWorkforceAgentSpec(advisory.agent_id);
    if (!spec.permitted_decisions.includes(rawRequest.decision)) {
      throw new WorkforceError('WORKFORCE_DECISION_NOT_PERMITTED', 400);
    }

    if (((spec.agent_id === 'A48' || spec.agent_id === 'A49') && rawRequest.decision === 'ACKNOWLEDGE' &&
          advisory.structured_data.recorded_acknowledgement_allowed !== true) ||
        (spec.agent_id === 'A47' && rawRequest.decision === 'APPROVE_PROPOSAL') ||
        !advisory.permitted_decisions.includes(rawRequest.decision) ||
        (advisory.agent_id === 'A30' && rawRequest.decision === 'APPROVE_PROPOSAL' &&
          !mappingProposalApproval(advisory.structured_data, advisory.scope.tax_year, advisory.evidence_pins)) ||
        (advisory.agent_id === 'A27' && rawRequest.decision === 'APPROVE_PROPOSAL' &&
          !planningProposalApproval(advisory.structured_data, advisory.scope.tax_year, advisory.evidence_pins)) ||
        (advisory.agent_id === 'A26' && rawRequest.decision === 'APPROVE_PROPOSAL' &&
          !validEstimate(advisory.structured_data, advisory.scope.tax_year, advisory.evidence_pins)) ||
        (advisory.agent_id === 'A24' && rawRequest.decision === 'APPROVE_PROPOSAL' &&
          !depreciationProposalApproval(advisory.structured_data, advisory.scope.tax_year, advisory.evidence_pins))) {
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
        caseRecord = { ...caseRecord, stageTwoManifest: await this.env.loadCollectionManifest(caseRecord) };
      }
    }

    // An advisory made from the recorded requests is judged only while those requests are unchanged.
    if (spec.agent_id === 'A09' && (this.env.loadCollectionManifest || advisory.structured_data.collection_snapshot)) assertCollectionReview(caseRecord, advisory);
    // The same for a result made from the recorded points and calculations. It can still be sent back.
    if (PREPARATION_FACT_AGENTS.includes(spec.agent_id) && rawRequest.decision === 'ACKNOWLEDGE' && caseRecord && this.env.loadPreparationFacts &&
        sha256Json(advisory.structured_data.recorded_case_facts ?? null) !== sha256Json(await this.env.loadPreparationFacts(caseRecord, RETURN_FACT_AGENTS.includes(spec.agent_id)))) {
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'CASE_FACTS_CHANGED' });
    }
    if (advisory.evidence_fingerprint !== rawRequest.expected_evidence_fingerprint) {
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
    }

    if (advisory.agent_id === 'A30' && rawRequest.decision === 'APPROVE_PROPOSAL') {
      assertCaseScopeMatch(caseRecord, scope, spec.workflow_stages);
      if (caseRecord.active_stage !== advisory.workflow_stage || advisory.required_reviewer_role !== spec.required_reviewer_role)
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      if (sha256Json(advisory.evidence_pins) !== advisory.evidence_fingerprint)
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
      if (advisory.agent_id==='A49' && rawRequest.decision==='ACKNOWLEDGE' &&
          sha256Json(advisory.structured_data.recorded_selected_document_statuses ?? null)!==
          sha256Json(liveEvidence.map(e=>[e.source_id,e.document_status]).sort((a,b)=>a[0].localeCompare(b[0]))))
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT',409,{reason:'ARCHIVE_SELECTED_DOCUMENTS_CHANGED'});
      // The A32 route required VERIFIED sources; a downgrade to RELEASED blocks acknowledgement.
      if (advisory.agent_id === 'A32' && rawRequest.decision === 'ACKNOWLEDGE' &&
          advisory.findings.some(f => f.evidence_source_ids.some(id =>
            !liveEvidence.some(e => e.source_id === id && e.document_status === 'VERIFIED'))))
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'EXCEPTION_SOURCE_NOT_VERIFIED' });
      if (advisory.agent_id === 'A33' && rawRequest.decision === 'ACKNOWLEDGE' &&
          advisory.findings.some(f => f.evidence_source_ids.some(id =>
            !liveEvidence.some(e => e.source_id === id && e.document_status === 'VERIFIED'))))
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'RISK_SOURCE_NOT_VERIFIED' });
      // A30 requires VERIFIED sources, not merely RELEASED sources with the same hash/version.
      if (advisory.agent_id === 'A30' && rawRequest.decision === 'APPROVE_PROPOSAL' &&
          !mappingProposalApproval(advisory.structured_data, scope.tax_year, liveEvidence.filter(e => e.document_status === 'VERIFIED')))
        throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'MAPPING_SOURCE_NOT_VERIFIED' });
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

    if (spec.agent_id === 'A47') {
      const current = await this.env.loadCase(freshActor.tenant_id, scope);
      assertCaseScopeMatch(current, scope, spec.workflow_stages);
      if (current.active_stage !== advisory.workflow_stage || advisory.required_reviewer_role !== spec.required_reviewer_role ||
          !['reviewer', 'senior_reviewer', 'cpa', 'ea'].includes(freshActor.role) || freshActor.uid !== current.reviewer_uid ||
          !validA10Principal(freshActor.uid) || [current.client_uid, current.preparer_uid, advisory.requested_by].some(uid =>
            !validA10Principal(uid) || a10ReviewConflict(freshActor.uid, uid)) ||
          !(await this.env.isStaffAssigned(freshActor, current)))
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      assertKillSwitchClear(await this.env.getKillSwitches(scope.tenant_id), spec.agent_id, current.active_stage, spec.authorized_tools);
    }

    if (spec.agent_id === 'A48') {
      const current = await this.env.loadCase(freshActor.tenant_id, scope);
      assertCaseScopeMatch(current, scope, spec.workflow_stages);
      if (current.active_stage !== advisory.workflow_stage || advisory.required_reviewer_role !== spec.required_reviewer_role ||
          !['reviewer', 'senior_reviewer', 'cpa', 'ea'].includes(freshActor.role) || freshActor.uid !== current.reviewer_uid ||
          !validA10Principal(freshActor.uid) || [current.client_uid, current.preparer_uid, advisory.requested_by].some(uid =>
            !validA10Principal(uid) || a10ReviewConflict(freshActor.uid, uid)) ||
          !(await this.env.isStaffAssigned(freshActor, current)))
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
      assertKillSwitchClear(await this.env.getKillSwitches(scope.tenant_id),
        spec.agent_id, current.active_stage, spec.authorized_tools);
      // A stale advisory can still be returned or escalated; acknowledgement must reproduce the durable ledger.
      if (rawRequest.decision === 'ACKNOWLEDGE') {
        const saved = advisory.structured_data.recorded_payment_snapshot as unknown as import('./a48RecordedPayments').RecordedPaymentSnapshot | null;
        if (!saved || typeof saved.selected_invoice_id !== 'string' || !this.env.loadPaymentFacts)
          throw new WorkforceError('PAYMENT_RECON_ACKNOWLEDGEMENT_BLOCKED', 409);
        const selection = paymentInvoiceSelection({ invoice_id: saved.selected_invoice_id });
        const live = validatePaymentSnapshot(await this.env.loadPaymentFacts(current, selection!), current, selection);
        if (sha256Json(live) !== sha256Json(saved))
          throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'PAYMENT_RECORDS_CHANGED' });
        if (!reviewRecordedPayments(live).recorded_acknowledgement_allowed ||
            !Array.isArray(advisory.structured_data.recorded_reconciliation_blockers) ||
            advisory.structured_data.recorded_reconciliation_blockers.length !== 0)
          throw new WorkforceError('PAYMENT_RECON_ACKNOWLEDGEMENT_BLOCKED', 409);
      }
    }

    if (spec.agent_id === 'A49') {
      const current=await this.env.loadCase(freshActor.tenant_id,scope);
      assertCaseScopeMatch(current,scope,spec.workflow_stages);
      if (current.active_stage!==advisory.workflow_stage || advisory.required_reviewer_role!==spec.required_reviewer_role ||
          !['reviewer','senior_reviewer','cpa','ea'].includes(freshActor.role) || freshActor.uid!==current.reviewer_uid ||
          !validA10Principal(freshActor.uid) || [current.client_uid,current.preparer_uid,advisory.requested_by].some(uid=>
            !validA10Principal(uid) || a10ReviewConflict(freshActor.uid,uid)) || !(await this.env.isStaffAssigned(freshActor,current)))
        throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED',403);
      assertKillSwitchClear(await this.env.getKillSwitches(scope.tenant_id),spec.agent_id,current.active_stage,spec.authorized_tools);
      if (rawRequest.decision==='ACKNOWLEDGE') {
        const saved=advisory.structured_data.recorded_archive_snapshot;
        const live=validateArchiveSnapshot(await this.env.loadArchiveFacts?.(current,freshActor) ?? null,current);
        if (sha256Json(saved ?? null)!==sha256Json(live))
          throw new WorkforceError('STALE_EVIDENCE_CONFLICT',409,{reason:'ARCHIVE_RECORDS_CHANGED'});
        if (!reviewRecordedArchive(live).recorded_acknowledgement_allowed ||
            advisory.structured_data.acknowledgement_scope!=='RECORDED_CASE_FILE_ONLY')
          throw new WorkforceError('ARCHIVE_RECORDED_ACKNOWLEDGEMENT_BLOCKED',409);
      }
    }

    // Drafts stored before this rule may still offer approval: calculated again from the stored lines and evidence.
    if (spec.agent_id === 'A14' && rawRequest.decision === 'APPROVE_PROPOSAL') {
      const blockers = a14JournalApprovalBlockers(advisory.structured_data, advisory.evidence_pins);
      if (blockers.length) throw new WorkforceError('JOURNAL_ENTRY_APPROVAL_BLOCKED', 409, { blockers });
    }
    // The same for a stored bridge: calculated again from its inputs and evidence.
    if (spec.agent_id === 'A16' && rawRequest.decision === 'APPROVE_PROPOSAL') {
      if (advisory.required_reviewer_role !== spec.required_reviewer_role) throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
      // A stored list of documents cannot silently replace the fingerprint that the reviewer received.
      if (advisory.evidence_pins.length && sha256Json(advisory.evidence_pins) !== advisory.evidence_fingerprint) throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
      const blockers = a16BridgeApprovalBlockers(advisory.structured_data, advisory.evidence_pins);
      if (blockers.length) throw new WorkforceError('BOOK_TO_TAX_APPROVAL_BLOCKED', 409, { blockers });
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
