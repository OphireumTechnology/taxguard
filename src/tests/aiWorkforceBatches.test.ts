import { describe, expect, it } from 'vitest';
import {
  ALL_WORKFORCE_AGENT_SPECS,
  WorkforceDispatcher,
} from '../server/ai/workforce/WorkforceDispatcher';
import { invokeApprovedGateway } from '../server/ai/workforce/gatewayBridge';
import {
  WorkforceError,
  type AuthorizedDocumentEvidence,
  type KillSwitchState,
  type OcrProviderConfig,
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

const DOC_1 = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const DOC_2 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const HASH_A = '1'.repeat(64);
const HASH_B = '2'.repeat(64);

const SCOPE: AICaseScope = {
  tenant_id: 'tenant_destria',
  client_id: 'client_200',
  tax_case_id: 'case_2025_200',
  tax_year: 2025,
};

class BatchTestStore implements WorkforceStore {
  readonly advisories = new Map<string, WorkforceAdvisoryOutput>();
  readonly decisions = new Map<string, WorkforceHumanDecisionRecord[]>();

  async createOrGetJob(job: Omit<WorkforceJobRecord, 'created_at' | 'updated_at'>) {
    const now = new Date().toISOString();
    return { job: { ...job, created_at: now, updated_at: now }, created: true };
  }
  async getJob() {
    return null;
  }
  async updateJobStatus(_t: string, _j: string, _s: WorkforceJobStatus): Promise<WorkforceJobRecord> {
    throw new WorkforceError('WORKFORCE_JOB_NOT_FOUND', 404);
  }
  async completeA10Job(advisory: WorkforceAdvisoryOutput & { job_id: string }): Promise<WorkforceJobRecord> {
    throw new Error('A10 is outside this test store');
  }

  async saveAdvisory(advisory: WorkforceAdvisoryOutput) {
    this.advisories.set(advisory.advisory_id, advisory);
    return advisory;
  }
  async getAdvisory(tenantId: string, advisoryId: string) {
    const adv = this.advisories.get(advisoryId);
    return adv && adv.scope.tenant_id === tenantId ? adv : null;
  }
  async listCaseAdvisories(tenantId: string, taxCaseId: string, agentId?: AgentId) {
    return [...this.advisories.values()].filter(
      a => a.scope.tenant_id === tenantId && a.scope.tax_case_id === taxCaseId && (!agentId || a.agent_id === agentId),
    );
  }
  async recordDecisionAtomic(decision: WorkforceHumanDecisionRecord) {
    const existing = this.decisions.get(decision.advisory_id) ?? [];
    if (existing.length > 0) throw new WorkforceError('CONCURRENT_DECISION_CONFLICT', 409);
    this.decisions.set(decision.advisory_id, [decision]);
    return decision;
  }
  async listAdvisoryDecisions(tenantId: string, advisoryId: string) {
    return (this.decisions.get(advisoryId) ?? []).filter(d => d.tenant_id === tenantId);
  }
}

function createDispatcherHarness(secondDocumentType = '1099-INT') {
  const store = new BatchTestStore();
  let activeStage = 3;
  let killSwitches: KillSwitchState = {
    global_stop: false,
    stopped_agents: [],
    stopped_stages: [],
    stopped_tools: [],
  };
  let ocrConfig: OcrProviderConfig = {
    configured: false,
    approved_provider_id: null,
    provider_version: null,
    lineage_signing_enabled: false,
  };

  const actors: Record<string, WorkforceActor> = {
    cpa_exec: {
      uid: 'staff_cpa_exec',
      tenant_id: 'tenant_destria',
      role: 'cpa',
      status: 'active',
      assigned_case_ids: [SCOPE.tax_case_id],
    },
    cpa_reviewer: {
      uid: 'staff_cpa_rev',
      tenant_id: 'tenant_destria',
      role: 'cpa',
      status: 'active',
      assigned_case_ids: [SCOPE.tax_case_id],
    },
    admin_exec: {
      uid: 'staff_admin_exec',
      tenant_id: 'tenant_destria',
      role: 'admin',
      status: 'active',
      assigned_case_ids: [SCOPE.tax_case_id],
    },
    compliance_reviewer: {
      uid: 'staff_compliance_rev',
      tenant_id: 'tenant_destria',
      role: 'compliance',
      status: 'active',
      assigned_case_ids: [SCOPE.tax_case_id],
    },
    operations_exec: {
      uid: 'staff_ops_exec',
      tenant_id: 'tenant_destria',
      role: 'operations',
      status: 'active',
      assigned_case_ids: [SCOPE.tax_case_id],
    },
    other_tenant: {
      uid: 'staff_external',
      tenant_id: 'tenant_other',
      role: 'cpa',
      status: 'active',
      assigned_case_ids: [SCOPE.tax_case_id],
    },
  };

  const evidence: AuthorizedDocumentEvidence[] = [
    {
      source_id: DOC_1,
      document_type: 'W2',
      document_record_id: 'aaaaaaaa-1111-4aaa-8aaa-aaaaaaaaaaaa',
      document_version: 1,
      source_hash: HASH_A,
      document_status: 'RELEASED',
      quarantine_status: 'CLEAN',
      ...SCOPE,
    },
    {
      source_id: DOC_2,
      document_type: secondDocumentType,
      file_extension: 'exe',
      document_record_id: 'bbbbbbbb-2222-4bbb-8bbb-bbbbbbbbbbbb',
      document_version: 1,
      source_hash: HASH_B,
      document_status: 'VERIFIED',
      quarantine_status: 'CLEAN',
      ...SCOPE,
    },
  ];

  let evidenceLoads = 0;
  const env: WorkforceEnvironment = {
    async verifyActor(token) {
      return actors[token] ?? null;
    },
    async loadCase(tenantId, scope): Promise<WorkforceCaseRecord | null> {
      if (tenantId !== SCOPE.tenant_id || scope.tax_case_id !== SCOPE.tax_case_id) return null;
      return {
        ...SCOPE,
        case_record_id: 'case_rec_200',
        engagement_id: 'eng_200',
        active_stage: activeStage,
        status: 'ACTIVE',
        preparer_uid: 'staff_cpa_exec',
        reviewer_uid: 'staff_cpa_rev',
        client_uid: SCOPE.client_id,
      };
    },
    async isStaffAssigned(actor, c) {
      return Boolean(actor.assigned_case_ids?.includes(c.tax_case_id));
    },
    async loadEvidence(tenantId, _scope, sourceIds) {
      evidenceLoads += 1;
      return evidence.filter(e => e.tenant_id === tenantId && sourceIds.includes(e.source_id));
    },
    async getKillSwitches() {
      return killSwitches;
    },
    getOcrProviderConfig() {
      return ocrConfig;
    },
    getSyntheticStagingConfig() {
      return { allow_a10_synthetic_staging_decisions: true, synthetic_reviewer_roles: ['cpa', 'reviewer'] };
    },
    isLlmGatewayConfigured() {
      return false;
    },
  };

  return {
    dispatcher: new WorkforceDispatcher(env, store),
    evidenceLoads: () => evidenceLoads,
    store,
    setStage: (s: number) => {
      activeStage = s;
    },
    setKillSwitches: (ks: KillSwitchState) => {
      killSwitches = ks;
    },
    setOcrConfig: (cfg: OcrProviderConfig) => {
      ocrConfig = cfg;
    },
  };
}

describe('TaxGuard 6-Batch Workforce Execution (All 61 Agents A00–A60)', () => {
  it('executes every active agent across Batches 1–6 deterministically and enforces fail-closed A39', async () => {
    const h = createDispatcherHarness();
    let executedCount = 0;

    for (const spec of ALL_WORKFORCE_AGENT_SPECS) {
      const stage = spec.workflow_stages[0] ?? 1;
      h.setStage(stage);

      const execToken = spec.allowed_roles.includes('cpa')
        ? 'cpa_exec'
        : spec.allowed_roles.includes('admin')
          ? 'admin_exec'
          : 'operations_exec';

      const PAYLOAD_BY_AGENT: Partial<Record<AgentId, Record<string, unknown>>> = {
        A13: { bank_ending_balance_cents: 500000, ledger_ending_balance_cents: 500000 },
        A14: {
          lines: [
            { account_code: '1010-Cash', debit_cents: 150000, credit_cents: 0 },
            { account_code: '4000-Revenue', debit_cents: 0, credit_cents: 150000 },
          ],
        },
        A15: {
          total_assets_cents: 1000000,
          total_liabilities_cents: 400000,
          total_equity_cents: 600000,
          total_revenue_cents: 800000,
          total_expenses_cents: 500000,
        },
        A16: { book_net_income_cents: 300000, business_meals_cents: 20000 },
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
      };

      const basePayload: Record<string, unknown> = PAYLOAD_BY_AGENT[spec.agent_id] ?? {};

      if (spec.agent_id === 'A39') {
        await expect(
          h.dispatcher.executeAgent(execToken, {
            request_id: `req-${spec.agent_id}`,
            agent_id: 'A39',
            scope: SCOPE,
            workflow_stage: stage,
            evidence_source_ids: [],
            payload: {},
          }),
        ).rejects.toMatchObject({
          code: 'AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION',
          status: 503,
        });
        continue;
      }

      const advisory = await h.dispatcher.executeAgent(execToken, {
        request_id: `req-${spec.agent_id}`,
        agent_id: spec.agent_id,
        scope: SCOPE,
        workflow_stage: stage,
        evidence_source_ids: spec.requires_evidence ? [DOC_1, DOC_2] : [],
        payload: basePayload,
      });

      expect(advisory.agent_id).toBe(spec.agent_id);
      expect(advisory.human_review_required).toBe(true);
      expect(advisory.authoritative_mutation).toBe(false);
      expect(advisory.external_submission_allowed).toBe(false);
      expect(advisory.permitted_decisions.length).toBeGreaterThan(0);

      // Verify independent human decision recording for each executed advisory
      const reviewToken =
        advisory.required_reviewer_role === 'CPA_EA'
          ? 'cpa_reviewer'
          : spec.batch_id === 'BATCH_6_ADMIN_GOVERNANCE'
            ? 'compliance_reviewer'
            : 'cpa_reviewer';

      const decision = await h.dispatcher.recordHumanDecision(reviewToken, {
        request_id: `dec-${spec.agent_id}`,
        advisory_id: advisory.advisory_id,
        scope: SCOPE,
        expected_evidence_fingerprint: advisory.evidence_fingerprint,
        decision: advisory.permitted_decisions[0],
        rationale: `Independent staff review recorded for ${spec.agent_id} deterministic advisory.`,
      });
      expect(decision.authoritative_mutation).toBe(false);
      expect(decision.advisory_id).toBe(advisory.advisory_id);
      executedCount += 1;
    }

    expect(executedCount).toBe(60);
  });

  it.each([
    [[], 'WORKFORCE_INVALID_EVIDENCE_SELECTION'],
    [Array(51).fill(DOC_1), 'WORKFORCE_INVALID_EVIDENCE_SELECTION'],
    [[DOC_1, DOC_1], 'WORKFORCE_DUPLICATE_EVIDENCE_IDS'],
    [[DOC_1, DOC_1.toUpperCase()], 'WORKFORCE_DUPLICATE_EVIDENCE_IDS'],
    [['invalid'], 'WORKFORCE_INVALID_EVIDENCE_ID'],
  ] as const)('rejects invalid OCR evidence before lookup (%j)', async (sourceIds, code) => {
    const h = createDispatcherHarness();
    h.setStage(3);
    await expect(h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a07-invalid-evidence',
      agent_id: 'A07',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: sourceIds,
      payload: {},
    })).rejects.toMatchObject({ code });
    expect(h.evidenceLoads()).toBe(0);
  });

  it('reports A09 document coverage as unknown without expected requirements', async () => {
    const h = createDispatcherHarness();
    h.setStage(3);
    const advisory = await h.dispatcher.executeAgent('operations_exec', {
      request_id: 'req-a09-no-expectations',
      agent_id: 'A09',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [],
      payload: { expected_document_types: [] },
    });
    expect(advisory.status).toBe('EVIDENCE_REQUIRED');
    expect(advisory.findings).toMatchObject([{ code: 'EXPECTED_DOCUMENT_REQUIREMENTS_MISSING' }]);
  });

  it('requires pinned evidence to satisfy expected A09 document types', async () => {
    const h = createDispatcherHarness();
    h.setStage(3);
    const advisory = await h.dispatcher.executeAgent('operations_exec', {
      request_id: 'req-a09-expected-documents',
      agent_id: 'A09',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [],
      payload: { expected_document_types: ['w2', 'W2'], received_document_types: ['W2'] },
    });
    expect(advisory.status).toBe('EVIDENCE_REQUIRED');
    expect(advisory.structured_data.missing_documents).toEqual(['W2']);
  });

  it('recognizes equivalent A09 form names from the Stage Two manifest', async () => {
    const h = createDispatcherHarness();
    h.setStage(3);
    const advisory = await h.dispatcher.executeAgent('operations_exec', {
      request_id: 'req-a09-stage-two-form-aliases',
      agent_id: 'A09',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [],
      payload: {
        expected_document_types: [
          '1098', 'Form 1098', '1098-T', '1098T', '1098-E', 'Form 1098 E',
          '1095-A', '1095A', '1099-S', '1099S', '1099-SA', '1099SA',
          'Schedule K-1', 'Schedule K1', 'Form 941', '941',
        ],
      },
    });
    expect(advisory.structured_data.missing_documents).toEqual([
      '1098', '1098-T', '1098-E', '1095-A', '1099-S', '1099-SA', 'SCHEDULE K-1', 'FORM 941',
    ]);
  });

  it('links A09 coverage only to matching case evidence', async () => {
    const h = createDispatcherHarness(' ');
    h.setStage(3);
    const advisory = await h.dispatcher.executeAgent('operations_exec', {
      request_id: 'req-a09-mixed-evidence',
      agent_id: 'A09',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [DOC_1.toUpperCase(), DOC_2],
      payload: { expected_document_types: [' Form W-2 ', 'W2', 'FORM_1099_DIV', 'Form 1099 - R', '1099R', 'Form W-2G', 'Form 1099 K', '1099K', 'Form SSA_1099', 'SSA-1099'] },
    });
    expect(advisory.structured_data.document_coverage).toEqual([
      { document_type: 'W2', evidence_source_ids: [DOC_1] },
      { document_type: '1099-DIV', evidence_source_ids: [] },
      { document_type: '1099-R', evidence_source_ids: [] },
      { document_type: 'W2G', evidence_source_ids: [] },
      { document_type: '1099-K', evidence_source_ids: [] },
      { document_type: 'SSA-1099', evidence_source_ids: [] },
    ]);
    expect(advisory.structured_data.missing_documents).toEqual(['1099-DIV', '1099-R', 'W2G', '1099-K', 'SSA-1099']);
    expect(advisory.findings[0].evidence_source_ids).toEqual([DOC_1]);
    expect(advisory.structured_data.coverage_scope).toBe('SELECTED_VERIFIED_EVIDENCE');
    expect(advisory.structured_data.unclassified_evidence_source_ids).toEqual([DOC_2]);
    expect(advisory.findings).toContainEqual(expect.objectContaining({
      code: 'UNCLASSIFIED_SELECTED_EVIDENCE',
      evidence_source_ids: [DOC_2],
    }));
    expect(advisory.summary).toContain('unverified in the selected evidence');
    await expect(h.dispatcher.executeAgent('operations_exec', {
      request_id: 'req-a09-invalid-requirements',
      agent_id: 'A09',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [DOC_1],
      payload: { expected_document_types: ['W2', ' '] },
    })).rejects.toMatchObject({ code: 'A09_INVALID_DOCUMENT_REQUIREMENTS' });
  });

  it.each([
    [{}, 'NO_VALIDATABLE_EXTRACTION_FIELDS'],
    [{ tax_year: '2026' }, 'INVALID_EXTRACTED_TAX_YEAR'],
    [{ wages_cents: 100 }, 'INVALID_WAGE_WITHHOLDING_INPUT'],
    [{ wages_cents: 100, federal_withholding_cents: 1.5 }, 'INVALID_WAGE_WITHHOLDING_INPUT'],
  ] as const)('routes incomplete or malformed A08 extraction to review (%j)', async (extracted_fields, code) => {
    const h = createDispatcherHarness();
    h.setStage(3);
    const advisory = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a08-extraction-review',
      agent_id: 'A08',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [DOC_1],
      payload: { extracted_fields },
    });
    expect(advisory.status).toBe('REVIEW_REQUIRED');
    expect(advisory.structured_data.discrepancies).toEqual([code]);
    expect(advisory.evidence_pins[0].source_id).toBe(DOC_1);
  });

  it('reports both missing and unsupported A05 formats in the same batch', async () => {
    const h = createDispatcherHarness();
    h.setStage(3);
    const advisory = await h.dispatcher.executeAgent('operations_exec', {
      request_id: 'a05-mixed-format',
      agent_id: 'A05',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [DOC_1, DOC_2],
      payload: {},
    });
    expect(advisory.status).toBe('REVIEW_REQUIRED');
    expect(advisory.findings).toMatchObject([
      { code: 'DOCUMENT_FORMAT_METADATA_MISSING', evidence_source_ids: [DOC_1] },
      { code: 'UNSUPPORTED_DOCUMENT_FORMAT', evidence_source_ids: [DOC_2] },
    ]);
  });

  it('proposes A06 labels only for unambiguous scoped descriptors', async () => {
    const h = createDispatcherHarness();
    h.setStage(3);
    const execute = (document_descriptors: unknown, request_id: string) =>
      h.dispatcher.executeAgent('cpa_exec', {
        request_id,
        agent_id: 'A06',
        scope: SCOPE,
        workflow_stage: 3,
        evidence_source_ids: [DOC_1, DOC_2],
        payload: { document_descriptors },
      });

    const advisory = await execute({
      [DOC_1]: 'FORM_W2',
      [DOC_2]: '1099-NEC and 1099-INT',
    }, 'a06-conflicting-labels');
    expect(advisory.status).toBe('REVIEW_REQUIRED');
    expect(advisory.structured_data.classifications).toMatchObject([
      { source_id: DOC_1, proposed_class: 'FORM_W2' },
      { source_id: DOC_2, proposed_class: 'UNCLASSIFIED_REQUIRES_REVIEW' },
    ]);

    const substring = await execute({ [DOC_1]: 'AW2X' }, 'a06-embedded-label');
    expect(substring.status).toBe('ADVISORY');
    await expect(execute({ [DOC_1]: 123 }, 'a06-malformed-label')).rejects
      .toMatchObject({ code: 'A06_INVALID_DOCUMENT_DESCRIPTORS' });
    await expect(execute({ 'unselected-document': 'W2' }, 'a06-unselected-label')).rejects
      .toMatchObject({ code: 'A06_INVALID_DOCUMENT_DESCRIPTORS' });
  });

  it('requires A08 extraction to identify an exact version when multiple documents are selected', async () => {
    const h = createDispatcherHarness();
    h.setStage(3);
    const validate = (request_id: string, anchor: Record<string, unknown>) =>
      h.dispatcher.executeAgent('cpa_exec', {
        request_id,
        agent_id: 'A08',
        scope: SCOPE,
        workflow_stage: 3,
        evidence_source_ids: [DOC_1, DOC_2],
        payload: { extracted_fields: { tax_year: SCOPE.tax_year, ...anchor } },
      });
    const ambiguous = await validate('a08-ambiguous', {});
    expect(ambiguous.structured_data.discrepancies).toEqual(['EXTRACTION_SOURCE_REQUIRED']);
    const stale = await validate('a08-stale', { source_id: DOC_1, document_version: 999 });
    expect(stale.structured_data.discrepancies).toEqual(['EXTRACTION_SOURCE_VERSION_MISMATCH']);
    const current = await validate('a08-current', { source_id: DOC_1, document_version: 1 });
    expect(current.status).toBe('ADVISORY');
    expect(current.findings[0].evidence_source_ids).toEqual([DOC_1]);
  });

  it('checks A08 line totals in exact cents and flags malformed values', async () => {
    const h = createDispatcherHarness();
    h.setStage(3);
    const validate = (line_items_cents: Array<number | string>, request_id: string) =>
      h.dispatcher.executeAgent('cpa_exec', {
        request_id,
        agent_id: 'A08',
        scope: SCOPE,
        workflow_stage: 3,
        evidence_source_ids: [DOC_1],
        payload: { extracted_fields: { box_total_cents: 1, line_items_cents } },
      });

    const max = Number.MAX_SAFE_INTEGER;
    await expect(validate([max, 2, -max, -1], 'a08-exact-total')).resolves.toMatchObject({ status: 'ADVISORY' });
    for (const [index, items] of [[1, '0'], [0.5, 0.5], []].entries()) {
      await expect(validate(items, `a08-invalid-${index}`)).resolves.toMatchObject({
        status: 'REVIEW_REQUIRED',
        structured_data: { discrepancies: ['INVALID_LINE_TOTAL_INPUT'] },
      });
    }
  });

  it('links A11 facts only to current selected evidence versions', async () => {
    const h = createDispatcherHarness();
    h.setStage(3);
    const result = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a11-versioned-chain',
      agent_id: 'A11',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [DOC_1, DOC_2],
      payload: { case_facts: [
        { fact_id: 'current', source_id: DOC_1, document_version: 1 },
        { fact_id: 'stale', source_id: DOC_2, document_version: 999 },
        { fact_id: 'missing-version', source_id: DOC_2 },
      ] },
    });
    expect(result.status).toBe('EVIDENCE_REQUIRED');
    expect(result.structured_data).toMatchObject({
      chain: [{ fact_id: 'current', source_id: DOC_1, document_version: 1 }],
      stale_fact_ids: ['stale'],
      unlinked_fact_ids: ['missing-version'],
    });
    expect(result.findings[0].evidence_source_ids).toEqual([DOC_1]);
  });

  it('routes unlabeled deposits to accountant review and rejects malformed A12 amounts', async () => {
    const h = createDispatcherHarness();
    h.setStage(4);
    const run = (amount_cents: number | string) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a12-deposit-check',
      agent_id: 'A12',
      scope: SCOPE,
      workflow_stage: 4,
      evidence_source_ids: [],
      payload: { transactions: [{ transaction_id: 'tx-1', description: 'Bank deposit', amount_cents }] },
    });
    const advisory = await run(12500);
    expect(advisory.status).toBe('REVIEW_REQUIRED');
    expect(advisory.structured_data).toMatchObject({
      proposals: [{ transaction_id: 'tx-1', amount_cents: 12500, category: 'SUSPENSE' }],
      ledger_posted: false,
    });
    await expect(run('12500')).rejects.toMatchObject({ code: 'A12_INVALID_TRANSACTIONS' });
  });

  it('reports A13 line exceptions even when ending balances match', async () => {
    const h = createDispatcherHarness();
    h.setStage(5);
    const result = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a13-line-reconciliation', agent_id: 'A13', scope: SCOPE,
      workflow_stage: 5, evidence_source_ids: [],
      payload: {
        bank_ending_balance_cents: 500, ledger_ending_balance_cents: 500,
        statement_rows: [{ match_key: 'match', amount_cents: 20 }, { match_key: 'variance', amount_cents: 40 }],
        ledger_rows: [{ match_key: 'match', amount_cents: 20 }, { match_key: 'variance', amount_cents: 30 }],
      },
    });
    expect(result.status).toBe('REVIEW_REQUIRED');
    expect(result.structured_data).toMatchObject({
      variance_cents: 0, candidate_match_keys: ['match'], amount_mismatch_keys: ['variance'], period_closed: false,
    });
  });

  it('binds A14 journal lines to selected evidence versions', async () => {
    const h = createDispatcherHarness();
    h.setStage(5);
    const propose = (evidence_source_id: string) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a14-line-evidence', agent_id: 'A14', scope: SCOPE,
      workflow_stage: 5, evidence_source_ids: [DOC_1],
      payload: { lines: [
        { account_code: '1010', debit_cents: 50, credit_cents: 0, evidence_source_id },
        { account_code: '4000', debit_cents: 0, credit_cents: 50 },
      ] },
    });
    const result = await propose(DOC_1);
    expect(result.structured_data).toMatchObject({ posted_to_ledger: false });
    expect(result.structured_data.lines).toMatchObject([
      { evidence_source_id: DOC_1, document_version: 1 }, { account_code: '4000' },
    ]);
    await expect(propose(DOC_2)).rejects.toMatchObject({ code: 'JOURNAL_ENTRY_INVALID_EVIDENCE_REFERENCE' });
  });

  it('flags an A15 income-statement discrepancy even when the balance sheet ties', async () => {
    const h = createDispatcherHarness();
    h.setStage(7);
    const result = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a15-income-tie-out', agent_id: 'A15', scope: SCOPE,
      workflow_stage: 7, evidence_source_ids: [],
      payload: {
        total_assets_cents: 1000, total_liabilities_cents: 400, total_equity_cents: 600,
        total_revenue_cents: 500, total_expenses_cents: 200, reported_net_income_cents: 299,
      },
    });
    expect(result.status).toBe('REVIEW_REQUIRED');
    expect(result.structured_data).toMatchObject({ balance_sheet_diff_cents: 0, net_income_diff_cents: 1 });
    expect(result.findings.map(finding => finding.code)).toContain('NET_INCOME_TIE_OUT_MISMATCH');
  });

  it('reconciles A16 adjustment totals in cents and rejects negative expense inputs', async () => {
    const h = createDispatcherHarness();
    h.setStage(8);
    const run = (business_meals_cents: number) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a16-cent-bridge', agent_id: 'A16', scope: SCOPE,
      workflow_stage: 8, evidence_source_ids: [],
      payload: {
        book_net_income_cents: 1000, business_meals_cents, penalties_cents: 5,
        book_depreciation_cents: 10, tax_depreciation_cents: 20,
      },
    });
    const result = await run(3);
    expect(result.status).toBe('REVIEW_REQUIRED');
    expect(result.structured_data).toMatchObject({
      permanent_meals_addback_cents: 2, permanent_adjustments_total_cents: 7,
      net_adjustment_cents: -3, advisory_taxable_income_cents: 997, authoritative_return_updated: false,
    });
    await expect(run(-3)).rejects.toMatchObject({ code: 'BOOK_TO_TAX_INVALID_ADJUSTMENTS' });
  });

  it('keeps A17 submitted citations pending authority verification', async () => {
    const h = createDispatcherHarness();
    h.setStage(8);
    const run = (authority_citations: unknown) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a17-citation-provenance', agent_id: 'A17', scope: SCOPE,
      workflow_stage: 8, evidence_source_ids: [],
      payload: { tax_issue: 'Synthetic tax research question', authority_citations },
    });
    const result = await run([' Example citation ', 'Example citation']);
    expect(result.status).toBe('REVIEW_REQUIRED');
    expect(result.structured_data).toMatchObject({
      authority_count: 1, authority_verified: false, position_approved: false,
    });
    expect(result.findings[0].code).toBe('RESEARCH_CITATIONS_REQUIRE_VERIFICATION');
    await expect(run(['Example citation', 42])).rejects.toMatchObject({ code: 'TAX_RESEARCH_INVALID_CITATIONS' });
  });

  it('rejects malformed A18 deduction inputs without treating them as zero', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a18-input-validation', agent_id: 'A18', scope: SCOPE,
      workflow_stage: 9, evidence_source_ids: [],
      payload: { gross_income_cents: 5000000, ...payload },
    });
    await expect(run({ filing_status: ' single ' })).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { filing_status: 'SINGLE' },
    });
    await expect(run({ itemized_deductions_cents: '100' })).rejects.toMatchObject({
      code: 'FEDERAL_TAX_INVALID_DEDUCTION_INPUT',
    });
    await expect(run({ above_the_line_adjustments_cents: -1 })).rejects.toMatchObject({
      code: 'FEDERAL_TAX_INVALID_DEDUCTION_INPUT',
    });
    await expect(run({ filing_status: null })).rejects.toMatchObject({
      code: 'FEDERAL_TAX_INVALID_FILING_STATUS',
    });
  });

  it('normalizes A19 jurisdiction candidates and rejects invalid codes', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const run = (income_source_states: unknown) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a19-jurisdictions', agent_id: 'A19', scope: SCOPE,
      workflow_stage: 9, evidence_source_ids: [],
      payload: { resident_state: ' sc ', income_source_states },
    });
    await expect(run(['SC', ' nc ', 'NC'])).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { resident_state: 'SC', non_resident_states: ['NC'], filing_obligations_verified: false },
    });
    await expect(run(['XX'])).rejects.toMatchObject({ code: 'STATE_TAX_INVALID_JURISDICTION' });
  });

  it('routes incomplete A20 ownership and compensation facts to review', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a20-entity-facts', agent_id: 'A20', scope: SCOPE,
      workflow_stage: 9, evidence_source_ids: [],
      payload: { entity_type: ' s_corp ', distributions_cents: 500, ...payload },
    });
    await expect(run({})).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: {
        owner_count: null,
        issues: ['ENTITY_OWNERSHIP_FACTS_REQUIRED', 'OFFICER_COMPENSATION_EVIDENCE_REQUIRED'],
      },
    });
    await expect(run({ owner_count: 1, officer_compensation_cents: 0 })).resolves.toMatchObject({
      structured_data: { issues: ['REASONABLE_COMPENSATION_REVIEW_REQUIRED'] },
    });
    await expect(run({ owner_count: 1.5 })).rejects.toMatchObject({ code: 'ENTITY_TAX_INVALID_FACTS' });
  });

  it('validates A21 income inputs and preserves signed losses in the total', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a21-income-inputs', agent_id: 'A21', scope: SCOPE,
      workflow_stage: 9, evidence_source_ids: [], payload,
    });
    await expect(run({ w2_wages_cents: 1000, schedule_c_net_cents: -1 })).resolves.toMatchObject({
      structured_data: { total_income_cents: 999 },
    });
    await expect(run({ w2_wages_cents: '1000' })).rejects.toMatchObject({ code: 'INDIVIDUAL_TAX_INVALID_INCOME' });
    await expect(run({ w2_wages_cents: Number.MAX_SAFE_INTEGER, investment_income_cents: 1 }))
      .rejects.toMatchObject({ code: 'INDIVIDUAL_TAX_INVALID_INCOME' });
  });

  it('withholds A22 deduction totals when the SALT tax-year rule is unavailable', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const result = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a22-salt-year', agent_id: 'A22', scope: SCOPE,
      workflow_stage: 9, evidence_source_ids: [],
      payload: { state_local_tax_paid_cents: 2000000 },
    });
    expect(result.status).toBe('REVIEW_REQUIRED');
    expect(result.findings[0].code).toBe('SALT_TAX_YEAR_RULE_REQUIRED');
    expect(result.structured_data).toMatchObject({ allowable_salt_cents: null, total_itemized_cents: null });
  });

  it('screens 2025 A23 credit phaseout using modified AGI', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a23-magi-credit', agent_id: 'A23', scope: SCOPE, workflow_stage: 9, evidence_source_ids: [],
      payload: { filing_status: 'SINGLE', qualifying_children_under_17: 1, ...payload },
    });
    await expect(run({ agi_cents: 0 })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { advisory_ctc_cents: null },
    });
    await expect(run({ modified_agi_cents: 20000001 })).resolves.toMatchObject({
      structured_data: { advisory_ctc_cents: 215000 },
    });
  });

  it('checks A24 placed-in-service dates against the case year', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const run = (placed_in_service_date: string) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a24-service-date', agent_id: 'A24', scope: SCOPE,
      workflow_stage: 9, evidence_source_ids: [],
      payload: { cost_basis_cents: 101, recovery_period_years: 2, placed_in_service_date },
    });
    await expect(run('2025-02-29')).rejects.toMatchObject({ code: 'DEPRECIATION_INVALID_SERVICE_DATE' });
    await expect(run('2026-01-01')).resolves.toMatchObject({
      findings: [{ code: 'ASSET_NOT_IN_SERVICE_FOR_CASE_YEAR' }],
      structured_data: { annual_straight_line_cents: null },
    });
    await expect(run('2025-02-28')).resolves.toMatchObject({
      structured_data: { annual_straight_line_cents: 51 },
    });
  });

  it('flags A25 withholding discrepancies even when payroll wages agree', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const result = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a25-withholding', agent_id: 'A25', scope: SCOPE,
      workflow_stage: 9, evidence_source_ids: [],
      payload: {
        form_941_total_wages_cents: 5000, form_w3_total_wages_cents: 5000,
        form_941_withholding_cents: 501, form_w3_withholding_cents: 500,
      },
    });
    expect(result.status).toBe('REVIEW_REQUIRED');
    expect(result.structured_data).toMatchObject({ variance_cents: 0, withholding_variance_cents: 1 });
  });

  it('preserves an explicit zero A26 projection', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const result = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a26-zero', agent_id: 'A26', scope: SCOPE, workflow_stage: 9,
      evidence_source_ids: [], payload: {
        prior_year_tax_cents: 10000, prior_year_agi_cents: 50000,
        projected_current_tax_cents: 0, expected_withholding_cents: 0,
      },
    });
    expect(result.structured_data).toMatchObject({ safe_harbor_target_cents: 0, quarterly_installment_cents: 0 });
  });

  it('reports an A27 scenario with higher tax as an increase', async () => {
    const h = createDispatcherHarness();
    h.setStage(9);
    const result = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a27-tax-increase', agent_id: 'A27', scope: SCOPE, workflow_stage: 9,
      evidence_source_ids: [], payload: { baseline_tax_cents: 100, scenario_tax_cents: 125 },
    });
    expect(result.status).toBe('REVIEW_REQUIRED');
    expect(result.findings[0].summary).toContain('25 cents higher');
    expect(result.structured_data).toMatchObject({
      estimated_savings_cents: -25, tax_change_direction: 'INCREASE', calculator_verified: false,
    });
  });

  it('requires A28 reported amounts before accepting a zero balance tie-out', async () => {
    const h = createDispatcherHarness();
    h.setStage(10);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a28-reported-zero', agent_id: 'A28', scope: SCOPE, workflow_stage: 10,
      evidence_source_ids: [], payload: { computed_total_tax_cents: 500, total_payments_and_credits_cents: 500, ...payload },
    });
    await expect(run({})).resolves.toMatchObject({ status: 'REVIEW_REQUIRED', structured_data: { verified_tie_out: false } });
    await expect(run({ reported_balance_due_cents: 0 })).resolves.toMatchObject({
      structured_data: { verified_tie_out: true, engine_run_verified: false },
    });
    await expect(run({ reported_refund_cents: '0' })).rejects.toMatchObject({ code: 'CALC_VERIFICATION_INVALID_INPUTS' });
  });

  it('requires an explicit zero blocking-exception count for A29', async () => {
    const h = createDispatcherHarness();
    h.setStage(10);
    const run = (extra: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a29-blocking-exceptions', agent_id: 'A29', scope: SCOPE, workflow_stage: 10,
      evidence_source_ids: [], payload: {
        verified_facts_complete: true, approved_calculation_run: true, form_mapping_complete: true, ...extra,
      },
    });
    for (const extra of [{}, { open_blocking_exceptions: '0' }, { open_blocking_exceptions: 1 }]) {
      await expect(run(extra)).resolves.toMatchObject({
        status: 'EVIDENCE_REQUIRED', structured_data: { unmet_prerequisites: ['open_blocking_exceptions'] },
      });
    }
    await expect(run({ open_blocking_exceptions: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { prerequisites_verified: false, return_written: false },
    });
  });

  it('routes unsupported A30 forms and invalid fact values to review', async () => {
    const h = createDispatcherHarness();
    h.setStage(10);
    const run = (form_id: string, value: unknown) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a30-form-mapping', agent_id: 'A30', scope: SCOPE, workflow_stage: 10,
      evidence_source_ids: [], payload: { form_id, fact_values: { w2_wages_cents: value } },
    });
    await expect(run('FORM_1120', 100)).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { mapped_lines: [] },
    });
    await expect(run('FORM_1040', '100')).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { mapped_lines: [], unmapped_keys: ['w2_wages_cents'] },
    });
    await expect(run('FORM_1040', 0)).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { mapped_lines: [{ value: 0 }], return_mutated: false },
    });
  });

  it('routes incomplete A31 diagnostic inputs to review', async () => {
    const h = createDispatcherHarness();
    h.setStage(11);
    const result = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a31-incomplete-return', agent_id: 'A31', scope: SCOPE, workflow_stage: 11,
      evidence_source_ids: [],
      payload: { filing_status: 'SINGLE', has_schedule_c_income: false, has_w2_withholding: true, taxable_income_cents: 100 },
    });
    expect(result.status).toBe('REVIEW_REQUIRED');
    expect(result.findings.map(finding => finding.code)).toEqual(['DIAG_INCOMPLETE_RETURN_INPUTS']);
  });

  it('routes normalized A32 severity and rejects unknown severity values', async () => {
    const h = createDispatcherHarness();
    h.setStage(11);
    const run = (severity: string) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a32-exception-routing', agent_id: 'A32', scope: SCOPE, workflow_stage: 11,
      evidence_source_ids: [DOC_1], payload: { exceptions: [{ code: 'FAIL_CHECK', severity, evidence_source_id: DOC_1 }] },
    });
    await expect(run(' critical ')).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { routed_exceptions: [{ severity: 'CRITICAL', routed_to_role: 'CPA_EA', document_version: 1 }] },
    });
    await expect(run('urgent')).rejects.toMatchObject({ code: 'A32_INVALID_EXCEPTIONS' });
  });

  it('requires A34 reviewers to confirm an unknown diagnostic count', async () => {
    const h = createDispatcherHarness();
    h.setStage(12);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a34-diagnostic-count', agent_id: 'A34', scope: SCOPE, workflow_stage: 12,
      evidence_source_ids: [DOC_1], payload: { workpapers_complete: true, ...payload },
    });
    await expect(run({})).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { unresolved_diagnostics: null, workflow_advanced: false },
    });
    await expect(run({ unresolved_diagnostics: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { unresolved_diagnostics: 0, workflow_advanced: false },
    });
  });

  it('requires an explicit zero critical diagnostic count for A35 QC readiness', async () => {
    const h = createDispatcherHarness();
    h.setStage(14);
    const run = (diagnostics: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a35-diagnostic-count', agent_id: 'A35', scope: SCOPE, workflow_stage: 14,
      evidence_source_ids: [DOC_1], payload: {
        second_level_review_signed: true, reconciliations_tied: true, citations_verified: true,
        ...diagnostics,
      },
    });
    for (const diagnostics of [{}, { critical_diagnostics: '0' }, { critical_diagnostics: -1 }, { critical_diagnostics: 0.5 }]) {
      await expect(run(diagnostics)).resolves.toMatchObject({
        status: 'REVIEW_REQUIRED',
        structured_data: { critical_diagnostics: null, failed_checks: ['zero_critical_diagnostics'], qc_approved: false },
      });
    }
    await expect(run({ critical_diagnostics: 1 })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { critical_diagnostics: 1, qc_approved: false },
    });
    await expect(run({ critical_diagnostics: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { critical_diagnostics: 0, failed_checks: [], qc_approved: false },
    });
  });

  it('requires a confirmed zero open exceptions before A36 reports signature readiness', async () => {
    const h = createDispatcherHarness();
    h.setStage(15);
    const run = (exceptionInput: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a36-open-exceptions', agent_id: 'A36', scope: SCOPE, workflow_stage: 15,
      evidence_source_ids: [DOC_1],
      payload: { qc_approved: true, taxpayer_identity_verified: true, final_return_locked: true, ...exceptionInput },
    });

    for (const input of [{}, { open_exceptions: '0' }, { open_exceptions: -1 }, { open_exceptions: 0.5 }]) {
      await expect(run(input)).resolves.toMatchObject({
        status: 'EVIDENCE_REQUIRED',
        structured_data: { open_exceptions: null, unmet_prerequisites: ['zero_open_exceptions'], signature_applied: false },
      });
    }
    await expect(run({ open_exceptions: 1 })).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { open_exceptions: 1, signature_applied: false },
    });
    await expect(run({ open_exceptions: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { open_exceptions: 0, unmet_prerequisites: [], signature_applied: false },
    });
  });

  it('requires a confirmed zero blocking diagnostics before A37 reports filing readiness', async () => {
    const h = createDispatcherHarness();
    h.setStage(16);
    const run = (diagnostics: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a37-blocking-diagnostics', agent_id: 'A37', scope: SCOPE, workflow_stage: 16,
      evidence_source_ids: [DOC_1],
      payload: {
        form_8879_signed: true, cpa_release_recorded: true, filing_authorization_confirmed: true,
        ...diagnostics,
      },
    });

    for (const input of [{}, { blocking_diagnostics: '0' }, { blocking_diagnostics: -1 }, { blocking_diagnostics: 0.5 }]) {
      await expect(run(input)).resolves.toMatchObject({
        status: 'REVIEW_REQUIRED',
        structured_data: { blocking_diagnostics: null, unmet_gates: ['zero_blocking_diagnostics'], filing_transmitted: false },
      });
    }
    await expect(run({ blocking_diagnostics: 1 })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { blocking_diagnostics: 1, filing_transmitted: false },
    });
    await expect(run({ blocking_diagnostics: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { blocking_diagnostics: 0, unmet_gates: [], filing_transmitted: false },
    });
  });

  it('validates the complete A38 form list and binds its checksum to supplied evidence', async () => {
    const h = createDispatcherHarness();
    h.setStage(17);
    const run = (includedForms: unknown, evidenceSourceIds: string[] = []) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a38-manifest-evidence', agent_id: 'A38', scope: SCOPE, workflow_stage: 17,
      evidence_source_ids: evidenceSourceIds, payload: { included_forms: includedForms },
    });
    await expect(run([])).rejects.toMatchObject({ code: 'FILING_PACKAGE_FORMS_REQUIRED' });
    await expect(run(['FORM_1040', ' '])).rejects.toMatchObject({ code: 'FILING_PACKAGE_FORMS_INVALID' });
    await expect(run(['FORM_1040', 123])).rejects.toMatchObject({ code: 'FILING_PACKAGE_FORMS_INVALID' });

    const unpinned = await run(['FORM_1040', 'SCHEDULE_B']);
    const pinned = await run(['FORM_1040', 'SCHEDULE_B'], [DOC_1]);
    const reordered = await run([' SCHEDULE_B ', 'FORM_1040'], [DOC_1]);
    expect(pinned).toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { evidence_versions: [{ source_id: DOC_1, document_version: 1 }], live_transmission_performed: false },
    });
    expect(pinned.structured_data.manifest_sha256).not.toBe(unpinned.structured_data.manifest_sha256);
    expect(reordered.structured_data.manifest_sha256).toBe(pinned.structured_data.manifest_sha256);
  });

  it('validates A40 rejection codes and routes unmapped rules to manual verification', async () => {
    const h = createDispatcherHarness();
    h.setStage(17);
    const run = (code: unknown) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a40-rejection-code', agent_id: 'A40', scope: SCOPE, workflow_stage: 17,
      evidence_source_ids: [DOC_1], payload: { rejection_code: code },
    });
    await expect(run(' ')).rejects.toMatchObject({ code: 'REJECTION_CODE_REQUIRED' });
    await expect(run(123)).rejects.toMatchObject({ code: 'REJECTION_CODE_INVALID' });
    await expect(run('IND 031 04')).rejects.toMatchObject({ code: 'REJECTION_CODE_INVALID' });
    await expect(run('A'.repeat(65))).rejects.toMatchObject({ code: 'REJECTION_CODE_INVALID' });
    await expect(run(' ind-031-04 ')).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { rejection_code: 'IND-031-04', diagnosis_category: 'PRIOR_YEAR_AGI_MISMATCH', return_modified: false },
    });
    await expect(run('ST.RULE_42')).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      summary: 'Rejection ST.RULE_42 requires manual rule verification.',
      structured_data: { diagnosis_category: 'UNMAPPED_MEF_RULE', return_modified: false },
    });
  });

  it('requires A41 reviewers to confirm a stated deadline instead of calculating one from the notice code', async () => {
    const h = createDispatcherHarness();
    h.setStage(18);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a41-notice-deadline', agent_id: 'A41', scope: SCOPE, workflow_stage: 18,
      evidence_source_ids: [DOC_1], payload: { notice_code: 'CP2000', notice_date: '2026-04-01', ...payload },
    });
    await expect(run({ notice_date: '2026-02-30' })).rejects.toMatchObject({ code: 'TAX_NOTICE_INVALID_INPUT' });
    await expect(run({ notice_response_due_date: '2026-03-31' })).rejects.toMatchObject({ code: 'TAX_NOTICE_INVALID_INPUT' });
    await expect(run({})).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { response_window_days: null, calculated_due_date: null, notice_response_due_date: null },
    });
    await expect(run({ notice_response_due_date: '2026-05-18' })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { notice_response_due_date: '2026-05-18', calculated_due_date: null },
    });
  });

  it('keeps A42 liability differences provisional and requires supporting evidence for review', async () => {
    const h = createDispatcherHarness();
    h.setStage(18);
    const run = (correctedTax: number, evidence: string[]) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a42-tax-change', agent_id: 'A42', scope: SCOPE, workflow_stage: 18,
      evidence_source_ids: evidence,
      payload: { original_tax_cents: 500, corrected_tax_cents: correctedTax, amendment_reason: 'Corrected input statement' },
    });
    await expect(run(350, [])).resolves.toMatchObject({ status: 'EVIDENCE_REQUIRED' });
    await expect(run(350, [DOC_1])).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { net_change_cents: -150, tax_liability_change_direction: 'DECREASE', amendment_filed: false },
      findings: [{ summary: expect.stringContaining('decrease in tax liability'), evidence_source_ids: [DOC_1] }],
    });
    await expect(run(500, [DOC_1])).resolves.toMatchObject({
      structured_data: { net_change_cents: 0, tax_liability_change_direction: 'UNCHANGED' },
    });
    await expect(run(600, [DOC_1])).resolves.toMatchObject({
      structured_data: { net_change_cents: 100, tax_liability_change_direction: 'INCREASE' },
    });
  });

  it('validates A43 draft fields and gives staff a recipient confirmation checklist', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (topic: string, items: unknown) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a43-communication-review', agent_id: 'A43', scope: SCOPE, workflow_stage: 2,
      evidence_source_ids: [], payload: { topic, requested_items: items },
    });
    await expect(run('Update\nSubject: Other', [])).rejects.toMatchObject({ code: 'COMMUNICATION_TOPIC_INVALID' });
    await expect(run('Update', ['W-2', 5])).rejects.toMatchObject({ code: 'COMMUNICATION_REQUESTED_ITEMS_INVALID' });
    await expect(run('Documents needed', [' W-2 '])).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: {
        draft_message: expect.stringContaining('secure Client Portal: W-2.'),
        recipient_confirmation_checklist: expect.arrayContaining(['Confirm the intended recipient is authorized for this case.']),
        outbound_sent: false, external_submission_allowed: false,
      },
    });
  });

  it('validates A44 slot instants and consolidates equivalent time zones before staff review', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (slots: unknown) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a44-appointment-options', agent_id: 'A44', scope: SCOPE, workflow_stage: 2,
      evidence_source_ids: [], payload: { preferred_slots_iso: slots },
    });
    for (const slot of ['2026-02-30T14:00:00Z', '2026-05-01T14:00:00', 123]) {
      await expect(run(['2026-05-01T14:00:00Z', slot])).rejects.toMatchObject({ code: 'APPOINTMENT_SLOTS_INVALID' });
    }
    await expect(run(['2026-05-01T15:00:00Z', '2026-05-01T10:00:00-04:00', '2026-05-01T14:00:00Z'])).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: {
        candidate_slots: ['2026-05-01T14:00:00.000Z', '2026-05-01T15:00:00.000Z'],
        calendar_booked: false,
      },
    });
  });

  it('validates A45 assignments and dates and produces a stable proposal deduplication key', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a45-task-proposal', agent_id: 'A45', scope: SCOPE, workflow_stage: 2,
      evidence_source_ids: [], payload: { task_title: 'Verify workpaper', due_date: '2026-12-01', ...payload },
    });
    await expect(run({ due_date: '2026-02-30' })).rejects.toMatchObject({ code: 'TASK_DUE_DATE_INVALID' });
    await expect(run({ assignee_role: 'client' })).rejects.toMatchObject({ code: 'TASK_ASSIGNEE_ROLE_INVALID' });
    const original = await run({});
    const key = original.structured_data.proposal_deduplication_key;
    expect(key).toMatch(/^[a-f0-9]{64}$/);
    await expect(run({ task_title: ' verify   workpaper ', assignee_role: 'accountant' })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { proposal_deduplication_key: key, task_persisted_authoritatively: false },
    });
    const rescheduled = await run({ due_date: '2026-12-02' });
    expect(rescheduled.structured_data.proposal_deduplication_key).not.toBe(key);
  });

  it('flags A46 deadlines from supplied case dates and escalates overdue obligations', async () => {
    const h = createDispatcherHarness();
    h.setStage(15);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a46-case-deadline', agent_id: 'A46', scope: SCOPE, workflow_stage: 15,
      evidence_source_ids: [DOC_1], payload: { as_of_date: '2026-04-20', ...payload },
    });
    await expect(run({})).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { primary_deadline: null, days_remaining: null },
    });
    await expect(run({ primary_deadline: '2026-02-30' })).rejects.toMatchObject({ code: 'DEADLINE_DATE_INVALID' });
    await expect(run({ primary_deadline: '2026-04-17' })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { days_remaining: -3, escalation_triggered: true },
    });
    await expect(run({ primary_deadline: '2026-05-05' })).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { days_remaining: 15, escalation_triggered: false },
    });
  });

  it('flags A47 subtotal discrepancies and rejects unsafe integer totals', async () => {
    const h = createDispatcherHarness();
    h.setStage(15);
    const run = (amounts: number[], expectedSubtotal?: number) => h.dispatcher.executeAgent('operations_exec', {
      request_id: 'a47-invoice-draft', agent_id: 'A47', scope: SCOPE, workflow_stage: 15,
      evidence_source_ids: [], payload: {
        line_items: amounts.map(amount => ({ description: 'Service fee', amount_cents: amount })),
        ...(expectedSubtotal === undefined ? {} : { expected_subtotal_cents: expectedSubtotal }),
      },
    });
    await expect(run([Number.MAX_SAFE_INTEGER, 1])).rejects.toMatchObject({ code: 'BILLING_SUBTOTAL_OUT_OF_RANGE' });
    await expect(run([1200], -1)).rejects.toMatchObject({ code: 'BILLING_EXPECTED_SUBTOTAL_INVALID' });
    await expect(run([1200, 300], 1400)).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      findings: [{ code: 'INVOICE_DRAFT_SUBTOTAL_DISCREPANCY' }],
      structured_data: { subtotal_cents: 1500, subtotal_variance_cents: 100, invoice_issued: false, payment_charged: false },
    });
    await expect(run([1200], 1200)).resolves.toMatchObject({
      findings: [{ code: 'INVOICE_DRAFT_PREPARED' }], structured_data: { subtotal_variance_cents: 0 },
    });
  });

  it('requires scoped evidence before proposing A48 reconciliation and keeps settled status for human confirmation', async () => {
    const h = createDispatcherHarness();
    h.setStage(15);
    const run = (paid: number, evidence: string[]) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a48-payment-reconciliation', agent_id: 'A48', scope: SCOPE, workflow_stage: 15,
      evidence_source_ids: evidence, payload: { invoice_total_cents: 1200, payments_received_cents: paid },
    });
    await expect(run(1200, [])).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { reconciliation_state: 'SUPPORTING_RECORDS_REQUIRED' },
    });
    await expect(run(1200, [DOC_1])).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { remaining_balance_cents: 0, settlement_verified: false },
      findings: [{ evidence_source_ids: [DOC_1] }],
    });
    await expect(run(1300, [DOC_1])).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { remaining_balance_cents: -100, reconciliation_state: 'OVERPAYMENT_CREDIT_REVIEW', refund_or_adjustment_posted: false },
    });
  });

  it('requires case evidence and staff verification before A49 archival lock', async () => {
    const h = createDispatcherHarness();
    h.setStage(18);
    const run = (evidence: string[]) => h.dispatcher.executeAgent('operations_exec', {
      request_id: 'a49-archive-evidence', agent_id: 'A49', scope: SCOPE, workflow_stage: 18,
      evidence_source_ids: evidence, payload: {
        signed_engagement_letter: true, final_return_copy: true, signed_form_8879: true,
        workpaper_index_complete: true, audit_trail_sealed: true,
      },
    });
    await expect(run([])).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { missing_artifacts: ['supporting_records_attached'], case_archived: false },
    });
    await expect(run([DOC_1])).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      findings: [{ code: 'ARCHIVE_PACKAGE_REVIEW_REQUIRED', evidence_source_ids: [DOC_1] }],
      structured_data: { missing_artifacts: [], case_archived: false },
    });
  });

  it('distinguishes missing A50 renewal inputs from confirmed empty lists', async () => {
    const h = createDispatcherHarness();
    h.setStage(18);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('operations_exec', {
      request_id: 'a50-renewal-checklist', agent_id: 'A50', scope: SCOPE, workflow_stage: 18,
      evidence_source_ids: [], payload,
    });
    await expect(run({ carryover_items: [] })).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED',
      structured_data: { missing_checklist_inputs: ['prior_year_document_types'] },
    });
    await expect(run({ carryover_items: ['Loss carryover', 7] })).rejects.toMatchObject({ code: 'RENEWAL_CHECKLIST_INVALID' });
    await expect(run({ carryover_items: [], prior_year_document_types: ['W-2', ' W-2 '] })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED',
      structured_data: { carryover_items: [], recurring_document_checklist: ['W-2'], renewal_engagement_created: false },
    });
  });

  it('distinguishes missing A51 audit counts from a sample with no reported gaps', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a51-audit-sample', agent_id: 'A51', scope: SCOPE, workflow_stage: 2,
      evidence_source_ids: [], payload,
    });
    await expect(run({})).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { total_events: null, missing_correlation: null },
    });
    await expect(run({ audit_event_count: 2, events_missing_correlation: 3 })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', findings: [{ code: 'AUDIT_TRAIL_COUNTS_INCONSISTENT' }],
    });
    await expect(run({ audit_event_count: 2, events_missing_correlation: 0, unlinked_decision_count: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', findings: [{ code: 'AUDIT_TRAIL_SAMPLE_NO_REPORTED_GAPS' }],
    });
  });

  it('requires complete A52 counts and escalates known deviations in partial samples', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a52-workflow-policy-sample', agent_id: 'A52', scope: SCOPE, workflow_stage: 2,
      evidence_source_ids: [], payload,
    });
    await expect(run({ skipped_stage_gates: -1 })).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { skipped_stage_gates: null, violations: null },
    });
    await expect(run({ unreviewed_disclosures: 1 })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { unreviewed_disclosures: 1, violations: null },
    });
    await expect(run({ maker_checker_violations: 0, skipped_stage_gates: 0, unreviewed_disclosures: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { violations: 0 },
    });
  });

  it('keeps A53 privacy findings count-only and distinguishes missing metadata', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a53-privacy-sample', agent_id: 'A53', scope: SCOPE, workflow_stage: 2, evidence_source_ids: [], payload,
    });
    await expect(run({ unmasked_pii_field_names: [], unencrypted_export_attempts: -1 })).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { unencrypted_export_attempts: null },
    });
    const alert = await run({ unmasked_pii_field_names: ['synthetic-private-value'] });
    expect(alert).toMatchObject({ status: 'REVIEW_REQUIRED', structured_data: { flagged_field_count: 1 } });
    expect(JSON.stringify(alert)).not.toContain('synthetic-private-value');
    await expect(run({ unmasked_pii_field_names: [], unencrypted_export_attempts: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', findings: [{ code: 'PRIVACY_SAMPLE_NO_REPORTED_ISSUES' }],
    });
  });

  it('requires complete A54 telemetry and escalates known alerts from partial samples', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a54-telemetry', agent_id: 'A54', scope: SCOPE, workflow_stage: 2, evidence_source_ids: [], payload,
    });
    await expect(run({ failed_auth_events_24h: -1 })).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { failed_auth_events_24h: null },
    });
    await expect(run({ failed_auth_events_24h: 25 })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { automated_lockout_executed: false },
    });
    await expect(run({ failed_auth_events_24h: 24, cross_tenant_attempts_24h: 0, prompt_injection_events_24h: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', findings: [{ code: 'SECURITY_SAMPLE_BELOW_ESCALATION' }],
    });
  });

  it('requires complete A55 access-review counts and escalates findings from partial samples', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a55-access-review', agent_id: 'A55', scope: SCOPE, workflow_stage: 2, evidence_source_ids: [], payload,
    });
    await expect(run({ staff_without_mfa: -1 })).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { staff_without_mfa: null },
    });
    await expect(run({ staff_without_mfa: 1 })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', findings: [{ severity: 'CRITICAL' }], structured_data: { permissions_mutated: false },
    });
    await expect(run({ expired_staff_credentials: 0, inactive_staff_with_active_cases: 0, staff_without_mfa: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', findings: [{ code: 'ACCESS_CONTROL_SAMPLE_NO_REPORTED_FINDINGS' }],
    });
  });

  it('requires complete A56 governance counters and escalates reported breaches', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a56-governance', agent_id: 'A56', scope: SCOPE, workflow_stage: 2, evidence_source_ids: [], payload,
    });
    await expect(run({ budget_breaches: -1 })).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { budget_breaches: null },
    });
    await expect(run({ budget_breaches: 1 })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { commissioning_changed: false },
    });
    await expect(run({ active_kill_switches: 1, unapproved_model_attempts: 0, budget_breaches: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', findings: [{ code: 'AI_GOVERNANCE_SAMPLE_NO_REPORTED_BREACHES' }],
      structured_data: { active_kill_switches: 1 },
    });
  });

  it('matches A57 claims to authorized case evidence and leaves substance to the reviewer', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (claims: unknown[]) => h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'a57-evidence-references', agent_id: 'A57', scope: SCOPE, workflow_stage: 2,
      evidence_source_ids: [DOC_1], payload: { claims },
    });
    await expect(run([])).resolves.toMatchObject({ status: 'EVIDENCE_REQUIRED' });
    await expect(run([null, { evidence_source_ids: [DOC_1, 'unresolved'] }, { authority_citations: ['Unverified reference'] }])).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED',
      structured_data: { supported_count: 0, unsupported_claims: [
        { reason: 'INVALID_CLAIM' }, { reason: 'EVIDENCE_REFERENCE_NOT_IN_AUTHORIZED_SET' }, { reason: 'AUTHORITY_CITATION_UNVERIFIED' },
      ] },
    });
    await expect(run([{ evidence_source_ids: [DOC_1] }])).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { supported_count: 1, claim_substance_verified: false },
    });
  });

  it('distinguishes incomplete A58 telemetry from a confirmed degraded sample', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (payload: Record<string, unknown>) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a58-health-sample', agent_id: 'A58', scope: SCOPE, workflow_stage: 2,
      evidence_source_ids: [], payload,
    });
    await expect(run({ database_ready: 'true', failed_jobs_count: -1 })).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { database_ready: null, failed_jobs: null },
    });
    await expect(run({ database_ready: false })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', findings: [{ severity: 'CRITICAL' }],
    });
    await expect(run({ http_5xx_count_1h: 1 })).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', findings: [{ severity: 'WARNING' }],
    });
    await expect(run({ database_ready: true, auth_ready: true, failed_jobs_count: 0, http_5xx_count_1h: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', findings: [{ code: 'SYSTEM_HEALTH_NOMINAL' }],
    });
  });

  it('requires usable A59 telemetry and preserves reported outages in conflicting samples', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (providers: unknown[]) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a59-provider-sample', agent_id: 'A59', scope: SCOPE, workflow_stage: 2,
      evidence_source_ids: [], payload: { providers },
    });
    await expect(run([])).resolves.toMatchObject({ status: 'EVIDENCE_REQUIRED' });
    await expect(run([{ name: 'MAIL' }, { name: 'https://internal.invalid', operational: true }])).resolves.toMatchObject({
      status: 'EVIDENCE_REQUIRED', structured_data: { operational_providers: [] },
    });
    await expect(run([{ name: 'MAIL', operational: false }, { name: 'mail', operational: true }])).resolves.toMatchObject({
      status: 'REVIEW_REQUIRED', structured_data: { unavailable_providers: ['MAIL'], sample_incomplete: true },
    });
    await expect(run([{ name: 'MAIL', operational: true }])).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { operational_providers: ['MAIL'], sample_incomplete: false },
    });
  });

  it('validates A60 workload counts and reports all stages tied for busiest', async () => {
    const h = createDispatcherHarness();
    h.setStage(2);
    const run = (counts: unknown) => h.dispatcher.executeAgent('admin_exec', {
      request_id: 'a60-workload', agent_id: 'A60', scope: SCOPE, workflow_stage: 2,
      evidence_source_ids: [], payload: { cases_by_stage: counts },
    });
    await expect(run({})).resolves.toMatchObject({ status: 'EVIDENCE_REQUIRED', structured_data: { total_cases: null } });
    await expect(run({ Intake: -1 })).rejects.toMatchObject({ code: 'WORKLOAD_STAGE_COUNTS_INVALID' });
    await expect(run({ Intake: Number.MAX_SAFE_INTEGER, Review: 1 })).rejects.toMatchObject({ code: 'WORKLOAD_TOTAL_OUT_OF_RANGE' });
    await expect(run({ Review: 4, Intake: 4, Filing: 0 })).resolves.toMatchObject({
      status: 'ADVISORY',
      structured_data: { total_cases: 8, bottleneck_stage: 'Intake', bottleneck_stages: ['Intake', 'Review'], bottleneck_case_count: 4 },
    });
    await expect(run({ Intake: 0 })).resolves.toMatchObject({
      status: 'ADVISORY', structured_data: { total_cases: 0, bottleneck_stages: [] },
    });
  });

  it('enforces domain-specific invariants across Batches 1–6 (A07 OCR gate, A14 balance, A17/A18 authority, OV-09/OV-10/OV-05)', async () => {
    const h = createDispatcherHarness();

    // Batch 1: A07 returns UNAVAILABLE_HUMAN_REVIEW_REQUIRED when OCR provider is unconfigured
    h.setStage(3);
    const a07Unconfigured = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a07-off',
      agent_id: 'A07',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [DOC_1],
      payload: {},
    });
    expect(a07Unconfigured.status).toBe('UNAVAILABLE_HUMAN_REVIEW_REQUIRED');

    // A07 with configured approved OCR provider validates lineage hashes
    h.setOcrConfig({
      configured: true,
      approved_provider_id: 'taxguard-ocr-approved',
      provider_version: '2.1.0',
      lineage_signing_enabled: true,
    });
    const a07Configured = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a07-on',
      agent_id: 'A07',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [DOC_1],
      payload: {
        provider_extractions: [
          { field_name: 'wages_box_1', value: '85000.00', source_id: DOC_1, source_hash: HASH_A, confidence: 0.99 },
        ],
      },
    });
    expect(a07Configured.status).toBe('ADVISORY');

    expect(a07Configured.structured_data).toMatchObject({
      lineage_verified: false,
      evidence_binding_verified: true,
    });
    const mismatched = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a07-mismatched-document',
      agent_id: 'A07',
      scope: SCOPE,
      workflow_stage: 3,
      evidence_source_ids: [DOC_1, DOC_2],
      payload: {
        provider_extractions: [
          { field_name: 'wages_box_1', value: '85000.00', source_id: DOC_2, source_hash: HASH_A, confidence: 0.99 },
        ],
      },
    });
    expect(mismatched.status).toBe('REVIEW_REQUIRED');
    expect(mismatched.structured_data).toMatchObject({
      extracted_fields: [],
      evidence_binding_verified: false,
      rejected_unverified_count: 1,
    });

    // Batch 2: A14 rejects unbalanced journals with 400 and never posts to ledger
    h.setStage(5);
    await expect(
      h.dispatcher.executeAgent('cpa_exec', {
        request_id: 'req-a14-bad',
        agent_id: 'A14',
        scope: SCOPE,
        workflow_stage: 5,
        evidence_source_ids: [],
        payload: {
          lines: [
            { account_code: '1010-Cash', debit_cents: 50000, credit_cents: 0 },
            { account_code: '4000-Revenue', debit_cents: 0, credit_cents: 40000 },
          ],
        },
      }),
    ).rejects.toMatchObject({ code: 'JOURNAL_ENTRY_UNBALANCED', status: 400 });

    await expect(h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a14-overflow',
      agent_id: 'A14',
      scope: SCOPE,
      workflow_stage: 5,
      evidence_source_ids: [],
      payload: { lines: [
        { account_code: '1010-Cash', debit_cents: Number.MAX_SAFE_INTEGER, credit_cents: 0 },
        { account_code: '1010-Cash', debit_cents: 1, credit_cents: 0 },
        { account_code: '4000-Revenue', debit_cents: 0, credit_cents: Number.MAX_SAFE_INTEGER },
        { account_code: '4000-Revenue', debit_cents: 0, credit_cents: 2 },
      ] },
    })).rejects.toMatchObject({ code: 'JOURNAL_ENTRY_TOTAL_OUT_OF_RANGE', status: 400 });

    const reconciliation = {
      request_id: 'req-a13-precision',
      agent_id: 'A13' as const,
      scope: SCOPE,
      workflow_stage: 5,
      evidence_source_ids: [],
      payload: {
        bank_ending_balance_cents: Number.MAX_SAFE_INTEGER,
        ledger_ending_balance_cents: Number.MAX_SAFE_INTEGER - 1,
        deposits_in_transit_cents: 2,
        outstanding_checks_cents: 2,
      },
    };
    const exact = await h.dispatcher.executeAgent('cpa_exec', reconciliation);
    expect(exact.structured_data).toMatchObject({ variance_cents: 1 });
    await expect(h.dispatcher.executeAgent('cpa_exec', {
      ...reconciliation,
      request_id: 'req-a13-invalid-adjustment',
      payload: { ...reconciliation.payload, deposits_in_transit_cents: '2' },
    })).rejects.toMatchObject({ code: 'ACCOUNTING_INVALID_CENT_AMOUNTS', status: 400 });

    h.setStage(6);
    await expect(h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a15-overflow',
      agent_id: 'A15',
      scope: SCOPE,
      workflow_stage: 6,
      evidence_source_ids: [],
      payload: {
        total_assets_cents: Number.MAX_SAFE_INTEGER,
        total_liabilities_cents: Number.MAX_SAFE_INTEGER,
        total_equity_cents: 2,
        total_revenue_cents: 100,
        total_expenses_cents: 10,
      },
    })).rejects.toMatchObject({ code: 'FINANCIAL_STATEMENT_INVALID_TOTALS', status: 400 });

    const bridge = {
      request_id: 'req-a16-exact',
      agent_id: 'A16' as const,
      scope: SCOPE,
      workflow_stage: 6,
      evidence_source_ids: [],
      payload: { book_net_income_cents: Number.MAX_SAFE_INTEGER, penalties_cents: 2, tax_depreciation_cents: 2 },
    };
    expect((await h.dispatcher.executeAgent('cpa_exec', bridge)).structured_data)
      .toMatchObject({ advisory_taxable_income_cents: Number.MAX_SAFE_INTEGER });
    await expect(h.dispatcher.executeAgent('cpa_exec', {
      ...bridge, request_id: 'req-a16-overflow', payload: { ...bridge.payload, tax_depreciation_cents: 0 },
    })).rejects.toMatchObject({ code: 'BOOK_TO_TAX_INVALID_ADJUSTMENTS', status: 400 });

    h.setStage(5);
    const a14Good = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a14-ok',
      agent_id: 'A14',
      scope: SCOPE,
      workflow_stage: 5,
      evidence_source_ids: [],
      payload: {
        lines: [
          { account_code: '1010-Cash', debit_cents: 50000, credit_cents: 0 },
          { account_code: '4000-Revenue', debit_cents: 0, credit_cents: 50000 },
        ],
      },
    });
    expect(a14Good.structured_data.posted_to_ledger).toBe(false);

    // Batch 3: A17 missing authority routes to EVIDENCE_REQUIRED
    h.setStage(8);
    const a17Missing = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a17-missing',
      agent_id: 'A17',
      scope: SCOPE,
      workflow_stage: 8,
      evidence_source_ids: [],
      payload: { tax_issue: 'Uncited deduction position', authority_citations: [] },
    });
    expect(a17Missing.status).toBe('EVIDENCE_REQUIRED');

    // Batch 4: A33 never auto-approves (OV-09), A38 keeps live e-file disabled (OV-10)
    h.setStage(12);
    const a33 = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a33',
      agent_id: 'A33',
      scope: SCOPE,
      workflow_stage: 12,
      evidence_source_ids: [],
      payload: { gross_income_cents: 5000000 },
    });
    expect(a33.structured_data).toMatchObject({
      risk_score: null,
      incomplete_inputs: ['disputed_position_cents', 'open_exceptions', 'has_foreign_reporting'],
      auto_approval_permitted: false,
      human_review_required: true,
    });

    h.setStage(17);
    const a38 = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a38',
      agent_id: 'A38',
      scope: SCOPE,
      workflow_stage: 17,
      evidence_source_ids: [],
      payload: { included_forms: ['FORM_1040'] },
    });
    expect(a38.structured_data.live_transmission_performed).toBe(false);

    // Batch 5: A43 never sends outbound comms, A47 never charges payments (OV-10)
    h.setStage(2);
    const a43 = await h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a43',
      agent_id: 'A43',
      scope: SCOPE,
      workflow_stage: 2,
      evidence_source_ids: [],
      payload: { topic: 'Missing 1099-INT', requested_items: ['1099-INT'] },
    });
    expect(a43.structured_data.outbound_sent).toBe(false);

    h.setStage(15);
    const a47 = await h.dispatcher.executeAgent('operations_exec', {
      request_id: 'req-a47',
      agent_id: 'A47',
      scope: SCOPE,
      workflow_stage: 15,
      evidence_source_ids: [],
      payload: { line_items: [{ description: 'Tax preparation fee', amount_cents: 45000 }] },
    });
    expect(a47.structured_data.payment_charged).toBe(false);

    // Batch 6: A55 never mutates permissions
    const a55 = await h.dispatcher.executeAgent('admin_exec', {
      request_id: 'req-a55',
      agent_id: 'A55',
      scope: SCOPE,
      workflow_stage: 1,
      evidence_source_ids: [],
      payload: { roles_checked: 6 },
    });
    expect(a55.structured_data.permissions_mutated).toBe(false);
  });

  it('honors the stage stop on the assigned case before loading evidence', async () => {
    const h = createDispatcherHarness();
    h.setStage(3);
    h.setKillSwitches({ global_stop: false, stopped_agents: [], stopped_stages: [3], stopped_tools: [] });
    await expect(h.dispatcher.executeAgent('cpa_exec', {
      request_id: 'req-a07-stage-stop',
      agent_id: 'A07',
      scope: SCOPE,
      workflow_stage: 2,
      evidence_source_ids: [DOC_1],
      payload: {},
    })).rejects.toMatchObject({ code: 'WORKFORCE_KILL_SWITCH_ACTIVE' });
    expect(h.evidenceLoads()).toBe(0);
  });

  it('enforces kill switches, cross-tenant denial, unauthorized roles, and raw secret/SSN payload blocking', async () => {
    const h = createDispatcherHarness();
    h.setStage(1);

    // Raw SSN blocked
    await expect(
      h.dispatcher.executeAgent('cpa_exec', {
        request_id: 'req-ssn',
        agent_id: 'A00',
        scope: SCOPE,
        workflow_stage: 1,
        evidence_source_ids: [],
        payload: { note: 'Taxpayer 123-45-6789' },
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_SENSITIVE_CONTENT_BLOCKED', status: 400 });

    // Raw document bytes key blocked
    await expect(
      h.dispatcher.executeAgent('cpa_exec', {
        request_id: 'req-raw',
        agent_id: 'A00',
        scope: SCOPE,
        workflow_stage: 1,
        evidence_source_ids: [],
        payload: { raw_document: 'JVBERi0xLjQ=' },
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_RAW_CONTENT_OR_SECRET_FORBIDDEN', status: 400 });

    // Cross-tenant denied
    await expect(
      h.dispatcher.executeAgent('other_tenant', {
        request_id: 'req-xt',
        agent_id: 'A00',
        scope: SCOPE,
        workflow_stage: 1,
        evidence_source_ids: [],
        payload: {},
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_CROSS_TENANT_DENIED', status: 403 });

    // Unauthorized role denied (operations staff cannot run Batch 6 admin agent A55)
    await expect(
      h.dispatcher.executeAgent('operations_exec', {
        request_id: 'req-role',
        agent_id: 'A55',
        scope: SCOPE,
        workflow_stage: 1,
        evidence_source_ids: [],
        payload: {},
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_ROLE_DENIED', status: 403 });

    // Global kill switch blocks execution
    h.setKillSwitches({
      global_stop: true,
      stopped_agents: [],
      stopped_stages: [],
      stopped_tools: [],
    });
    await expect(
      h.dispatcher.executeAgent('cpa_exec', {
        request_id: 'req-ks',
        agent_id: 'A00',
        scope: SCOPE,
        workflow_stage: 1,
        evidence_source_ids: [],
        payload: {},
      }),
    ).rejects.toMatchObject({ code: 'WORKFORCE_KILL_SWITCH_ACTIVE', status: 403 });
  });

  it('enforces approved server-side LLM gateway bridge policy, budgets, timeouts, schema validation, and unconfigured fallback', async () => {
    const config = {
      agent_id: 'A00' as const,
      prompt_id: 'taxguard-a00-routing',
      prompt_version: '1.0.0',
      model_id: 'approved-local-model',
      model_version: '2025-01',
      data_classification_limit: 'FINANCIAL_DATA' as const,
      token_budget: 1000,
      cost_budget_usd: 0.05,
      timeout_ms: 200,
    };

    // Unconfigured provider returns explicit UNAVAILABLE_HUMAN_REVIEW_REQUIRED
    const unconfigured = await invokeApprovedGateway({
      config,
      requestedDataClasses: ['FINANCIAL_DATA'],
      structuredInput: { case_stage: 1 },
      validateOutput: x => x as { recommendation: string },
      transport: null,
    });
    expect(unconfigured).toEqual({
      status: 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED',
      reason_code: 'AI_PROVIDER_NOT_CONFIGURED',
      human_review_required: true,
    });

    // Protected data classes refused
    await expect(
      invokeApprovedGateway({
        config,
        requestedDataClasses: ['SYSTEM_SECRET'],
        structuredInput: {},
        validateOutput: x => x,
        transport: null,
      }),
    ).rejects.toMatchObject({ code: 'AI_PROTECTED_DATA_DENIED', status: 403 });

    // Budget exceeded fails safely to UNAVAILABLE_HUMAN_REVIEW_REQUIRED
    const overBudget = await invokeApprovedGateway({
      config,
      requestedDataClasses: ['FINANCIAL_DATA'],
      structuredInput: {},
      validateOutput: x => x,
      transport: {
        provider: 'approved-test-gw',
        async invoke() {
          return { raw_text: '{"ok":true}', tokens_used: 5000, estimated_cost_usd: 0.01 };
        },
      },
    });
    expect(overBudget.status).toBe('UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
    if (overBudget.status === 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED') {
      expect(overBudget.reason_code).toBe('AI_PROVIDER_BUDGET_EXCEEDED');
    }

    // Invalid output fails safely to UNAVAILABLE_HUMAN_REVIEW_REQUIRED
    const invalidOutput = await invokeApprovedGateway({
      config,
      requestedDataClasses: ['FINANCIAL_DATA'],
      structuredInput: {},
      validateOutput: (parsed): { summary: string } => {
        if (!parsed || typeof (parsed as any).summary !== 'string') throw new Error('bad');
        return parsed as { summary: string };
      },
      transport: {
        provider: 'approved-test-gw',
        async invoke() {
          return { raw_text: '{"wrong":1}', tokens_used: 120, estimated_cost_usd: 0.005 };
        },
      },
    });
    expect(invalidOutput.status).toBe('UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
    if (invalidOutput.status === 'UNAVAILABLE_HUMAN_REVIEW_REQUIRED') {
      expect(invalidOutput.reason_code).toBe('AI_PROVIDER_INVALID_OUTPUT');
    }

    // Valid response passes schema validation
    const ok = await invokeApprovedGateway<{ summary: string }>({
      config,
      requestedDataClasses: ['FINANCIAL_DATA'],
      structuredInput: { case_stage: 1 },
      validateOutput: (parsed): { summary: string } => {
        if (!parsed || typeof (parsed as any).summary !== 'string') throw new Error('bad');
        return parsed as { summary: string };
      },
      transport: {
        provider: 'approved-test-gw',
        async invoke() {
          return { raw_text: '{"summary":"Advisory routing prepared"}', tokens_used: 150, estimated_cost_usd: 0.004 };
        },
      },
    });
    expect(ok.status).toBe('OK');
    if (ok.status === 'OK') {
      expect(ok.data.summary).toBe('Advisory routing prepared');
    }
  });
});
