/**
 * Isolated harness for per-agent AI workforce validation (Master Recovery 7.9, Phase 06).
 * Synthetic tenants, staff and evidence only; no network, database or provider access.
 * Drives the production WorkforceDispatcher (the one mounted at /api/ai-workforce).
 */
import { WorkforceDispatcher } from '../../server/ai/workforce/WorkforceDispatcher';
import {
  WorkforceError,
  type AuthorizedDocumentEvidence,
  type KillSwitchState,
  type WorkforceActor,
  type WorkforceAgentSpec,
  type WorkforceAdvisoryOutput,
  type WorkforceCaseRecord,
  type WorkforceEnvironment,
  type WorkforceHumanDecisionRecord,
  type WorkforceJobRecord,
  type WorkforceJobStatus,
  type WorkforceStaffRole,
  type WorkforceStore,
} from '../../server/ai/workforce/contracts';
import type { AgentId, AICaseScope } from '../../ai/types';

export const DOC_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
export const DOC_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

export const SCOPE: AICaseScope = {
  tenant_id: 'tenant_synthetic_a',
  client_id: 'client_synthetic_1',
  tax_case_id: 'case_synthetic_2025_1',
  tax_year: 2025,
};

export const ALL_STAFF_ROLES: readonly WorkforceStaffRole[] = [
  'accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea',
  'operations', 'practice_manager', 'compliance', 'admin', 'super_admin',
];

export const PREPARER_UID = 'synthetic_preparer';
export const REVIEWER_UID = 'synthetic_reviewer';

/** Minimal valid domain payloads (same fixtures as aiWorkforceBatches.test.ts). */
export const PAYLOAD_BY_AGENT: Partial<Record<AgentId, Record<string, unknown>>> = {
  A13: { bank_ending_balance_cents: 500000, ledger_ending_balance_cents: 500000 },
  A14: { lines: [
    { account_code: '1010-Cash', debit_cents: 150000, credit_cents: 0, source_id: DOC_1 },
    { account_code: '4000-Revenue', debit_cents: 0, credit_cents: 150000, source_id: DOC_1 },
  ] },
  A15: { total_assets_cents: 1000000, total_liabilities_cents: 400000, total_equity_cents: 600000, total_revenue_cents: 800000, total_expenses_cents: 500000 },
  A16: { book_net_income_cents: 300000, business_meals_cents: 20000,
    adjustment_evidence: { book_net_income_cents: [DOC_1], business_meals_cents: [DOC_1] } },
  A17: { tax_issue: 'Ordinary business expense deductibility', authority_citations: ['IRC § 162(a)'] },
  A18: { filing_status: 'SINGLE', gross_income_cents: 9500000 },
  A20: { entity_type: 'S_CORP', owner_count: 2 },
  A24: { cost_basis_cents: 1000000, recovery_period_years: 5 },
  A25: { form_941_total_wages_cents: 25000000, form_w3_total_wages_cents: 25000000 },
  A27: { baseline_tax_cents: 2200000, scenario_tax_cents: 1950000 },
  A28: { computed_total_tax_cents: 1800000, total_payments_and_credits_cents: 1900000, reported_refund_cents: 100000 },
  A38: { included_forms: ['FORM_1040', 'SCHEDULE_B'] },
  A40: { rejection_code: 'IND-031-04' },
  A41: { notice_code: 'CP2000', notice_date: '2026-04-01' },
  A42: { original_tax_cents: 1500000, corrected_tax_cents: 1620000, amendment_reason: 'Late-received corrected 1099-B brokerage statement' },
  A43: { topic: 'Missing 1099-INT statement', requested_items: ['2025 Form 1099-INT'] },
  A44: { preferred_slots_iso: ['2026-05-01T14:00:00Z'], meeting_purpose: 'Tax Review Consultation' },
  A45: { task_title: 'Verify Schedule K-1 basis carryforward' },
  A47: { line_items: [{ description: 'Form 1040 Preparation', amount_cents: 75000 }] },
  A48: { invoice_total_cents: 75000, payments_received_cents: 75000 },
  // These agents refuse an empty input, so that a missing count can never read as "nothing found".
  A32: { exceptions: [{ code: 'W2_VARIANCE', severity: 'HIGH' }] },
  A34: { workpapers_complete: true, unresolved_diagnostics: 0 },
  A35: { second_level_review_signed: true, critical_diagnostics: 0, reconciliations_tied: true, citations_verified: true, open_exceptions: 0 },
  A51: { audit_event_count: 12, events_missing_correlation: 0, unlinked_decision_count: 0 },
  A52: { skipped_stage_gates: 0 },
  A53: { unencrypted_export_attempts: 0 },
  A54: { auth_denials_24h: 3 },
  A55: { orphaned_assignments: 0 },
  A56: { active_kill_switches: 0, unapproved_model_attempts: 0, budget_breaches: 0 },
  A57: { claims: [{ claim_id: 'claim-1', text: 'Synthetic wages agree with the source document' }] },
  A60: { cases_by_stage: { intake: 3, review: 1 } },
};

