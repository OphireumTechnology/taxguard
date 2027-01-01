import { sha256Json } from '../server/ai/workforce/authority';
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { describe, expect, it, vi } from 'vitest';
import { A10DuplicateWorkflowService } from '../server/ai/workforce/a10DuplicateWorkflow';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import {
  WorkforceError,
  type AuthorizedDocumentEvidence,
  type KillSwitchState,
  type SyntheticStagingPermissionConfig,
  type WorkforceActor,
  type WorkforceAdvisoryOutput,
  type WorkforceCaseRecord,
  type WorkforceEnvironment,
  type WorkforceHumanDecisionRecord,
  type WorkforceJobRecord,
  type WorkforceJobStatus,
  type WorkforceStore,
} from '../server/ai/workforce/contracts';
import type { AgentId, AICaseScope } from '../ai/types';

const HASH_DUPLICATE = 'a'.repeat(64);
const HASH_UNIQUE = 'b'.repeat(64);
const SRC_1 = '11111111-1111-4111-8111-111111111111';
const SRC_2 = '22222222-2222-4222-8222-222222222222';
const SRC_3 = '33333333-3333-4333-8333-333333333333';
const DOC_REC_1 = '11111111-aaaa-4111-8111-111111111111';
const DOC_REC_2 = '22222222-bbbb-4222-8222-222222222222';
const DOC_REC_3 = '33333333-cccc-4333-8333-333333333333';

const BASE_SCOPE: AICaseScope = {
  tenant_id: 'tenant_destria',
  client_id: 'client_100',
  tax_case_id: 'case_2025_100',
  tax_year: 2025,
};

class InMemoryTransactionalWorkforceStore implements WorkforceStore {
  readonly jobs = new Map<string, WorkforceJobRecord>();
  readonly advisories = new Map<string, WorkforceAdvisoryOutput>();
  readonly decisionsByAdvisory = new Map<string, WorkforceHumanDecisionRecord[]>();

  async createOrGetJob(
    job: Omit<WorkforceJobRecord, 'created_at' | 'updated_at'>,
  ): Promise<{ job: WorkforceJobRecord; created: boolean }> {
    for (const existing of this.jobs.values()) {
      if (
        existing.tenant_id === job.tenant_id &&
        existing.agent_id === job.agent_id &&
        existing.idempotency_key === job.idempotency_key
      ) {
        return { job: existing, created: false };
      }
    }
    const now = new Date().toISOString();
    const created: WorkforceJobRecord = { ...job, created_at: now, updated_at: now };
    this.jobs.set(created.job_id, created);
    return { job: created, created: true };
  }

  async getJob(tenantId: string, jobId: string): Promise<WorkforceJobRecord | null> {
    const job = this.jobs.get(jobId);
    return job && job.tenant_id === tenantId ? job : null;
  }

  async updateJobStatus(
    tenantId: string,
    jobId: string,
    status: WorkforceJobStatus,
    patch?: { advisory_id?: string | null; error_code?: string | null; claim_id?: string },
  ): Promise<WorkforceJobRecord> {
    const candidate = this.jobs.get(jobId);
    const current = candidate?.tenant_id === tenantId ? candidate : null;
    if (!current) throw new WorkforceError('WORKFORCE_JOB_NOT_FOUND', 404);
    if (status === 'PROCESSING' && ['PROCESSING', 'COMPLETED', 'STALE'].includes(current.status)) {
      throw new WorkforceError('WORKFORCE_JOB_CLAIM_CONFLICT', 409);
    }
    if (current.agent_id === 'A10' && current.status === 'COMPLETED') {
      throw new WorkforceError('WORKFORCE_JOB_NOT_FOUND', 404);
    }
    const updated: WorkforceJobRecord = {
      ...current,
      metadata_payload: { ...current.metadata_payload, processing_claim: patch?.claim_id ?? null },
      status,
      advisory_id: patch?.advisory_id !== undefined ? patch.advisory_id : current.advisory_id,
      error_code: patch?.error_code !== undefined ? patch.error_code : current.error_code,
      updated_at: new Date().toISOString(),
    };
    this.jobs.set(jobId, updated);
    return updated;
  }

  async completeJobWithAdvisory(advisory: WorkforceAdvisoryOutput, claimId?: string) {
    if ((this.jobs.get(advisory.job_id!)?.metadata_payload.processing_claim ?? undefined) !== claimId) {
      throw new WorkforceError('WORKFORCE_JOB_CLAIM_CONFLICT', 409);
    }
    const updated = await this.updateJobStatus(advisory.scope.tenant_id, advisory.job_id!, 'COMPLETED', {
      advisory_id: advisory.advisory_id, error_code: null,
    });
    await this.saveAdvisory(advisory);
    return updated;
  }

  async saveAdvisory(advisory: WorkforceAdvisoryOutput): Promise<WorkforceAdvisoryOutput> {
    this.advisories.set(advisory.advisory_id, advisory);
    return advisory;
  }

  async getAdvisory(tenantId: string, advisoryId: string): Promise<WorkforceAdvisoryOutput | null> {
    const adv = this.advisories.get(advisoryId);
    return adv && adv.scope.tenant_id === tenantId ? adv : null;
  }

  async listCaseAdvisories(
    tenantId: string,
    taxCaseId: string,
    agentId?: AgentId,
  ): Promise<readonly WorkforceAdvisoryOutput[]> {
    return [...this.advisories.values()].filter(
      a =>
        a.scope.tenant_id === tenantId &&
        a.scope.tax_case_id === taxCaseId &&
        (!agentId || a.agent_id === agentId),
    );
  }

  async recordDecisionAtomic(
    decision: WorkforceHumanDecisionRecord,
  ): Promise<WorkforceHumanDecisionRecord> {
    const advisory = await this.getAdvisory(decision.tenant_id, decision.advisory_id);
    if (!advisory) throw new WorkforceError('WORKFORCE_ADVISORY_NOT_FOUND', 404);
    if (advisory.evidence_fingerprint !== decision.bound_evidence_fingerprint) {
      throw new WorkforceError('STALE_EVIDENCE_CONFLICT', 409);
    }
    const existing = this.decisionsByAdvisory.get(decision.advisory_id) ?? [];
    if (existing.length > 0) {
      throw new WorkforceError('CONCURRENT_DECISION_CONFLICT', 409);
    }
    this.decisionsByAdvisory.set(decision.advisory_id, [decision]);
    return decision;
  }

  async listAdvisoryDecisions(
    tenantId: string,
    advisoryId: string,
  ): Promise<readonly WorkforceHumanDecisionRecord[]> {
    const rows = this.decisionsByAdvisory.get(advisoryId) ?? [];
    return rows.filter(r => r.tenant_id === tenantId);
  }
}

function createPilotHarness(overrides?: {
  synthetic?: Partial<SyntheticStagingPermissionConfig>;
  activeStage?: number;
}) {
  const store = new InMemoryTransactionalWorkforceStore();

  const actors = new Map<string, WorkforceActor>([
    [
      'tok_preparer',
      {
        uid: 'staff_prep_1',
        tenant_id: 'tenant_destria',
        role: 'accountant',
        status: 'active',
        assigned_case_ids: ['case_2025_100'],
      },
    ],
    [
      'tok_reviewer',
      {
        uid: 'staff_rev_1',
        tenant_id: 'tenant_destria',
        role: 'reviewer',
        status: 'active',
        assigned_case_ids: ['case_2025_100'],
      },
    ],
    [
      'tok_other_tenant',
      {
        uid: 'staff_other',
        tenant_id: 'tenant_other',
        role: 'reviewer',
        status: 'active',
        assigned_case_ids: ['case_2025_100'],
      },
    ],
    [
      'tok_unassigned',
      {
        uid: 'staff_unassigned',
        tenant_id: 'tenant_destria',
        role: 'reviewer',
        status: 'active',
        assigned_case_ids: [],
      },
    ],
  ]);

  let caseRecord: WorkforceCaseRecord = {
    ...BASE_SCOPE,
    case_record_id: 'rec_case_100',
    engagement_id: 'eng_100',
    active_stage: overrides?.activeStage ?? 3,
    status: 'ACTIVE',
    preparer_uid: 'staff_prep_1',
    reviewer_uid: 'staff_rev_1',
    client_uid: 'client_100',
  };

  let evidence: AuthorizedDocumentEvidence[] = [
    {
      source_id: SRC_1,
      document_record_id: DOC_REC_1,
      document_version: 1,
      source_hash: HASH_DUPLICATE,
      document_status: 'RELEASED',
      quarantine_status: 'CLEAN',
      ...BASE_SCOPE,
    },
    {
      source_id: SRC_2,
      document_record_id: DOC_REC_2,
      document_version: 1,
      source_hash: HASH_DUPLICATE,
      document_status: 'VERIFIED',
      quarantine_status: 'CLEAN',
      ...BASE_SCOPE,
    },
    {
      source_id: SRC_3,
      document_record_id: DOC_REC_3,
      document_version: 1,
      source_hash: HASH_UNIQUE,
      document_status: 'RELEASED',
      quarantine_status: 'CLEAN',
      ...BASE_SCOPE,
    },
  ];

  let killSwitches: KillSwitchState = {
    global_stop: false,
    stopped_agents: [],
    stopped_stages: [],
    stopped_tools: [],
  };

  let syntheticConfig: SyntheticStagingPermissionConfig = {
    allow_a10_synthetic_staging_decisions: false,
    ...overrides?.synthetic,
  };

  const env: WorkforceEnvironment = {
    async verifyActor(token) {
      return actors.get(token) ?? null;
    },
    async loadCase(tenantId, scope) {
      if (caseRecord.tenant_id !== tenantId || caseRecord.tax_case_id !== scope.tax_case_id) {
        return null;
      }
      return caseRecord;
    },
    async isStaffAssigned(actor, c) {
      return Boolean(actor.assigned_case_ids?.includes(c.tax_case_id));
    },
    async loadEvidence(tenantId, _scope, sourceIds) {
      return evidence.filter(e => e.tenant_id === tenantId && sourceIds.includes(e.source_id));
    },
    async getKillSwitches() {
      return killSwitches;
    },
    getOcrProviderConfig() {
      return { configured: false, approved_provider_id: null, provider_version: null, lineage_signing_enabled: false };
    },
    getSyntheticStagingConfig() {
      return syntheticConfig;
    },
    isLlmGatewayConfigured() {
      return false;
    },
  };

  return {
    store,
    env,
    service: new A10DuplicateWorkflowService(env, store),
    actors,
    setCase: (next: WorkforceCaseRecord) => {
      caseRecord = next;
    },
    setEvidence: (next: AuthorizedDocumentEvidence[]) => {
      evidence = next;
    },
    setKillSwitches: (next: KillSwitchState) => {
      killSwitches = next;
    },
    setSynthetic: (next: SyntheticStagingPermissionConfig) => {
      syntheticConfig = next;
    },
  };
}

