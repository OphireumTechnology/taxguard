/**
 * Durable client workflow authority (Master Recovery 23.3.1, phase 02).
 *
 * Replaces the process-local LiveWorkflowRepository for the client portal with reads of the canonical PostgreSQL
 * authorities: taxguard_engagements, taxguard_tax_years, taxguard_cases and taxguard_stage_states, through the
 * service-role-only RPCs taxguard_portal_engagements and taxguard_portal_case_stages (proposal 20261019230000). The
 * database confirms the active membership, client ownership and tenant for every call; this layer adds nothing to
 * what the database answers.
 *
 * What it deliberately does NOT do:
 *   * create engagements, tax years or cases: canonical case creation (taxguard_case_create) needs a staffed
 *     engagement year and a practice manager or the assigned preparer, so a client without a case is reported as
 *     AWAITING_PRACTICE_INITIALIZATION instead of having records manufactured for them;
 *   * complete or unlock stages: stage advancement is taxguard_case_advance, run by staff against server gates;
 *   * write audit from the application: every canonical RPC writes taxguard_audit_log in the same transaction.
 * Eligibility is derived only from the stage states the database returns. A stage the database does not report to
 * clients is never shown as available.
 */

export type DurableRpcClient = {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
};

export class DurableWorkflowError extends Error {
  constructor(public readonly code: string, public readonly status: number) { super(code); }
}

export type DurableStageStatus = 'LOCKED' | 'NOT_STARTED' | 'IN_PROGRESS' | 'COMPLETED';
export interface DurableStage { stage: number; status: DurableStageStatus; completedAt: string | null }
export interface DurableWorkflowScope { tenantId: string; clientId: string; actorUid: string; taxYear: number }

export type DurableWorkflowState =
  | { state: 'NO_ENGAGEMENT_FOR_YEAR'; clientId: string; taxYear: number; availableTaxYears: number[] }
  | { state: 'AWAITING_PRACTICE_INITIALIZATION'; clientId: string; taxYear: number; engagementId: string; engagementStatus: string }
  | {
      state: 'ACTIVE'; clientId: string; taxYear: number; engagementId: string; caseStatus: string; activeStage: number;
      revision: string; stages: DurableStage[]; eligibleStage: number | null; completedStages: number[];
      evidence: Record<string, number>; updatedAt: string | null;
    };

// The statuses the canonical case RPCs write (LOCKED, IN_PROGRESS, COMPLETED) and the core-schema default.
const STAGE_STATUSES: readonly string[] = ['LOCKED', 'NOT_STARTED', 'IN_PROGRESS', 'COMPLETED'];
const ACCESS_DENIED = new Set(['DOCUMENT_ACCESS_DENIED', 'PRACTICE_ACCESS_DENIED']);
const NOT_FOUND = new Set(['DOCUMENT_NOT_FOUND', 'DOCUMENT_INPUT_INVALID', 'PORTAL_ENGAGEMENT_NOT_FOUND', 'PORTAL_INPUT_INVALID', 'CLIENT_NOT_FOUND']);

function assertScope(scope: DurableWorkflowScope) {
  const id = /^[A-Za-z0-9_-]{1,128}$/;
  if (!id.test(scope.tenantId) || !/^[A-Za-z0-9_-]{1,64}$/.test(scope.clientId) || !id.test(scope.actorUid)
      || !Number.isInteger(scope.taxYear) || scope.taxYear < 2000 || scope.taxYear > 2100) {
    throw new DurableWorkflowError('WORKFLOW_INPUT_INVALID', 400);
  }
}

export class DurableLiveWorkflowRepository {
  constructor(private readonly client: DurableRpcClient) {}

  private async call(name: string, args: Record<string, unknown>): Promise<unknown> {
    let response;
    try { response = await this.client.rpc(name, args); } catch { throw new DurableWorkflowError('WORKFLOW_STORE_UNAVAILABLE', 503); }
    if (response?.error) {
      const message = response.error.code === 'P0001' ? String(response.error.message ?? '') : '';
      if (ACCESS_DENIED.has(message)) throw new DurableWorkflowError('WORKFLOW_ACCESS_DENIED', 403);
      if (NOT_FOUND.has(message)) throw new DurableWorkflowError('WORKFLOW_NOT_FOUND', 404);
      // A missing function (PGRST202 / 42883) or any other failure: the canonical authority is not available.
      throw new DurableWorkflowError('WORKFLOW_STORE_UNAVAILABLE', 503);
    }
    return response?.data;
  }