/** Records every store call so tests can prove no write happens other than the advisory/decision. */
export class RecordingWorkforceStore implements WorkforceStore {
  readonly advisories = new Map<string, WorkforceAdvisoryOutput>();
  readonly decisions = new Map<string, WorkforceHumanDecisionRecord[]>();
  readonly jobs = new Map<string, WorkforceJobRecord>();
  readonly calls: string[] = [];

  async createOrGetJob(job: Omit<WorkforceJobRecord, 'created_at' | 'updated_at'>) {
    this.calls.push('createOrGetJob');
    const key = `${job.tenant_id}:${job.agent_id}:${job.idempotency_key}`; // mirrors UNIQUE (tenant_id, agent_id, idempotency_key)
    const existing = this.jobs.get(key);
    if (existing) return { job: existing, created: false };
    const now = new Date().toISOString();
    const created = { ...job, created_at: now, updated_at: now };
    this.jobs.set(key, created);
    return { job: created, created: true };
  }
  async getJob(tenantId: string, jobId: string) {
    this.calls.push('getJob');
    return [...this.jobs.values()].find(j => j.tenant_id === tenantId && j.job_id === jobId) ?? null;
  }
  async updateJobStatus(tenantId: string, jobId: string, status: WorkforceJobStatus, patch?: { advisory_id?: string | null; error_code?: string | null; claim_id?: string }) {
    this.calls.push('updateJobStatus');
    for (const [key, job] of this.jobs) {
      if (job.tenant_id === tenantId && job.job_id === jobId) {
        // As in the database: a running job names its claim, and every other state removes it.
        const { processing_claim: _ended, ...metadata } = job.metadata_payload;
        const metadata_payload = status === 'PROCESSING' && patch?.claim_id ? { ...metadata, processing_claim: patch.claim_id } : metadata;
        const next = { ...job, metadata_payload, status, advisory_id: patch?.advisory_id ?? job.advisory_id, error_code: patch?.error_code ?? job.error_code, updated_at: new Date().toISOString() };
        this.jobs.set(key, next);
        return next;
      }
    }
    throw new WorkforceError('WORKFORCE_JOB_NOT_FOUND', 404);
  }
  async completeJobWithAdvisory(advisory: WorkforceAdvisoryOutput) {
    // Together or not at all, as in the database: a failed save leaves the job as it was.
    await this.saveAdvisory(advisory);
    return this.updateJobStatus(advisory.scope.tenant_id, advisory.job_id!, 'COMPLETED', { advisory_id: advisory.advisory_id, error_code: null });
  }

  async saveAdvisory(advisory: WorkforceAdvisoryOutput) {
    this.calls.push('saveAdvisory');
    this.advisories.set(advisory.advisory_id, advisory);
    return advisory;
  }
  async getAdvisory(tenantId: string, advisoryId: string) {
    this.calls.push('getAdvisory');
    const adv = this.advisories.get(advisoryId);
    return adv && adv.scope.tenant_id === tenantId ? adv : null;
  }
  async listCaseAdvisories(tenantId: string, taxCaseId: string, agentId?: AgentId) {
    this.calls.push('listCaseAdvisories');
    return [...this.advisories.values()].filter(a => a.scope.tenant_id === tenantId && a.scope.tax_case_id === taxCaseId && (!agentId || a.agent_id === agentId));
  }
  async recordDecisionAtomic(decision: WorkforceHumanDecisionRecord) {
    this.calls.push('recordDecisionAtomic');
    if ((this.decisions.get(decision.advisory_id) ?? []).length > 0) throw new WorkforceError('CONCURRENT_DECISION_CONFLICT', 409);
    this.decisions.set(decision.advisory_id, [decision]);
    return decision;
  }
  async listAdvisoryDecisions(tenantId: string, advisoryId: string) {
    this.calls.push('listAdvisoryDecisions');
    return (this.decisions.get(advisoryId) ?? []).filter(d => d.tenant_id === tenantId);
  }
}

export interface HarnessOverrides {
  killSwitches?: KillSwitchState;
  providerFailure?: 'killSwitches' | 'case' | 'evidence';
  gatewayConfigured?: boolean;
}