describe('A10 Duplicate/Fraud Indicator Agent — End-to-End Stage Three Pilot', () => {
  it('pins the original retry key and audit identity across asynchronous authorization', async () => {
    const h = createPilotHarness();
    const input = {
      request_id: 'original-request', idempotency_key: 'original-key',
      scope: { ...BASE_SCOPE }, evidence_source_ids: [SRC_1],
    };
    const pending = h.service.submitDuplicateCheckJob('tok_preparer', input);
    input.request_id = 'changed-request';
    input.idempotency_key = 'changed-key';
    input.evidence_source_ids[0] = SRC_2;
    input.scope.tax_year += 1;
    const { job } = await pending;
    expect(job).toMatchObject({
      tax_year: BASE_SCOPE.tax_year, evidence_source_ids: [SRC_1], idempotency_key: 'original-key',
      metadata_payload: { submission_request_fingerprint: sha256Json({
        tenant_id: BASE_SCOPE.tenant_id, request_id: 'original-request',
      }) },
    });
    const retry = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'retry-request', idempotency_key: 'original-key',
      scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    expect(retry.created).toBe(false);
    expect(retry.job.job_id).toBe(job.job_id);
  });

  it('runs the full Stage 3 workflow: submit -> idempotent repeat -> process -> inspect -> owner-gated decision', async () => {
    const h = createPilotHarness();

    // 1. Authorized evidence selection -> idempotent job submission
    const first = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'req-a10-1',
      scope: BASE_SCOPE,
      evidence_source_ids: [SRC_1, SRC_2, SRC_3],
    });
    expect(first.created).toBe(true);
    expect(first.job.status).toBe('QUEUED');
    expect(first.job.metadata_payload).toMatchObject({
      purpose: 'DOCUMENT_DUPLICATE_CHECK',
      evidence_count: 3,
    });

    // Repeated submission with identical evidence returns existing job (idempotent)
    const repeat = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'req-a10-2',
      scope: BASE_SCOPE,
      evidence_source_ids: [SRC_3, SRC_1, SRC_2],
    });
    expect(repeat.created).toBe(false);
    expect(repeat.job.job_id).toBe(first.job.job_id);
    expect(repeat.job.metadata_payload.submission_request_fingerprint).toBe(
      sha256Json({ tenant_id: BASE_SCOPE.tenant_id, request_id: "req-a10-1" }),
    );

    const custom = { request_id: 'req-custom', idempotency_key: 'custom-retry', scope: BASE_SCOPE };
    await h.service.submitDuplicateCheckJob('tok_preparer', { ...custom, evidence_source_ids: [SRC_1] });
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', {
      ...custom, evidence_source_ids: [SRC_2],
    })).rejects.toMatchObject({ code: 'WORKFORCE_IDEMPOTENCY_SCOPE_CONFLICT' });

    // 2. Worker processes job and produces bounded advisory without assessing fraud or mutating records
    const process = () => h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, first.job.job_id);
    const winner = process();
    const loser = process();
    await expect(loser).rejects.toMatchObject({ code: 'WORKFORCE_JOB_CLAIM_CONFLICT' });
    const processed = await winner;
    expect(processed.replayed).toBe(false);
    expect(h.store.advisories.size).toBe(1);
    expect(processed.job.status).toBe('COMPLETED');
    expect(processed.advisory.agent_id).toBe('A10');
    expect(processed.advisory.human_review_required).toBe(true);
    expect(processed.advisory.authoritative_mutation).toBe(false);
    expect(processed.advisory.external_submission_allowed).toBe(false);
    expect(processed.advisory.required_reviewer_role).toBe('PENDING_OWNER_APPROVAL');
    expect(processed.advisory.structured_data).toMatchObject({
      fraud_assessed: false,
      authoritative_mutation: false,
      document_deletion_performed: false,
      tax_record_altered: false,
      duplicate_group_count: 1,
      submission_request_fingerprint: first.job.metadata_payload.submission_request_fingerprint,
    });

    await expect(
      h.service.processDuplicateCheckJob('tok_unassigned', BASE_SCOPE.tenant_id, first.job.job_id),
    ).rejects.toMatchObject({ code: 'WORKFORCE_STAFF_ASSIGNMENT_REQUIRED' });
    await expect(
      h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, first.job.job_id),
    ).resolves.toEqual({ ...processed, replayed: true });

    const originalCase = await h.env.loadCase(BASE_SCOPE.tenant_id, BASE_SCOPE);
    h.setCase({ ...originalCase!, case_record_id: 'replacement_case_record' });
    await expect(
      h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, first.job.job_id),
    ).rejects.toMatchObject({ code: 'WORKFORCE_JOB_CASE_CHANGED' });
    expect(h.store.jobs.get(first.job.job_id)?.status).toBe('COMPLETED');
    h.setCase(originalCase!);

    // 3. Stage Three staff inspection confirms live production decision is blocked pending owner approval
    const inspectionsLive = await h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE);
    expect(inspectionsLive).toHaveLength(1);
    expect(inspectionsLive[0].stale_evidence).toBe(false);
    expect(inspectionsLive[0].live_decision_available).toBe(false);
    expect(inspectionsLive[0].live_decision_block_reason).toBe('A10_LIVE_DECISION_PENDING_OWNER_APPROVAL');

    // Live production decision fails closed with 503 pending owner approval
    await expect(
      h.service.recordDuplicateDecision('tok_reviewer', {
        request_id: 'req-dec-live',
        advisory_id: processed.advisory.advisory_id,
        scope: BASE_SCOPE,
        expected_evidence_fingerprint: processed.advisory.evidence_fingerprint,
        decision: 'ACKNOWLEDGE',
        rationale: 'Verified two identical W-2 uploads; keeping primary record only.',
      }),
    ).rejects.toMatchObject({
      code: 'A10_LIVE_DECISION_PENDING_OWNER_APPROVAL',
      status: 503,
    });

    // 4. Enable explicit synthetic staging permission and complete decision path
    h.setSynthetic({
      allow_a10_synthetic_staging_decisions: true,
      synthetic_reviewer_roles: ['reviewer', 'senior_reviewer'],
      approval_ticket_ref: 'STAGING-A10-TEST',
    });

    expect((await h.service.getCaseDuplicateAdvisories('tok_preparer', BASE_SCOPE))[0]).toMatchObject({
      live_decision_available: false,
      live_decision_block_reason: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED',
    });
    expect((await h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))[0]).toMatchObject({
      live_decision_available: true,
      live_decision_block_reason: null,
    });

    // Maker-checker blocks self-review by preparer who submitted job
    await expect(
      h.service.recordDuplicateDecision('tok_preparer', {
        request_id: 'req-dec-self',
        advisory_id: processed.advisory.advisory_id,
        scope: BASE_SCOPE,
        expected_evidence_fingerprint: processed.advisory.evidence_fingerprint,
        decision: 'ACKNOWLEDGE',
        rationale: 'Preparer attempting self-review must be denied.',
      }),
    ).rejects.toMatchObject({
      code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED',
      status: 403,
    });

    h.store.advisories.set(processed.advisory.advisory_id, { ...processed.advisory, evidence_pins: null as unknown as WorkforceAdvisoryOutput['evidence_pins'] });
    const loadEvidence = vi.spyOn(h.env, 'loadEvidence');
    await expect(h.service.recordDuplicateDecision('tok_reviewer', {
      request_id: 'decision-invalid-pins',
      advisory_id: processed.advisory.advisory_id,
      scope: BASE_SCOPE,
      expected_evidence_fingerprint: processed.advisory.evidence_fingerprint,
      decision: 'ACKNOWLEDGE',
      rationale: 'Independent reviewer checked the selected evidence.',
    })).rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH' });
    expect(loadEvidence).not.toHaveBeenCalled();
    expect(h.store.decisionsByAdvisory.size).toBe(0);
    const readDecisions = vi.spyOn(h.store, 'listAdvisoryDecisions');
    expect((await h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))[0]).toMatchObject({
      advisory: { evidence_pins: [] },
      decisions: [],
      live_decision_available: false,
      live_decision_block_reason: 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH',
    });
    expect(readDecisions).not.toHaveBeenCalled();
    const invalidPins = processed.advisory.evidence_pins.map(pin => ({ ...pin, document_version: 0 }));
    h.store.advisories.set(processed.advisory.advisory_id, {
      ...processed.advisory, evidence_pins: invalidPins, evidence_fingerprint: sha256Json(invalidPins),
    });
    expect((await h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))[0])
      .toMatchObject({ live_decision_block_reason: 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH' });
    h.store.advisories.set(processed.advisory.advisory_id, processed.advisory);

    const original = {
      request_id: 'review-snapshot', advisory_id: processed.advisory.advisory_id, scope: {...BASE_SCOPE},
      expected_evidence_fingerprint: processed.advisory.evidence_fingerprint,
      decision: 'ACKNOWLEDGE' as const, rationale: 'Reviewed the selected documents independently.',
    };
    const pendingReview = h.service.recordDuplicateDecision('tok_reviewer', original);
    original.rationale = 'Changed after the review was submitted.';
    await expect(pendingReview).resolves.toMatchObject({rationale: 'Reviewed the selected documents independently.'});
    h.store.decisionsByAdvisory.clear();

    for (const invalidReceipt of [
      { reviewer_uid: processed.advisory.requested_by },
      { bound_evidence_versions: undefined! },
      { recorded_at: 'invalid timestamp' },
      { recorded_at: '1999-12-31T23:59:59.000Z' },
    ]) {
      vi.spyOn(h.store, 'recordDecisionAtomic').mockImplementationOnce(async record => ({
        ...record, ...invalidReceipt,
      }));
      await expect(h.service.recordDuplicateDecision('tok_reviewer', {
        request_id: 'unconfirmed-review', advisory_id: processed.advisory.advisory_id, scope: BASE_SCOPE,
        expected_evidence_fingerprint: processed.advisory.evidence_fingerprint,
        decision: 'ACKNOWLEDGE', rationale: 'Independent reviewer checked the selected evidence.',
      })).rejects.toMatchObject({ code: 'WORKFORCE_DECISION_UNCONFIRMED', status: 503 });
    }

    const revokedReview = {
      request_id: 'decision-revoked-assignment',
      advisory_id: processed.advisory.advisory_id,
      scope: BASE_SCOPE,
      expected_evidence_fingerprint: processed.advisory.evidence_fingerprint,
      decision: 'ACKNOWLEDGE' as const,
      rationale: 'The reviewer assignment changed during this review.',
    };
    h.store.advisories.set(processed.advisory.advisory_id, {
      ...processed.advisory, permitted_decisions: ['ESCALATE'],
    });
    await expect(h.service.recordDuplicateDecision('tok_reviewer', revokedReview))
      .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', status: 409 });
    expect(h.store.decisionsByAdvisory.size).toBe(0);
    h.store.advisories.set(processed.advisory.advisory_id, processed.advisory);

    const staffAssignment = vi.spyOn(h.env, 'isStaffAssigned').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(h.service.recordDuplicateDecision('tok_reviewer', revokedReview))
      .rejects.toMatchObject({ code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 });
    expect(h.store.decisionsByAdvisory.size).toBe(0);
    staffAssignment.mockRestore();

    // Independent reviewer commits bound human decision
    const reviewRequest = {
      request_id: 'req-dec-1',
      advisory_id: processed.advisory.advisory_id,
      scope: BASE_SCOPE,
      expected_evidence_fingerprint: processed.advisory.evidence_fingerprint,
      decision: 'ACKNOWLEDGE' as const,
      rationale: 'Confirmed duplicate W-2 upload in Stage Three; marked duplicate for staff follow-up without deleting audit trail.',
    };
    const readEvidence = vi.spyOn(h.env, 'loadEvidence').mockRejectedValueOnce(new Error('Evidence storage unavailable'));
    await expect(h.service.recordDuplicateDecision('tok_reviewer', reviewRequest))
      .rejects.toMatchObject({ code: 'WORKFORCE_EVIDENCE_UNAVAILABLE', status: 503 });
    expect(h.store.decisionsByAdvisory.size).toBe(0);
    readEvidence.mockRestore();

    const saveReview = h.store.recordDecisionAtomic.bind(h.store);
    vi.spyOn(h.store, 'recordDecisionAtomic').mockImplementationOnce(async record => {
      await saveReview(record);
      throw new Error('Connection lost after decision commit');
    });
    // The answer was lost but the decision was saved: it is confirmed by reading it back, not written again.
    const confirmed = await h.service.recordDuplicateDecision('tok_reviewer', reviewRequest);
    expect(await h.service.recordDuplicateDecision('tok_reviewer', reviewRequest)).toEqual(confirmed);
    expect(h.store.decisionsByAdvisory.get(processed.advisory.advisory_id)).toHaveLength(1);
    const [savedReview] = await h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE);
    const historyEvidence = vi.spyOn(h.env, 'loadEvidence').mockRejectedValueOnce(new Error('Evidence storage unavailable'));
    await expect(h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))
      .resolves.toMatchObject([{
        // Without readable documents neither findings nor the reviewer's words are shown.
        decisions: [], advisory: { findings: [], evidence_pins: [] },
        stale_evidence: true,
        stale_reason: 'WORKFORCE_EVIDENCE_UNAVAILABLE',
        live_decision_available: false,
      }]);
    historyEvidence.mockRestore();
    const [decision] = savedReview.decisions;
    expect(decision.advisory_id).toBe(processed.advisory.advisory_id);
    expect(decision.bound_evidence_fingerprint).toBe(processed.advisory.evidence_fingerprint);
    expect(decision.reviewer_uid).toBe('staff_rev_1');
    expect(decision.synthetic_staging_gate_used).toBe(true);
    expect(decision.authoritative_mutation).toBe(false);

    h.store.advisories.set(processed.advisory.advisory_id, {
      ...processed.advisory, permitted_decisions: undefined!,
    });
    await expect(h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))
      .resolves.toMatchObject([{
        advisory: { permitted_decisions: [] },
        decisions: [], live_decision_available: false,
        live_decision_block_reason: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED',
      }]);
    h.store.advisories.set(processed.advisory.advisory_id, processed.advisory);

    const readHistory = vi.spyOn(h.store, 'listAdvisoryDecisions').mockResolvedValueOnce([
      decision,
      { ...decision, decision_id: 'unverified-history', synthetic_staging_gate_used: false },
    ]);
    await expect(h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))
      .resolves.toMatchObject([{
        decisions: [], live_decision_available: false,
        live_decision_block_reason: 'WORKFORCE_DECISION_BINDING_MISMATCH',
      }]);
    readHistory.mockResolvedValueOnce([{ ...decision, bound_evidence_versions: undefined! }]);
    await expect(h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))
      .resolves.toMatchObject([{
        decisions: [], live_decision_available: false,
        live_decision_block_reason: 'WORKFORCE_DECISION_BINDING_MISMATCH',
      }]);
    readHistory.mockRestore();

    // 5. Concurrent second decision conflicts atomically with 409
    await expect(
      h.service.recordDuplicateDecision('tok_reviewer', {
        request_id: 'req-dec-2',
        advisory_id: processed.advisory.advisory_id,
        scope: BASE_SCOPE,
        expected_evidence_fingerprint: processed.advisory.evidence_fingerprint,
        decision: 'ESCALATE',
        rationale: 'Second concurrent reviewer trying to overwrite existing human decision.',
      }),
    ).rejects.toMatchObject({
      code: 'CONCURRENT_DECISION_CONFLICT',
      status: 409,
    });
  });

  it('rejects revoked access, cross-tenant, unassigned staff, wrong stage, quarantined, unverified, superseded, and stale evidence', async () => {
    const h = createPilotHarness({
      synthetic: { allow_a10_synthetic_staging_decisions: true },
    });

    // Cross-tenant denied
    await expect(
      h.service.submitDuplicateCheckJob('tok_other_tenant', {
        request_id: 'req-x-tenant',
        scope: BASE_SCOPE,
        evidence_source_ids: [SRC_1, SRC_2],
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_CROSS_TENANT_DENIED', status: 403 });

    // Unassigned staff denied
    await expect(
      h.service.submitDuplicateCheckJob('tok_unassigned', {
        request_id: 'req-unassigned',
        scope: BASE_SCOPE,
        evidence_source_ids: [SRC_1, SRC_2],
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', status: 403 });

    // Wrong workflow stage denied (must be Stage 3)
    h.setCase({
      ...BASE_SCOPE,
      case_record_id: 'rec_case_100',
      engagement_id: 'eng_100',
      active_stage: 2,
      status: 'ACTIVE',
      preparer_uid: 'staff_prep_1',
      reviewer_uid: 'staff_rev_1',
      client_uid: 'client_100',
    });
    await expect(
      h.service.submitDuplicateCheckJob('tok_preparer', {
        request_id: 'req-wrong-stage',
        scope: BASE_SCOPE,
        evidence_source_ids: [SRC_1, SRC_2],
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_STAGE_MISMATCH', status: 403 });

    // Restore Stage 3 and test quarantined / draft / superseded documents
    h.setCase({
      ...BASE_SCOPE,
      case_record_id: 'rec_case_100',
      engagement_id: 'eng_100',
      active_stage: 3,
      status: 'ACTIVE',
      preparer_uid: 'staff_prep_1',
      reviewer_uid: 'staff_rev_1',
      client_uid: 'client_100',
    });

    h.setEvidence([
      {
        source_id: SRC_1,
        document_record_id: DOC_REC_1,
        document_version: 1,
        source_hash: HASH_DUPLICATE,
        document_status: 'RELEASED',
        quarantine_status: 'QUARANTINED',
        ...BASE_SCOPE,
      },
    ]);
    await expect(
      h.service.submitDuplicateCheckJob('tok_preparer', {
        request_id: 'req-quarantined',
        scope: BASE_SCOPE,
        evidence_source_ids: [SRC_1],
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_EVIDENCE_QUARANTINED', status: 403 });

    h.setEvidence([
      {
        source_id: SRC_1,
        document_record_id: DOC_REC_1,
        document_version: 1,
        source_hash: HASH_DUPLICATE,
        document_status: 'DRAFT',
        quarantine_status: 'CLEAN',
        ...BASE_SCOPE,
      },
    ]);
    await expect(
      h.service.submitDuplicateCheckJob('tok_preparer', {
        request_id: 'req-draft',
        scope: BASE_SCOPE,
        evidence_source_ids: [SRC_1],
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_EVIDENCE_NOT_RELEASED', status: 403 });

    h.setEvidence([
      {
        source_id: SRC_1,
        document_record_id: DOC_REC_1,
        document_version: 1,
        source_hash: HASH_DUPLICATE,
        document_status: 'SUPERSEDED',
        quarantine_status: 'CLEAN',
        ...BASE_SCOPE,
      },
    ]);
    await expect(
      h.service.submitDuplicateCheckJob('tok_preparer', {
        request_id: 'req-superseded',
        scope: BASE_SCOPE,
        evidence_source_ids: [SRC_1],
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_EVIDENCE_SUPERSEDED', status: 409 });

    // Restore clean evidence, submit + process, then mutate document version -> stale evidence conflict
    h.setEvidence([
      {
        source_id: SRC_1,
        document_record_id: DOC_REC_1,
        document_version: 1,
        source_hash: HASH_DUPLICATE,
        document_status: 'RELEASED',
        quarantine_status: 'CLEAN',
        ...BASE_SCOPE,
      },
      {
        source_id: SRC_2,
        document_record_id: DOC_REC_2,
        document_version: 1,
        source_hash: HASH_DUPLICATE,
        document_status: 'VERIFIED',
        quarantine_status: 'CLEAN',
        ...BASE_SCOPE,
      },
    ]);
    const submitted = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'req-stale-flow',
      scope: BASE_SCOPE,
      evidence_source_ids: [SRC_1, SRC_2],
    });
    const processed = await h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, submitted.job.job_id);

    // Mutate document version after advisory was created
    h.setEvidence([
      {
        source_id: SRC_1,
        document_record_id: DOC_REC_1,
        document_version: 2,
        source_hash: HASH_UNIQUE,
        document_status: 'RELEASED',
        quarantine_status: 'CLEAN',
        ...BASE_SCOPE,
      },
      {
        source_id: SRC_2,
        document_record_id: DOC_REC_2,
        document_version: 1,
        source_hash: HASH_DUPLICATE,
        document_status: 'VERIFIED',
        quarantine_status: 'CLEAN',
        ...BASE_SCOPE,
      },
    ]);

    await expect(
      h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, submitted.job.job_id),
    ).rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT' });
    expect(h.store.jobs.get(submitted.job.job_id)?.status).toBe('COMPLETED');

    const inspected = await h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE);
    expect(inspected[0].stale_evidence).toBe(true);
    expect(inspected[0]).toMatchObject({ stale_reason: 'STALE_EVIDENCE_CONFLICT', decisions: [], live_decision_available: false,
      advisory: { findings: [], evidence_pins: [], permitted_decisions: [] } });
    expect(JSON.stringify(inspected)).not.toContain(SRC_1);

    await expect(
      h.service.recordDuplicateDecision('tok_reviewer', {
        request_id: 'req-stale-dec',
        advisory_id: processed.advisory.advisory_id,
        scope: BASE_SCOPE,
        expected_evidence_fingerprint: processed.advisory.evidence_fingerprint,
        decision: 'ACKNOWLEDGE',
        rationale: 'Attempting to decide on stale evidence must be rejected.',
      }),
    ).rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT', status: 409 });

    // Revoked session denied immediately
    h.actors.set('tok_reviewer', {
      uid: 'staff_rev_1',
      tenant_id: 'tenant_destria',
      role: 'reviewer',
      status: 'active',
      assigned_case_ids: ['case_2025_100'],
      session_revoked: true,
    });
    await expect(
      h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE),
    ).rejects.toMatchObject({ code: 'WORKFORCE_SESSION_REVOKED', status: 401 });
  });

  it('retries an A10 submission in a fresh SQL transaction after a serialization conflict', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'sql-retry', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    let transactions = 0;
    const store = new SqlWorkforceStore({
      async transaction(work) {
        transactions++;
        if (transactions === 1) {
          throw Object.assign(new Error('serialization conflict'), { code: '40001' });
        }
        return work({
          async query<R>(sql: string, params?: unknown[]) {
            if (sql.includes('INSERT INTO ai_workforce_jobs')) {
              expect(sql).toContain('ON CONFLICT (tenant_id, agent_id, idempotency_key) DO NOTHING');
              return { rows: [] };
            }
            expect(params).toEqual([job.tenant_id, 'A10', job.idempotency_key]);
            return { rows: [job] as unknown as R[] };
          },
        });
      },
    });
    await expect(store.createOrGetJob(job)).resolves.toEqual({ job, created: false });
    expect(transactions).toBe(2);
  });

  it('refuses SQL completion when the returned job lacks an evidence selection', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'malformed-completion-row', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const { advisory } = await h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    const store = new SqlWorkforceStore({
      async transaction(work) {
        return work({
          async query<R>(sql: string) {
            const rows = sql.includes('UPDATE ai_workforce_jobs')
              ? [{ ...job, evidence_source_ids: null }]
              : [];
            return { rows: rows as R[] };
          },
        });
      },
    });
    await expect(store.completeJobWithAdvisory(advisory)).rejects.toMatchObject({
      code: 'WORKFORCE_JOB_EVIDENCE_BINDING_INVALID', status: 409,
    });
  });

  it('rejects the entire SQL completion transaction when the processing claim no longer matches', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'atomic-completion', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const { advisory } = await h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, job.job_id);
    let transactions = 0;
    const statements: string[] = [];
    const store = new SqlWorkforceStore({
      async transaction(work) {
        transactions++;
        return work({
          async query<R>(sql: string, params?: unknown[]) {
            statements.push(sql);
            if (sql.includes('UPDATE ai_workforce_jobs')) {
              expect(sql).toContain("status = 'PROCESSING'");
              expect(params?.slice(0, 4)).toEqual([job.tenant_id, job.job_id, advisory.advisory_id, 'A10']);
            }
            return { rows: [] as R[] };
          },
        });
      },
    });
    await expect(store.completeJobWithAdvisory(advisory)).rejects.toMatchObject({
      code: 'WORKFORCE_JOB_CLAIM_CONFLICT',
    });
    expect(transactions).toBe(1);
    expect(statements).toHaveLength(3);
    expect(statements[0]).toContain('INSERT INTO ai_workforce_advisories');
    expect(statements[1]).toContain('INSERT INTO taxguard_audit_log');
    expect(statements[2]).toContain('UPDATE ai_workforce_jobs');
  });

  it('rolls back a mismatched evidence advisory and commits the correctly bound completion in PostgreSQL', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'postgres-completion', scope: BASE_SCOPE, evidence_source_ids: [SRC_1, SRC_2],
    });
    const { advisory } = await h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, job.job_id);
    const pg = new PGlite();
    try {
      await pg.exec(readFileSync('supabase/migrations/20261122120000_ai_workforce_jobs_and_decisions.sql', 'utf8'));
      const core = readFileSync('supabase/migrations/20260928000000_taxguard_core_schema.sql', 'utf8');
      await pg.exec(core.match(/CREATE TABLE IF NOT EXISTS taxguard_audit_log \([\s\S]*?\n\);/)![0]);
      const audited = async () => (await pg.query<{ n: number }>('SELECT count(*)::int AS n FROM taxguard_audit_log')).rows[0].n;
      const store = new SqlWorkforceStore({
        transaction: work => pg.transaction(tx => work({ query: (sql, params) => tx.query(sql, params) })),
      });
      for (const status of ['STALE', 'FAILED', 'DENIED'] as const) {
        const terminalJob = { ...job, job_id: randomUUID(), idempotency_key: `terminal-${status}`, status };
        await store.createOrGetJob(terminalJob);
        await expect(store.updateJobStatus(terminalJob.tenant_id, terminalJob.job_id, 'PROCESSING'))
          .rejects.toMatchObject({ code: 'WORKFORCE_JOB_CLAIM_CONFLICT' });
        expect(await store.getJob(terminalJob.tenant_id, terminalJob.job_id)).toMatchObject({ status });
      }
      const retryJob = { ...job, job_id: randomUUID(), idempotency_key: 'retry-evidence-read' };
      await store.createOrGetJob(retryJob);
      const transition = (status: WorkforceJobStatus, patch?: { advisory_id?: string; error_code?: string }) =>
        store.updateJobStatus(retryJob.tenant_id, retryJob.job_id, status, patch);
      const claimId = randomUUID();
      await expect(store.updateJobStatus(retryJob.tenant_id, retryJob.job_id, 'PROCESSING', { claim_id: claimId }))
        .resolves.toMatchObject({ metadata_payload: { processing_claim: claimId } });
      expect((await store.getJob(retryJob.tenant_id, retryJob.job_id))?.metadata_payload.processing_claim).toBe(claimId);
      await expect(transition('QUEUED', { advisory_id: advisory.advisory_id })).rejects.toBeInstanceOf(WorkforceError);
      for (const status of ['QUEUED', 'STALE', 'FAILED', 'DENIED'] as const) {
        await expect(store.updateJobStatus(retryJob.tenant_id, retryJob.job_id, status, { claim_id: randomUUID() }))
          .rejects.toMatchObject({ code: 'WORKFORCE_JOB_CLAIM_CONFLICT' });
      }
      await expect(store.updateJobStatus(retryJob.tenant_id, retryJob.job_id, 'QUEUED', {
        claim_id: claimId, error_code: 'WORKFORCE_EVIDENCE_UNAVAILABLE',
      }))
        .resolves.toMatchObject({ status: 'QUEUED', advisory_id: null, error_code: 'WORKFORCE_EVIDENCE_UNAVAILABLE' });
      await expect(transition('PROCESSING'))
        .resolves.toMatchObject({ job_id: retryJob.job_id, status: 'PROCESSING', error_code: null });
      await store.createOrGetJob({ ...job, status: 'PROCESSING' });
      await expect(store.saveAdvisory({ ...advisory, required_reviewer_role: 'PREPARER' }))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', status: 409 });
      await expect(store.saveAdvisory({ ...advisory, permitted_decisions: [] }))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', status: 409 });
      await expect(store.saveAdvisory({ ...advisory, workflow_stage: 4 }))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH', status: 409 });
      await expect(store.saveAdvisory({ ...advisory, evidence_pins: [] }))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH', status: 409 });
      expect(await store.getAdvisory(job.tenant_id, advisory.advisory_id)).toBeNull();
      const duplicatedPins = [...advisory.evidence_pins, advisory.evidence_pins[0]];
      await expect(store.completeJobWithAdvisory({
        ...advisory, evidence_pins: duplicatedPins, evidence_fingerprint: sha256Json(duplicatedPins),
      })).rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH', status: 409 });
      await expect(store.completeJobWithAdvisory({ ...advisory, evidence_pins: [] }))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH' });
      await expect(store.completeJobWithAdvisory({ ...advisory, requested_by: 'different-maker' }))
        .rejects.toMatchObject({ code: 'WORKFORCE_JOB_CLAIM_CONFLICT' });
      expect(await store.getAdvisory(job.tenant_id, advisory.advisory_id)).toBeNull();
      expect(await store.getJob(job.tenant_id, job.job_id)).toMatchObject({ status: 'PROCESSING', advisory_id: null });

      await pg.query('UPDATE ai_workforce_jobs SET evidence_source_ids = $1::jsonb WHERE job_id = $2',
        [JSON.stringify([...job.evidence_source_ids].reverse()), job.job_id]);
      await expect(store.completeJobWithAdvisory(advisory))
        .rejects.toMatchObject({ code: 'WORKFORCE_JOB_EVIDENCE_BINDING_INVALID' });
      expect(await store.getAdvisory(job.tenant_id, advisory.advisory_id)).toBeNull();
      expect(await store.getJob(job.tenant_id, job.job_id)).toMatchObject({ status: 'PROCESSING', advisory_id: null });
      expect(await audited()).toBe(0);
      await pg.query('UPDATE ai_workforce_jobs SET evidence_source_ids = $1::jsonb WHERE job_id = $2',
        [JSON.stringify(job.evidence_source_ids), job.job_id]);

      const owner = randomUUID();
      await pg.query(`UPDATE ai_workforce_jobs SET metadata_payload = metadata_payload ||
        jsonb_build_object('processing_claim', $1::uuid) WHERE job_id = $2`, [owner, job.job_id]);
      for (const stale of [undefined, randomUUID()]) {
        await expect(store.completeJobWithAdvisory(advisory, stale))
          .rejects.toMatchObject({ code: 'WORKFORCE_JOB_CLAIM_CONFLICT' });
        expect(await store.getAdvisory(job.tenant_id, advisory.advisory_id)).toBeNull();
      }
      await expect(store.completeJobWithAdvisory(advisory, owner)).resolves.toMatchObject({
        status: 'COMPLETED', advisory_id: advisory.advisory_id,
      });
      expect(await store.getAdvisory(job.tenant_id, advisory.advisory_id)).toMatchObject({
        evidence_fingerprint: advisory.evidence_fingerprint,
      });

      await expect(store.updateJobStatus(job.tenant_id, job.job_id, 'FAILED', {
        error_code: 'WORKFORCE_PROCESSING_FAILED',
      })).rejects.toBeInstanceOf(WorkforceError);
      expect(await store.getJob(job.tenant_id, job.job_id)).toMatchObject({
        status: 'COMPLETED', advisory_id: advisory.advisory_id, error_code: null,
      });

      const durableService = new A10DuplicateWorkflowService(h.env, store);
      const replay = () => durableService.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
      await expect(replay()).resolves.toMatchObject({ replayed: true, advisory: { advisory_id: advisory.advisory_id } });
      await pg.query('UPDATE ai_workforce_advisories SET requested_by = $1 WHERE advisory_id = $2',
        ['different-maker', advisory.advisory_id]);
      await expect(replay()).rejects.toMatchObject({ code: 'WORKFORCE_PROCESSING_FAILED', status: 503 });
      await pg.query('UPDATE ai_workforce_advisories SET requested_by = $1 WHERE advisory_id = $2',
        [job.requested_by, advisory.advisory_id]);

      h.setSynthetic({ allow_a10_synthetic_staging_decisions: true });
      const decision = await h.service.recordDuplicateDecision('tok_reviewer', {
        request_id: 'postgres-decision',
        advisory_id: advisory.advisory_id,
        scope: BASE_SCOPE,
        expected_evidence_fingerprint: advisory.evidence_fingerprint,
        decision: 'ACKNOWLEDGE',
        rationale: 'The independent reviewer checked the synthetic evidence.',
      });
      await pg.query('UPDATE ai_workforce_advisories SET workflow_stage = 4 WHERE advisory_id = $1',
        [advisory.advisory_id]);
      await expect(store.recordDecisionAtomic(decision))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_NOT_FOUND', status: 404 });
      expect(await store.listAdvisoryDecisions(job.tenant_id, advisory.advisory_id)).toEqual([]);
      await pg.query('UPDATE ai_workforce_advisories SET workflow_stage = 3 WHERE advisory_id = $1',
        [advisory.advisory_id]);
      await expect(store.recordDecisionAtomic({ ...decision, tax_year: decision.tax_year + 1 }))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_NOT_FOUND' });
      await expect(store.recordDecisionAtomic({ ...decision, bound_evidence_versions: undefined! }))
        .rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
      await expect(store.recordDecisionAtomic({ ...decision, bound_evidence_versions: [] }))
        .rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT' });
      await expect(store.recordDecisionAtomic({ ...decision, reviewer_uid: job.requested_by }))
        .rejects.toMatchObject({ code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED' });
      await pg.query(
        'UPDATE ai_workforce_advisories SET permitted_decisions = $1::jsonb WHERE advisory_id = $2',
        [JSON.stringify(['ESCALATE']), advisory.advisory_id],
      );
      await expect(store.recordDecisionAtomic(decision))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', status: 409 });
      await pg.query(
        'UPDATE ai_workforce_advisories SET permitted_decisions = $1::jsonb WHERE advisory_id = $2',
        [JSON.stringify(['ACKNOWLEDGE', 'INVALID']), advisory.advisory_id],
      );
      await expect(store.recordDecisionAtomic(decision))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', status: 409 });
      await pg.query(
        'UPDATE ai_workforce_advisories SET permitted_decisions = $1::jsonb WHERE advisory_id = $2',
        [JSON.stringify(advisory.permitted_decisions), advisory.advisory_id],
      );
      expect(await store.listAdvisoryDecisions(job.tenant_id, advisory.advisory_id)).toEqual([]);
      await expect(store.recordDecisionAtomic({ ...decision, synthetic_staging_gate_used: false }))
        .rejects.toMatchObject({ code: 'A10_LIVE_DECISION_PENDING_OWNER_APPROVAL', status: 503 });
      expect(await store.listAdvisoryDecisions(job.tenant_id, advisory.advisory_id)).toEqual([]);
      await pg.query('UPDATE ai_workforce_advisories SET required_reviewer_role = $1 WHERE advisory_id = $2',
        ['PREPARER', advisory.advisory_id]);
      await expect(store.recordDecisionAtomic(decision))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', status: 409 });
      expect(await store.listAdvisoryDecisions(job.tenant_id, advisory.advisory_id)).toEqual([]);
      await pg.query('UPDATE ai_workforce_advisories SET required_reviewer_role = $1 WHERE advisory_id = $2',
        [advisory.required_reviewer_role, advisory.advisory_id]);
      // Simulate a policy change between inspection and acquiring the decision lock.
      await expect(store.saveAdvisory({ ...advisory, requested_by: ' ' }))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
      await pg.query('UPDATE ai_workforce_advisories SET output_audience = $1 WHERE advisory_id = $2',
        ['CLIENT', advisory.advisory_id]);
      expect(await store.getAdvisory(job.tenant_id, advisory.advisory_id)).toBeNull();
      expect(await store.listCaseAdvisories(job.tenant_id, BASE_SCOPE.tax_case_id))
        .not.toContainEqual(expect.objectContaining({ advisory_id: advisory.advisory_id }));
      await expect(store.recordDecisionAtomic(decision))
        .rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_NOT_FOUND', status: 404 });
      expect(await store.listAdvisoryDecisions(job.tenant_id, advisory.advisory_id)).toEqual([]);
      await pg.query('UPDATE ai_workforce_advisories SET output_audience = $1 WHERE advisory_id = $2',
        [advisory.output_audience, advisory.advisory_id]);
      const committed = await store.recordDecisionAtomic(decision);
      expect(await store.listAdvisoryDecisions(decision.tenant_id, decision.advisory_id))
        .toEqual([committed]);
      expect(await store.listAdvisoryDecisions(job.tenant_id, advisory.advisory_id)).toEqual([decision]);
      await expect(durableService.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))
        .resolves.toMatchObject([{ decisions: [decision] }]);
      await pg.query('UPDATE ai_workforce_decisions SET synthetic_staging_gate_used = false WHERE decision_id = $1',
        [decision.decision_id]);
      await expect(durableService.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))
        .resolves.toMatchObject([{
          decisions: [], live_decision_available: false,
          live_decision_block_reason: 'WORKFORCE_DECISION_BINDING_MISMATCH',
        }]);
    } finally {
      await pg.close();
    }
  }, 20_000);

  it('refuses to publish an advisory when staff assignment is revoked during processing', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'revoked-processing', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    vi.spyOn(h.env, 'isStaffAssigned').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 });
    expect(h.store.advisories.size).toBe(0);
    expect(await h.store.getJob(job.tenant_id, job.job_id)).toMatchObject({ status: 'DENIED' });
  });

  it('withholds completed A10 results when assignment is revoked during replay', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'revoked-replay', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const process = () => h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, job.job_id);
    await process();
    vi.spyOn(h.env, 'isStaffAssigned').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(process()).rejects.toMatchObject({ code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 });
    expect(await h.store.getJob(job.tenant_id, job.job_id)).toMatchObject({ status: 'COMPLETED' });
    expect(h.store.advisories.size).toBe(1);
  });

  it('withholds the A10 case advisory list when access changes during inspection', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'revoked-inspection', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    await h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, job.job_id);
    vi.spyOn(h.env, 'isStaffAssigned').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    await expect(h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))
      .rejects.toMatchObject({ code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 });
  });

  it('marks queued A10 evidence as stale when the selected document is superseded', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'superseded-after-queue', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const evidence = await h.env.loadEvidence(BASE_SCOPE.tenant_id, BASE_SCOPE, [SRC_1]);
    h.setEvidence(evidence.map(row => ({ ...row, document_status: 'SUPERSEDED' })));
    await expect(h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'WORKFORCE_EVIDENCE_SUPERSEDED', status: 409 });
    expect(await h.store.getJob(job.tenant_id, job.job_id)).toMatchObject({
      status: 'STALE', error_code: 'WORKFORCE_EVIDENCE_SUPERSEDED',
    });
    const claim = vi.spyOn(h.store, 'updateJobStatus');
    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    expect(claim).not.toHaveBeenCalled();
    expect(h.store.advisories.size).toBe(0);
  });

  it('refuses to queue an A10 job when the staff assignment changes during evidence loading', async () => {
    const h = createPilotHarness();
    vi.spyOn(h.env, 'isStaffAssigned').mockResolvedValueOnce(true).mockResolvedValueOnce(false);
    const createJob = vi.spyOn(h.store, 'createOrGetJob');
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'revoked-submission', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    })).rejects.toMatchObject({ code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 });
    expect(createJob).not.toHaveBeenCalled();
  });

  it('rejects blank request IDs and empty evidence selections before resolving the actor', async () => {
    const h = createPilotHarness();
    const verifyActor = vi.spyOn(h.env, 'verifyActor');
    const input = { scope: BASE_SCOPE, request_id: 'submission', evidence_source_ids: [SRC_1] };
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', { ...input, request_id: '  ' }))
      .rejects.toMatchObject({ code: 'WORKFORCE_INVALID_REQUEST_ID', status: 400 });
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', { ...input, evidence_source_ids: [] }))
      .rejects.toMatchObject({ status: 400 });
    expect(verifyActor).not.toHaveBeenCalled();
  });

  it('rejects case variants of the same UUID as duplicate evidence before authorization', async () => {
    const h = createPilotHarness();
    const verifyActor = vi.spyOn(h.env, 'verifyActor');
    const id = 'abcdef00-0000-4000-8000-000000000001';
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'duplicate-uuid', scope: BASE_SCOPE, evidence_source_ids: [id, id.toUpperCase()],
    })).rejects.toMatchObject({ code: 'WORKFORCE_DUPLICATE_EVIDENCE_IDS', status: 400 });
    expect(verifyActor).not.toHaveBeenCalled();
  });

  it.each([undefined, 'explicit-retry'])('refuses a second assigned actor replaying the same A10 key: %s', async idempotency_key => {
    const h = createPilotHarness();
    const input = { request_id: 'maker-bound', scope: BASE_SCOPE, evidence_source_ids: [SRC_1], idempotency_key };
    const first = await h.service.submitDuplicateCheckJob('tok_preparer', input);
    await expect(h.service.submitDuplicateCheckJob('tok_reviewer', input))
      .rejects.toMatchObject({ code: 'WORKFORCE_IDEMPOTENCY_SCOPE_CONFLICT', status: 409 });
    expect(h.store.jobs.size).toBe(1);
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', input))
      .resolves.toMatchObject({ created: false, job: first.job });
  });

  it('withholds idempotent submissions whose durable evidence selection differs', async () => {
    const h = createPilotHarness();
    const input = { request_id: 'selection-retry', scope: BASE_SCOPE, evidence_source_ids: [SRC_1] };
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', input);
    const createOrGetJob = vi.spyOn(h.store, 'createOrGetJob');
    for (const invalidFields of [
      { evidence_source_ids: [SRC_2] },
      { evidence_source_ids: undefined! },
      { metadata_payload: undefined! },
      { metadata_payload: { ...job.metadata_payload, submission_request_fingerprint: 'invalid' } },
      { metadata_payload: { ...job.metadata_payload, evidence_count: 2 } },
      { metadata_payload: { ...job.metadata_payload, purpose: 'OTHER' } },
      { idempotency_key: 'different-job-key' },
      { job_id: 'invalid-job-id' },
    ]) {
      createOrGetJob.mockResolvedValueOnce({ job: { ...job, ...invalidFields }, created: false });
      await expect(h.service.submitDuplicateCheckJob('tok_preparer', input))
        .rejects.toMatchObject({ code: 'WORKFORCE_IDEMPOTENCY_SCOPE_CONFLICT', status: 409 });
    }
  });

  it.each(['incorrect receipt', 'lost response'])('preserves a completed job after a %s', async outcome => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'completion-receipt', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const update = vi.spyOn(h.store, 'updateJobStatus');
    const complete = h.store.completeJobWithAdvisory.bind(h.store);
    vi.spyOn(h.store, 'completeJobWithAdvisory').mockImplementationOnce(async (advisory, claimId) => {
      const completed = await complete(advisory, claimId);
      if (outcome === 'lost response') throw new Error('Connection lost after commit');
      return { ...completed, advisory_id: SRC_2 };
    });

    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .resolves.toMatchObject({ replayed: true, job: { status: 'COMPLETED' } });
    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .resolves.toMatchObject({ replayed: true, job: { status: 'COMPLETED' } });
    expect(update.mock.calls.map(([, , status]) => status)).toEqual(['PROCESSING', 'COMPLETED']);
    expect(h.store.advisories.size).toBe(1);
  });

  it('requeues the same A10 job when evidence storage fails before saving', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'processing-evidence-outage', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    vi.spyOn(h.env, 'loadEvidence').mockRejectedValueOnce(new Error('Evidence storage unavailable'));
    const process = () => h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);

    await expect(process()).rejects.toMatchObject({ code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
    expect(h.store.jobs.get(job.job_id)).toMatchObject({ status: 'QUEUED', error_code: 'WORKFORCE_EVIDENCE_UNAVAILABLE' });
    expect(h.store.advisories.size).toBe(0);
    await expect(process()).resolves.toMatchObject({ job: { job_id: job.job_id, status: 'COMPLETED' } });
    expect(h.store.advisories.size).toBe(1);
  });

  it.each(['advisory', 'evidence'] as const)('replays completed A10 work after a transient %s read failure', async source => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'completion-read-unavailable', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const process = () => h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    const saved = await process();
    const read = source === 'advisory' ? vi.spyOn(h.store, 'getAdvisory') : vi.spyOn(h.env, 'loadEvidence');
    read.mockRejectedValueOnce(new Error('Storage unavailable'));
    const update = vi.spyOn(h.store, 'updateJobStatus');

    await expect(process()).rejects.toMatchObject({ code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
    await expect(process()).resolves.toEqual({ ...saved, replayed: true });
    expect(update).not.toHaveBeenCalled();
  });

  it.each([
    { duplicate_group_count: 0 },
    { duplicate_groups: [{ source_hash: 'a'.repeat(64), document_record_ids: [] }] },
    { fraud_assessed: true },
  ])('rejects altered duplicate output despite unchanged evidence pins %j', async change => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'report-integrity', scope: BASE_SCOPE, evidence_source_ids: [SRC_1, SRC_2],
    });
    const { advisory } = await h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    expect(advisory.structured_data.duplicate_group_count).toBe(1);
    h.store.advisories.set(advisory.advisory_id, {
      ...advisory, structured_data: { ...advisory.structured_data, ...change },
    });
    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'WORKFORCE_PROCESSING_FAILED' });
    await expect(h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))
      .resolves.toMatchObject([{ live_decision_available: false, stale_evidence: true }]);
    const save = vi.spyOn(h.store, 'recordDecisionAtomic');
    await expect(h.service.recordDuplicateDecision('tok_reviewer', {
      request_id: 'invalid-report', scope: BASE_SCOPE, advisory_id: advisory.advisory_id,
      expected_evidence_fingerprint: advisory.evidence_fingerprint,
      decision: 'ACKNOWLEDGE', rationale: 'Independent review of duplicate report.',
    })).rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH' });
    expect(save).not.toHaveBeenCalled();
  });

  it('keeps valid A10 history readable alongside malformed advisory rows', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'history-scope', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const { advisory } = await h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    vi.spyOn(h.store, 'listCaseAdvisories').mockResolvedValueOnce([
      { ...advisory, scope: undefined! },
      { ...advisory, advisory_id: 'invalid-id' },
      advisory,
    ]);
    const readDecisions = vi.spyOn(h.store, 'listAdvisoryDecisions');
    const rows = await h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE);
    expect(rows.map(row => row.advisory.advisory_id)).toEqual([advisory.advisory_id]);
    expect(readDecisions).toHaveBeenCalledExactlyOnceWith(job.tenant_id, advisory.advisory_id);
  });

  it.each([
    { permitted_decisions: ['ACKNOWLEDGE', 'INVALID' as never] as const },
    { required_reviewer_role: 'PREPARER' as const },
  ])('blocks A10 review in history and on direct submission for invalid saved policy %j', async invalidPolicy => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'invalid-review-options', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const { advisory } = await h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    h.store.advisories.set(advisory.advisory_id, {
      ...advisory, ...invalidPolicy,
    });
    await expect(h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE))
      .resolves.toMatchObject([{ live_decision_available: false, live_decision_block_reason: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', advisory: { permitted_decisions: [] } }]);
    const saveDecision = vi.spyOn(h.store, 'recordDecisionAtomic');
    await expect(h.service.recordDuplicateDecision('tok_reviewer', {
      request_id: 'review-invalid-options', advisory_id: advisory.advisory_id, scope: BASE_SCOPE,
      expected_evidence_fingerprint: advisory.evidence_fingerprint,
      decision: 'ACKNOWLEDGE', rationale: 'Independent reviewer checked the selected evidence.',
    })).rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED', status: 409 });
    expect(saveDecision).not.toHaveBeenCalled();
  });

  it('refuses review when the store returns a different advisory in the same case', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'review-target', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const { advisory } = await h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    vi.spyOn(h.store, 'getAdvisory').mockResolvedValueOnce({ ...advisory, advisory_id: SRC_2 });
    const saveDecision = vi.spyOn(h.store, 'recordDecisionAtomic');
    await expect(h.service.recordDuplicateDecision('tok_reviewer', {
      request_id: 'review-wrong-target', advisory_id: advisory.advisory_id, scope: BASE_SCOPE,
      expected_evidence_fingerprint: advisory.evidence_fingerprint,
      decision: 'ACKNOWLEDGE', rationale: 'Independent reviewer checked the selected evidence.',
    })).rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_NOT_FOUND', status: 404 });
    expect(saveDecision).not.toHaveBeenCalled();
  });

  it.each(['FAILED', 'DENIED'] as const)('refuses to reclaim an A10 job in %s state', async status => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'terminal-job', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    h.store.jobs.set(job.job_id, { ...job, status });
    const update = vi.spyOn(h.store, 'updateJobStatus');

    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'A10_JOB_TERMINAL', status: 409 });
    expect(update).not.toHaveBeenCalled();
  });

  it('recovers the same queued A10 job after its submission response is lost', async () => {
    const h = createPilotHarness();
    const input = { request_id: 'lost-submit', scope: BASE_SCOPE, evidence_source_ids: [SRC_1] };
    const saveJob = h.store.createOrGetJob.bind(h.store);
    vi.spyOn(h.store, 'createOrGetJob').mockImplementationOnce(async job => {
      await saveJob(job);
      throw new Error('Connection lost after submission committed');
    });

    await expect(h.service.submitDuplicateCheckJob('tok_preparer', input))
      .rejects.toMatchObject({ code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
    const [saved] = h.store.jobs.values();
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', input))
      .resolves.toMatchObject({ created: false, job: { job_id: saved.job_id, status: 'QUEUED' } });
    expect(h.store.jobs.size).toBe(1);
  });

  it.each([
    { job_id: randomUUID() },
    { status: 'PROCESSING' as const },
    { advisory_id: randomUUID() },
    { error_code: 'UNEXPECTED_ERROR' },
  ])('rejects an inconsistent new job receipt and recovers on retry %j', async patch => {
    const h = createPilotHarness();
    const input = { request_id: 'receipt-retry', scope: BASE_SCOPE, evidence_source_ids: [SRC_1] };
    const save = h.store.createOrGetJob.bind(h.store);
    vi.spyOn(h.store, 'createOrGetJob').mockImplementationOnce(async job => {
      const receipt = await save(job);
      return { ...receipt, job: { ...receipt.job, ...patch } };
    });
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', input))
      .rejects.toMatchObject({ code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
    const [saved] = h.store.jobs.values();
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', input))
      .resolves.toMatchObject({ created: false, job: { job_id: saved.job_id, status: 'QUEUED' } });
    expect(h.store.jobs.size).toBe(1);
  });

  it('withholds contradictory retry receipts before reading an advisory', async () => {
    const h = createPilotHarness();
    const input = { request_id: 'state-retry', scope: BASE_SCOPE, evidence_source_ids: [SRC_1] };
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', input);
    const processJob = () => h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    const { job: completed } = await processJob();
    const read = vi.spyOn(h.store, 'getAdvisory');
    const unavailable = { code: 'A10_PROCESSING_UNCONFIRMED', status: 503 };
    for (const patch of [{ advisory_id: null }, { advisory_id: 'invalid' }, { error_code: 'FAILED' }]) {
      h.store.jobs.set(job.job_id, { ...completed, ...patch });
      await expect(h.service.submitDuplicateCheckJob('tok_preparer', input)).rejects.toMatchObject(unavailable);
      await expect(processJob()).rejects.toMatchObject(unavailable);
    }
    h.store.jobs.set(job.job_id, { ...completed, status: 'QUEUED' });
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', input)).rejects.toMatchObject(unavailable);
    expect(read).not.toHaveBeenCalled();
    h.store.jobs.set(job.job_id, completed);
    await expect(processJob()).resolves.toMatchObject({ replayed: true });
  });

  // A changed result shows nothing and cannot be judged; the other results of the case stay readable.
  const WITHHELD = { stale_evidence: true, live_decision_available: false, decisions: [], advisory: { findings: [], evidence_pins: [], structured_data: {}, permitted_decisions: [] } };

  it.each(['summary', 'finding', 'action'])('rejects altered A10 reviewer text (%s)', async field => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'review-text', scope: BASE_SCOPE, evidence_source_ids: [SRC_1, SRC_2],
    });
    const replay = () => h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    const { advisory } = await replay();
    h.store.advisories.set(advisory.advisory_id, {
      ...advisory,
      summary: field === 'summary' ? 'Incorrect summary' : advisory.summary,
      findings: advisory.findings.map(f => ({
        ...f,
        summary: field === 'finding' ? 'Incorrect finding' : f.summary,
        recommended_human_action: field === 'action' ? 'Skip review' : f.recommended_human_action,
      })),
    });
    const failure = { code: 'WORKFORCE_PROCESSING_FAILED', status: 503 };
    await expect(replay()).rejects.toMatchObject(failure);
    expect(await h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE)).toMatchObject([WITHHELD]);
    h.store.advisories.set(advisory.advisory_id, advisory);
    await expect(replay()).resolves.toMatchObject({ replayed: true });
  });

  it('withholds altered duplicate counts on replay, case read and reviewer submission', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'count-integrity', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const replay = () => h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    const { advisory } = await replay();
    h.store.advisories.set(advisory.advisory_id, {
      ...advisory, structured_data: { ...advisory.structured_data, duplicate_group_count: 1 },
    });
    const save = vi.spyOn(h.store, 'recordDecisionAtomic');
    const failure = { code: 'WORKFORCE_PROCESSING_FAILED', status: 503 };
    await expect(replay()).rejects.toMatchObject(failure);
    expect(await h.service.getCaseDuplicateAdvisories('tok_reviewer', BASE_SCOPE)).toMatchObject([WITHHELD]);
    await expect(h.service.recordDuplicateDecision('tok_reviewer', {
      request_id: 'count-review', scope: BASE_SCOPE, advisory_id: advisory.advisory_id,
      expected_evidence_fingerprint: advisory.evidence_fingerprint,
      decision: 'ACKNOWLEDGE', rationale: 'Independent review of the selected records.',
    })).rejects.toMatchObject({ code: 'WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH', status: 409 });
    expect(save).not.toHaveBeenCalled();
  });

  it('withholds completed replays with an inconsistent submission fingerprint', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'replay-correlation', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const { advisory } = await h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    h.store.advisories.set(advisory.advisory_id, {
      ...advisory, structured_data: { ...advisory.structured_data, submission_request_fingerprint: 'a'.repeat(64) },
    });
    const loadEvidence = vi.spyOn(h.env, 'loadEvidence');
    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'WORKFORCE_PROCESSING_FAILED', status: 503 });
    expect(loadEvidence).not.toHaveBeenCalled();
  });

  it('withholds completed replays when the stored job selection differs from the advisory pins', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'completed-selection-retry', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const completed = await h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    const loadEvidence = vi.spyOn(h.env, 'loadEvidence');
    const getJob = vi.spyOn(h.store, 'getJob');
    for (const invalidFields of [
      { evidence_source_ids: [SRC_1, SRC_2] },
      { evidence_source_ids: undefined! },
      { metadata_payload: undefined! },
    ]) {
      getJob.mockResolvedValueOnce({ ...completed.job, ...invalidFields });
      await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
        .rejects.toMatchObject({ code: 'WORKFORCE_PROCESSING_FAILED', status: 503 });
    }
    expect(loadEvidence).not.toHaveBeenCalled();
    expect(h.store.jobs.get(job.job_id)?.status).toBe('COMPLETED');
    expect(h.store.advisories.size).toBe(1);
  });

  it.each([{ metadata_payload: {} }, { metadata_payload: undefined! }])(
    'refuses to process a job without its original evidence fingerprint (%j)', async ({ metadata_payload }) => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'missing-job-fingerprint', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    vi.spyOn(h.store, 'getJob').mockResolvedValueOnce({ ...job, metadata_payload });
    const loadEvidence = vi.spyOn(h.env, 'loadEvidence');
    await expect(h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'WORKFORCE_JOB_EVIDENCE_BINDING_INVALID', status: 409 });
    expect(loadEvidence).not.toHaveBeenCalled();
    expect(h.store.advisories.size).toBe(0);
    expect(await h.store.getJob(job.tenant_id, job.job_id)).toMatchObject({ status: 'QUEUED' });
  });

  it('does not process or reclaim an unmarked legacy claim after losing acknowledgement', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'lost-claim', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const update = h.store.updateJobStatus.bind(h.store);
    vi.spyOn(h.store, 'updateJobStatus').mockImplementationOnce(async (...args) => {
      await update(args[0], args[1], args[2]);
      throw new Error('Connection lost after processing claim');
    });
    const process = () => h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    const loadEvidence = vi.spyOn(h.env, 'loadEvidence');
    await expect(process()).rejects.toMatchObject({ code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
    await expect(process()).rejects.toMatchObject({ code: 'WORKFORCE_JOB_CLAIM_CONFLICT', status: 409 });
    expect(loadEvidence).not.toHaveBeenCalled();
    expect(h.store.advisories.size).toBe(0);
  });

  it.each([true, false])('recovers a lost processing receipt only for its own claim (owned=%s)', async owned => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'lost-processing-receipt', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const write = h.store.updateJobStatus.bind(h.store);
    const update = vi.spyOn(h.store, 'updateJobStatus').mockImplementationOnce(async (tenant, id, status, patch) => {
      await write(tenant, id, status, owned ? patch : { claim_id: randomUUID() });
      throw new Error('Response lost after commit');
    });
    const result = h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    if (owned) {
      await expect(result).resolves.toMatchObject({ job: { status: 'COMPLETED' }, replayed: false });
      expect(h.store.advisories.size).toBe(1);
    } else {
      await expect(result).rejects.toMatchObject({ code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
      expect(h.store.advisories.size).toBe(0);
      expect(h.store.jobs.get(job.job_id)?.status).toBe('PROCESSING');
    }
    expect(update.mock.calls.filter(call => call[2] === 'PROCESSING')).toHaveLength(1);
  });

  it('rechecks assignment before loading evidence on recovered claims', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'lost-processing-revoked', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const load = vi.spyOn(h.env, 'loadEvidence');
    const write = h.store.updateJobStatus.bind(h.store);
    vi.spyOn(h.store, 'updateJobStatus').mockImplementationOnce(async (...args) => {
      await write(...args);
      vi.spyOn(h.env, 'isStaffAssigned').mockResolvedValue(false);
      throw new Error('Lost receipt');
    });
    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 });
    expect(load).not.toHaveBeenCalled();
    expect(h.store.advisories.size).toBe(0);
  });

  it('retries the atomic A10 claim once when a transport error leaves the job queued', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'claim-transport-queued', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const update = vi.spyOn(h.store, 'updateJobStatus').mockRejectedValueOnce(new Error('Claim did not commit'));

    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .resolves.toMatchObject({ replayed: false, job: { job_id: job.job_id, status: 'COMPLETED' } });
    expect(update.mock.calls.map(([, , status]) => status)).toEqual(['PROCESSING', 'PROCESSING', 'COMPLETED']);
    expect(h.store.advisories.size).toBe(1);
  });

  it('does not retry a queued A10 claim if the readback changed the evidence selection', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'claim-readback-evidence-changed', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    vi.spyOn(h.store, 'getJob').mockResolvedValueOnce(job)
      .mockResolvedValueOnce({ ...job, evidence_source_ids: [SRC_2] });
    const update = vi.spyOn(h.store, 'updateJobStatus').mockRejectedValueOnce(new Error('Claim response interrupted'));

    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
    expect(update).toHaveBeenCalledTimes(1);
    expect(h.store.advisories.size).toBe(0);
  });

  it.each(['contested', 'interrupted'])('returns the saved A10 result after a %s claim', async outcome => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'claim-race', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const completed = await h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    vi.spyOn(h.store, 'getJob').mockResolvedValueOnce(job);
    if (outcome === 'interrupted') {
      vi.spyOn(h.store, 'updateJobStatus').mockRejectedValueOnce(new Error('Claim response lost'));
    }

    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .resolves.toEqual({ ...completed, replayed: true });
    expect(h.store.advisories.size).toBe(1);
  });

  it.each([
    ['STALE', 'STALE_EVIDENCE_CONFLICT'],
    ['FAILED', 'A10_JOB_TERMINAL'],
    ['DENIED', 'A10_JOB_TERMINAL'],
  ] as const)('reports the persisted %s state after a contested claim', async (status, code) => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'claim-terminal-race', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    h.store.jobs.set(job.job_id, { ...job, status });
    vi.spyOn(h.store, 'getJob').mockResolvedValueOnce(job);
    vi.spyOn(h.store, 'updateJobStatus').mockRejectedValueOnce(new WorkforceError('WORKFORCE_JOB_CLAIM_CONFLICT', 409));

    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .rejects.toMatchObject({ code, status: 409 });
    expect(h.store.jobs.get(job.job_id)?.status).toBe(status);
  });

  it.each([
    { tax_case_id: 'different-case' },
    { evidence_source_ids: [SRC_2] },
    { metadata_payload: { evidence_fingerprint: '0'.repeat(64) } },
  ])('does not load evidence when the processing claim receipt differs: %j', async changes => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'claim-scope', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    vi.spyOn(h.store, 'updateJobStatus').mockResolvedValueOnce({
      ...job, status: 'PROCESSING', ...changes,
    });
    const loadEvidence = vi.spyOn(h.env, 'loadEvidence');
    await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
      .rejects.toMatchObject({ code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
    expect(loadEvidence).not.toHaveBeenCalled();
    expect(h.store.advisories.size).toBe(0);
  });

  it('rejects an inconsistent durable job before loading the case or claiming it', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'job-scope-validation', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    const loadCase = vi.spyOn(h.env, 'loadCase');
    const claim = vi.spyOn(h.store, 'updateJobStatus');
    const getJob = vi.spyOn(h.store, 'getJob');

    for (const inconsistent of [
      { ...job, job_id: SRC_2 },
      { ...job, tenant_id: 'other-tenant' },
      { ...job, workflow_stage: 4 },
    ]) {
      getJob.mockResolvedValueOnce(inconsistent);
      await expect(h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id))
        .rejects.toMatchObject({ code: 'WORKFORCE_JOB_NOT_FOUND', status: 404 });
    }
    expect(loadCase).not.toHaveBeenCalled();
    expect(claim).not.toHaveBeenCalled();
  });

  it('rejects malformed processing IDs without querying the job store', async () => {
    const h = createPilotHarness();
    const getJob = vi.spyOn(h.store, 'getJob');
    await expect(h.service.processDuplicateCheckJob('tok_preparer', BASE_SCOPE.tenant_id, 'invalid-job'))
      .rejects.toMatchObject({ code: 'WORKFORCE_INVALID_JOB_ID', status: 400 });
    await expect(h.service.processDuplicateCheckJob('tok_preparer', 'other-tenant', 'invalid-job'))
      .rejects.toMatchObject({ code: 'WORKFORCE_CROSS_TENANT_DENIED', status: 403 });
    expect(getJob).not.toHaveBeenCalled();
  });

  it('rejects malformed decision identifiers before resolving an actor or advisory', async () => {
    const h = createPilotHarness();
    const verifyActor = vi.spyOn(h.env, 'verifyActor');
    const valid = {
      request_id: 'decision-validation',
      advisory_id: SRC_1,
      expected_evidence_fingerprint: 'a'.repeat(64),
      scope: BASE_SCOPE,
      decision: 'ACKNOWLEDGE' as const,
      rationale: 'Independent review of synthetic duplicate evidence.',
    };
    for (const invalid of [
      { request_id: ' ' }, { request_id: 'x'.repeat(129) },
      { advisory_id: 'invalid-uuid' }, { expected_evidence_fingerprint: 'invalid-digest' },
      { rationale: 'x'.repeat(2001) }, { rationale: '   too short   ' },
    ]) {
      await expect(h.service.recordDuplicateDecision('tok_reviewer', { ...valid, ...invalid }))
        .rejects.toMatchObject({ code: 'WORKFORCE_INVALID_DECISION_REQUEST', status: 400 });
    }
    expect(verifyActor).not.toHaveBeenCalled();
  });

  it('rejects completed replays after the live evidence identity becomes ambiguous or changes', async () => {
    const h = createPilotHarness();
    const { job } = await h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'evidence-identity-replay', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    });
    await h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    const [row] = await h.env.loadEvidence(job.tenant_id, BASE_SCOPE, [SRC_1]);
    const loadEvidence = vi.spyOn(h.env, 'loadEvidence');
    const replay = () => h.service.processDuplicateCheckJob('tok_preparer', job.tenant_id, job.job_id);
    loadEvidence.mockResolvedValueOnce([row, row]);
    await expect(replay()).rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT' });
    loadEvidence.mockResolvedValueOnce([{ ...row, document_record_id: DOC_REC_2 }]);
    await expect(replay()).rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT' });
  });

  it('refuses to queue a source resolved to multiple evidence rows', async () => {
    const h = createPilotHarness();
    const [row] = await h.env.loadEvidence(BASE_SCOPE.tenant_id, BASE_SCOPE, [SRC_1]);
    vi.spyOn(h.env, 'loadEvidence').mockResolvedValueOnce([row, { ...row, document_version: 2 }]);
    const createJob = vi.spyOn(h.store, 'createOrGetJob');
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'ambiguous-source', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    })).rejects.toMatchObject({ code: 'WORKFORCE_EVIDENCE_METADATA_INVALID', status: 400 });
    expect(createJob).not.toHaveBeenCalled();
  });

  it('refuses to queue evidence with an empty durable document identity', async () => {
    const h = createPilotHarness();
    const evidence = await h.env.loadEvidence(BASE_SCOPE.tenant_id, BASE_SCOPE, [SRC_1]);
    h.setEvidence(evidence.map(row => ({ ...row, document_record_id: ' ' })));
    const createJob = vi.spyOn(h.store, 'createOrGetJob');
    await expect(h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'invalid-document-identity', scope: BASE_SCOPE, evidence_source_ids: [SRC_1],
    })).rejects.toMatchObject({ code: 'WORKFORCE_EVIDENCE_METADATA_INVALID', status: 400 });
    expect(createJob).not.toHaveBeenCalled();
  });

  it('rejects malformed and duplicate evidence selections before querying the evidence provider', async () => {
    const h = createPilotHarness();
    const loadEvidence = vi.spyOn(h.env, 'loadEvidence');
    const submit = (evidence_source_ids: string[]) => h.service.submitDuplicateCheckJob('tok_preparer', {
      request_id: 'invalid-evidence', scope: BASE_SCOPE, evidence_source_ids,
    });
    await expect(submit(['not-a-uuid'])).rejects.toMatchObject({ code: 'WORKFORCE_INVALID_EVIDENCE_ID' });
    await expect(submit([SRC_1, SRC_1])).rejects.toMatchObject({ code: 'WORKFORCE_DUPLICATE_EVIDENCE_IDS' });
    expect(loadEvidence).not.toHaveBeenCalled();
  });

  it('SqlWorkforceStore issues parameterized queries with FOR UPDATE locking for atomic decision recording', async () => {
    const pins = [{
      source_id: SRC_1, document_record_id: SRC_1, document_version: 1, source_hash: 'a'.repeat(64),
    }];
    const executedSql: { text: string; params: readonly unknown[] }[] = [];
    let pinsMatch = true;
    let serializationFailures = 0;
    let alreadyDecided = false;
    const store = new SqlWorkforceStore({
      async transaction<T>(fn: (sql: { query: <R>(text: string, params?: readonly unknown[]) => Promise<{ rows: R[] }> }) => Promise<T>) {
        if (serializationFailures > 0) {
          serializationFailures--;
          throw Object.assign(new Error('serialization failure'), { code: '40001' });
        }
        return fn({
          async query<R>(text: string, params: readonly unknown[] = []) {
            executedSql.push({ text, params });
            if (text.includes('FOR UPDATE')) {
              expect(text).toContain("AND (agent_id <> 'A10' OR workflow_stage = 3)");
              return { rows: [{ advisory_created_at: '2026-01-01T00:00:00Z', requested_by: 'staff_prep_1', evidence_fingerprint: sha256Json(pins), pins_match: pinsMatch, decision_permitted: true, required_reviewer_role: 'PENDING_OWNER_APPROVAL', permitted_decisions: ['ACKNOWLEDGE'] }] as unknown as R[] };
            }
            if (text.includes('INSERT INTO ai_workforce_decisions') && !alreadyDecided) {
              return { rows: [{ ...record }] as unknown as R[] };
            }
            return { rows: [] as R[] };
          },
        });
      },
    });

    const record: WorkforceHumanDecisionRecord = {
      decision_id: 'dec-1',
      advisory_id: 'adv-1',
      tenant_id: 'tenant_destria',
      client_id: 'client_100',
      tax_case_id: 'case_2025_100',
      tax_year: 2025,
      agent_id: 'A10',
      bound_evidence_fingerprint: sha256Json(pins),
      bound_evidence_versions: pins,
      reviewer_uid: 'staff_rev_1',
      reviewer_role: 'reviewer',
      decision: 'ACKNOWLEDGE',
      rationale: 'SQL transactional lock verification rationale.',
      synthetic_staging_gate_used: true,
      authoritative_mutation: false,
      recorded_at: new Date().toISOString(),
    };

    await expect(store.recordDecisionAtomic({ ...record, bound_evidence_fingerprint: 'wrong-digest' }))
      .rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    await expect(store.recordDecisionAtomic({
      ...record, bound_evidence_versions: [], bound_evidence_fingerprint: sha256Json([]),
    })).rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    const oversizedPins = Array.from({ length: 11 }, (_, index) => ({
      ...pins[0], source_id: `source-${index}`,
    }));
    await expect(store.recordDecisionAtomic({
      ...record, bound_evidence_versions: oversizedPins, bound_evidence_fingerprint: sha256Json(oversizedPins),
    })).rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    const duplicatePins = [...pins, ...pins];
    await expect(store.recordDecisionAtomic({
      ...record, bound_evidence_versions: duplicatePins, bound_evidence_fingerprint: sha256Json(duplicatePins),
    })).rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT', status: 409 });
    expect(executedSql).toHaveLength(0);
    await store.recordDecisionAtomic(record);
    expect(executedSql.some(q => q.text.includes('FOR UPDATE') && q.params[0] === 'tenant_destria')).toBe(true);
    const insert = executedSql.find(q => q.text.includes('INSERT INTO ai_workforce_decisions'));
    expect(insert?.text).toContain('RETURNING decision_id, advisory_id, tenant_id');
    expect(executedSql[0].params).toEqual(['tenant_destria', 'adv-1', 'client_100', 'case_2025_100', 2025, 'A10', JSON.stringify(pins), 'ACKNOWLEDGE']);

    serializationFailures = 1;
    alreadyDecided = true;
    await expect(store.recordDecisionAtomic(record)).rejects.toMatchObject({ code: 'CONCURRENT_DECISION_CONFLICT' });
    expect(serializationFailures).toBe(0);

    serializationFailures = 4;
    await expect(store.recordDecisionAtomic(record)).rejects.toMatchObject({ code: 'WORKFORCE_DECISION_UNCONFIRMED', status: 503 });
    expect(serializationFailures).toBe(1);
    serializationFailures = 0;

    pinsMatch = false;
    executedSql.length = 0;
    await expect(store.recordDecisionAtomic(record)).rejects.toMatchObject({ code: 'STALE_EVIDENCE_CONFLICT' });
    expect(executedSql).toHaveLength(1);
  });
});