  /** The client's canonical workflow for one tax year, read from PostgreSQL. Never creates records. */
  async getWorkflow(scope: DurableWorkflowScope): Promise<DurableWorkflowState> {
    assertScope(scope);
    const base = { p_tenant: scope.tenantId, p_client: scope.clientId, p_actor: scope.actorUid };
    const rows = await this.call('taxguard_portal_engagements', base);
    if (!Array.isArray(rows)) throw new DurableWorkflowError('WORKFLOW_STORE_UNAVAILABLE', 503);
    const years = rows.filter((r: any) => r && typeof r.engagementId === 'string' && Number.isInteger(r.taxYear));
    const forYear = years.filter((r: any) => r.taxYear === scope.taxYear);
    if (forYear.length === 0) {
      return { state: 'NO_ENGAGEMENT_FOR_YEAR', clientId: scope.clientId, taxYear: scope.taxYear,
        availableTaxYears: [...new Set(years.map((r: any) => r.taxYear as number))].sort((a, b) => b - a) };
    }
    // Prefer the engagement year that already has a case; the database orders by most recent engagement first.
    const chosen: any = forYear.find((r: any) => r.caseStatus) ?? forYear[0];
    const detail: any = await this.call('taxguard_portal_case_stages', { ...base, p_engagement: chosen.engagementId, p_year: scope.taxYear });
    if (!detail || detail.engagementId !== chosen.engagementId || detail.taxYear !== scope.taxYear || typeof detail.caseExists !== 'boolean') {
      throw new DurableWorkflowError('WORKFLOW_STORE_UNAVAILABLE', 503);
    }
    if (!detail.caseExists) {
      return { state: 'AWAITING_PRACTICE_INITIALIZATION', clientId: scope.clientId, taxYear: scope.taxYear,
        engagementId: chosen.engagementId, engagementStatus: String(chosen.engagementStatus ?? '') };
    }
    const stages: DurableStage[] = [];
    for (const s of Array.isArray(detail.stages) ? detail.stages : []) {
      if (!Number.isInteger(s?.stage) || s.stage < 1 || s.stage > 18 || !STAGE_STATUSES.includes(s.status)) {
        throw new DurableWorkflowError('WORKFLOW_STORE_UNAVAILABLE', 503);
      }
      stages.push({ stage: s.stage, status: s.status, completedAt: typeof s.completedAt === 'string' ? s.completedAt : null });
    }
    const activeStage = Number(detail.activeStage);
    if (!Number.isInteger(activeStage) || activeStage < 1 || activeStage > 18) throw new DurableWorkflowError('WORKFLOW_STORE_UNAVAILABLE', 503);
    const active = stages.find(s => s.stage === activeStage);
    // Only the case's active stage, when the database reports it IN_PROGRESS on an ACTIVE case, is open to work.
    const eligibleStage = detail.caseStatus === 'ACTIVE' && active?.status === 'IN_PROGRESS' ? activeStage : null;
    const evidence: Record<string, number> = {};
    for (const [k, v] of Object.entries(detail.evidence ?? {})) if (Number.isSafeInteger(v)) evidence[k] = v as number;
    const updatedAt = typeof detail.updatedAt === 'string' ? detail.updatedAt : null;
    return {
      state: 'ACTIVE', clientId: scope.clientId, taxYear: scope.taxYear, engagementId: chosen.engagementId,
      caseStatus: String(detail.caseStatus), activeStage, revision: `${activeStage}:${updatedAt ?? ''}`, stages, eligibleStage,
      completedStages: stages.filter(s => s.status === 'COMPLETED').map(s => s.stage), evidence, updatedAt,
    };
  }

  /** Clients never complete stages; staff advance them through taxguard_case_advance and its server gates. */
  async completeStage(): Promise<never> { throw new DurableWorkflowError('STAGE_ADVANCE_REQUIRES_PRACTICE', 403); }
}