export function createPerAgentHarness(spec: WorkforceAgentSpec, overrides: HarnessOverrides = {}) {
  const store = new RecordingWorkforceStore();
  const stage = spec.workflow_stages[0] ?? 1;
  let evidence: AuthorizedDocumentEvidence[] = [
    { source_id: DOC_1, document_record_id: 'aaaaaaaa-1111-4aaa-8aaa-aaaaaaaaaaaa', document_version: 1, source_hash: '1'.repeat(64), document_status: 'RELEASED', quarantine_status: 'CLEAN', ...SCOPE },
    { source_id: DOC_2, document_record_id: 'bbbbbbbb-2222-4bbb-8bbb-bbbbbbbbbbbb', document_version: 1, source_hash: '2'.repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN', ...SCOPE },
  ];
  let killSwitches: KillSwitchState = overrides.killSwitches ?? { global_stop: false, stopped_agents: [], stopped_stages: [], stopped_tools: [] };

  const execRole = spec.allowed_roles[0] ?? 'cpa';
  const unauthorizedRole = ALL_STAFF_ROLES.find(r => !spec.allowed_roles.includes(r)) ?? null;
  // Review support and quality control may be run only by somebody other than the preparer,
  // so for these two the person who runs the agent is the assigned reviewer of the case.
  const runByReviewer = spec.agent_id === 'A34' || spec.agent_id === 'A35';
  // A11 is decided by the assigned preparer (its definition: PREPARER), so another assigned person runs it.
  const decidedByPreparer = spec.agent_id === 'A11';
  const casePreparer = decidedByPreparer ? REVIEWER_UID : runByReviewer ? 'synthetic_case_preparer' : PREPARER_UID;
  // Only the assigned reviewer may run A34, only the assigned reviewer may decide on it, and never the person who ran it.
  // So another reviewer must be assigned first (gap R34): reassignReviewer() does what the practice would do.
  let caseReviewer = decidedByPreparer ? 'synthetic_case_reviewer' : runByReviewer ? PREPARER_UID : REVIEWER_UID;
  const assigned = [SCOPE.tax_case_id];
  const actors: Record<string, WorkforceActor> = {
    executor: { uid: PREPARER_UID, tenant_id: SCOPE.tenant_id, role: execRole, status: 'active', assigned_case_ids: assigned },
    second_executor: { uid: 'synthetic_second_staff', tenant_id: SCOPE.tenant_id, role: execRole, status: 'active', assigned_case_ids: assigned },
    reviewer: { uid: REVIEWER_UID, tenant_id: SCOPE.tenant_id, role: 'cpa', status: 'active', assigned_case_ids: assigned },
    unassigned: { uid: 'synthetic_unassigned', tenant_id: SCOPE.tenant_id, role: execRole, status: 'active', assigned_case_ids: [] },
    other_tenant: { uid: 'synthetic_foreign', tenant_id: 'tenant_synthetic_b', role: execRole, status: 'active', assigned_case_ids: assigned },
    suspended: { uid: 'synthetic_suspended', tenant_id: SCOPE.tenant_id, role: execRole, status: 'suspended', assigned_case_ids: assigned },
    ...(unauthorizedRole ? { unauthorized: { uid: 'synthetic_unauthorized', tenant_id: SCOPE.tenant_id, role: unauthorizedRole, status: 'active' as const, assigned_case_ids: assigned } } : {}),
  };

  const unavailable = () => { throw new Error('SYNTHETIC_PROVIDER_UNAVAILABLE'); };
  const env: WorkforceEnvironment = {
    async verifyActor(token) { return actors[token] ?? null; },
    async loadCase(tenantId, scope): Promise<WorkforceCaseRecord | null> {
      if (overrides.providerFailure === 'case') unavailable();
      if (tenantId !== SCOPE.tenant_id || scope.tax_case_id !== SCOPE.tax_case_id) return null;
      return { ...SCOPE, case_record_id: 'case_rec_synthetic', engagement_id: 'eng_synthetic', active_stage: stage, status: 'ACTIVE', preparer_uid: casePreparer, reviewer_uid: caseReviewer, client_uid: SCOPE.client_id };
    },
    async isStaffAssigned(actor, c) { return Boolean(actor.assigned_case_ids?.includes(c.tax_case_id)); },
    async loadEvidence(tenantId, _scope, sourceIds) {
      if (overrides.providerFailure === 'evidence') unavailable();
      return evidence.filter(e => e.tenant_id === tenantId && sourceIds.includes(e.source_id));
    },
    async getKillSwitches() {
      if (overrides.providerFailure === 'killSwitches') unavailable();
      return killSwitches;
    },
    getOcrProviderConfig() { return { configured: false, approved_provider_id: null, provider_version: null, lineage_signing_enabled: false }; },
    getSyntheticStagingConfig() { return { allow_a10_synthetic_staging_decisions: true, synthetic_reviewer_roles: ['cpa', 'reviewer'] }; },
    isLlmGatewayConfigured() { return overrides.gatewayConfigured ?? false; },
  };

  const input = (patch: Partial<Parameters<WorkforceDispatcher['executeAgent']>[1]> = {}) => ({
    request_id: `req-${spec.agent_id}`,
    agent_id: spec.agent_id,
    scope: SCOPE,
    workflow_stage: stage,
    evidence_source_ids: spec.requires_evidence || spec.agent_id === 'A14' || spec.agent_id === 'A16' ? [DOC_1, DOC_2] : [],
    payload: PAYLOAD_BY_AGENT[spec.agent_id] ?? {},
    ...patch,
  });

  return {
    env,
    dispatcher: new WorkforceDispatcher(env, store),
    store,
    stage,
    unauthorizedRole,
    input,
    setKillSwitches: (ks: KillSwitchState) => { killSwitches = ks; },
    reassignReviewer: () => { caseReviewer = REVIEWER_UID; },
    reviseEvidence: (sourceId: string) => {
      evidence = evidence.map(e => e.source_id === sourceId ? { ...e, document_version: e.document_version + 1, source_hash: '3'.repeat(64) } : e);
    },
  };
}
