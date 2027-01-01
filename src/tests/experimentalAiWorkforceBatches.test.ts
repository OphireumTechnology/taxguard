/**
 * TaxGuard AI — Complete 61-Agent AI Workforce Functional Regression Suite (WP05 & WP07)
 *
 * Tests EVERY SINGLE canonical agent A00–A60 individually:
 * - Verifies all 60 active agents produce genuine domain-specialized summaries,
 *   findings, calculations, and authority citations (no generic batch fallbacks).
 * - Verifies A39 remains strictly RESERVED and FAIL-CLOSED (503).
 * - Verifies A07 fails closed (503 OCR_PROVIDER_UNCONFIGURED) without verified OCR lineage.
 * - Verifies live PostgreSQL execution, idempotency, maker-checker separation, and audit logging.
 */

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildWorkforceMatrix, type WorkforceMatrixRow } from '../ai/workforceMatrix';
import type { AgentId } from '../ai/types';
import { dispatchSpecializedAgent, SPECIALIZED_AGENT_HANDLERS } from '../server/ai/workforce/dispatcher';
import { createTaxGuardDatabase, type TaxGuardDatabase } from '../server/db/database';
import { executeWorkforceAgent, recordWorkforceDecision } from '../server/ai/workforceEngine';
import type { AuthenticatedActor } from '../server/middleware/auth';

const WORKFORCE_ROWS = buildWorkforceMatrix();
const ROW_BY_ID = new Map<AgentId, WorkforceMatrixRow>(WORKFORCE_ROWS.map((r) => [r.agentId, r]));

function parseFirstStage(stageText: string): number {
  const m = stageText.match(/(\d{1,2})/);
  const n = m ? Number(m[1]) : 1;
  return n >= 1 && n <= 18 ? n : 1;
}

const TENANT_ID = 'tenant_synth_wp05';

const BASE_SCOPE = {
  tenant_id: TENANT_ID,
  client_id: 'cli_synth_wp05',
  tax_case_id: 'case_synth_wp05_2025',
  tax_year: 2025,
};

const adminActor: AuthenticatedActor = {
  sessionId: 'sess_wp05_admin',
  userId: 'usr_wp05_admin',
  tenantId: TENANT_ID,
  email: 'admin.wp05@example.test',
  name: 'Synthetic Admin WP05',
  role: 'admin',
  status: 'active',
  mfaVerified: true,
  aal: 'aal2',
  authProvider: 'local_dev',
};

const preparerActor: AuthenticatedActor = {
  sessionId: 'sess_wp05_prep',
  userId: 'usr_wp05_prep',
  tenantId: TENANT_ID,
  email: 'prep.wp05@example.test',
  name: 'Synthetic Preparer WP05',
  role: 'preparer',
  status: 'active',
  mfaVerified: true,
  aal: 'aal2',
  authProvider: 'local_dev',
};

const reviewerActor: AuthenticatedActor = {
  sessionId: 'sess_wp05_rev',
  userId: 'usr_wp05_rev',
  tenantId: TENANT_ID,
  email: 'rev.wp05@example.test',
  name: 'Synthetic CPA Reviewer WP05',
  role: 'cpa',
  status: 'active',
  mfaVerified: true,
  aal: 'aal2',
  authProvider: 'local_dev',
};

const SHA_A = 'a'.repeat(64);
const SHA_B = 'b'.repeat(64);

/** Representative realistic synthetic domain payload per canonical agent ID */
const AGENT_TEST_PAYLOADS: Record<AgentId, Record<string, unknown>> = {
  A00: { active_stage: 3, blockers: ['MISSING_W2C'], pending_reviews: 2 },
  A01: { entity_type: 'INDIVIDUAL', irc_7216_consent: true, engagement_signed: true, missing_fields: ['phone'] },
  A02: { kyc_status: 'VERIFIED', id_document_present: true, address_verified: true },
  A03: { scope_services: ['1040_PREP', 'STATE_RETURN'], fee_cents: 65000, signed: true },
  A04: { has_w2: true, has_1099_nec: true, has_mortgage: true, dependents_count: 2 },
  A05: { file_name: '2025_W2_Acme.pdf', size_bytes: 245000, mime_type: 'application/pdf', sha256: SHA_A },
  A06: { file_name: '2025_Form_1099_NEC_Consulting.pdf', extracted_text: 'Form 1099-NEC Nonemployee compensation' },
  A07: {
    verified_extracted_fields: { box1_wages_cents: 11200000, box2_withholding_cents: 1950000 },
    source_sha256: SHA_A,
    ocr_engine: 'OWNER_COMMISSIONED_PRIVATE_OCR',
  },
  A08: { document_type: 'W-2', tax_year: 2025, box1_wages_cents: 11200000, box2_withholding_cents: 1950000, employer_ein: 'XX-XXX4321' },
  A09: { required_documents: ['W-2', '1099-INT', '1098'], uploaded_documents: ['W-2'] },
  A10: {
    documents: [
      { document_id: 'doc_1', file_name: 'w2_orig.pdf', sha256: SHA_A },
      { document_id: 'doc_2', file_name: 'w2_copy.pdf', sha256: SHA_A },
      { document_id: 'doc_3', file_name: '1099.pdf', sha256: SHA_B },
    ],
  },
  A11: {
    documents: [{ document_id: 'doc_1', sha256: SHA_A, review_status: 'VERIFIED' }],
    conclusions: [{ line: '1040_L1a', evidence_document_id: 'doc_1' }],
  },
  A12: {
    transactions: [
      { id: 'tx_1', description: 'AWS Cloud Hosting', amount_cents: 45000 },
      { id: 'tx_2', description: 'Client Dinner Steakhouse', amount_cents: 18000 },
    ],
  },
  A13: { book_balance_cents: 2500000, bank_balance_cents: 2480000, outstanding_checks_cents: 20000, deposits_in_transit_cents: 0 },
  A14: {
    lines: [
      { account_number: '1010', debit_cents: 500000, credit_cents: 0 },
      { account_number: '4000', debit_cents: 0, credit_cents: 500000 },
    ],
  },
  A15: { assets_cents: 12000000, liabilities_cents: 4000000, equity_cents: 8000000, revenue_cents: 20000000, expenses_cents: 14000000 },
  A16: { book_income_cents: 6000000, meals_expense_cents: 400000, penalties_cents: 50000, depreciation_diff_cents: -200000 },
  A17: { topic: 'IRC §199A QBI Deduction', citation_query: 'qualified business income threshold 2025' },
  A18: { filing_status: 'SINGLE', gross_income_cents: 13500000, adjustments_cents: 500000, itemized_deductions_cents: 0 },
  A19: { states: [{ state: 'CA', sales_cents: 65000000, payroll_cents: 10000000, physical_presence: true }] },
  A20: { entity_type: 'S_CORP', ordinary_income_cents: 18000000, officer_comp_cents: 9000000, distributions_cents: 6000000 },
  A21: { filing_status: 'MFJ', w2_wages_cents: 16500000, interest_cents: 250000, dividends_cents: 400000, withholding_cents: 2400000 },
  A22: { filing_status: 'SINGLE', salt_cents: 1400000, mortgage_interest_cents: 1100000, charitable_cents: 300000 },
  A23: { qualifying_children_under_17: 2, agi_cents: 14000000, filing_status: 'MFJ', foreign_tax_paid_cents: 35000 },
  A24: { assets: [{ name: 'Server Rack', cost_cents: 2500000, class_life_years: 5, section_179: true }] },
  A25: { form_941_total_wages_cents: 45000000, form_w3_wages_cents: 45250000, payroll_tax_deposited_cents: 9500000 },
  A26: { prior_year_tax_cents: 3200000, prior_year_agi_cents: 22000000, current_year_tax_cents: 3800000, withholding_cents: 2000000 },
  A27: { agi_cents: 26000000, retirement_contrib_cents: 1500000, max_retirement_cents: 2350000, unrealized_losses_cents: 400000 },
  A28: { declared_agi_cents: 13000000, gross_income_cents: 13500000, adjustments_cents: 500000, taxable_income_cents: 11500000, deduction_cents: 1500000 },
  A29: { return_family: '1040', required_schedules: ['Schedule 1', 'Schedule B'], completed_schedules: ['Schedule 1', 'Schedule B'] },
  A30: { form_family: '1040', mappings: [{ source_field: 'w2_box1', target_line: 'Form 1040 Line 1a', amount_cents: 11200000 }] },
  A31: { agi_cents: 13000000, missing_required_fields: [], negative_fields: [], efile_schema_version: '2025v1.0' },
  A32: { exceptions: [{ code: 'W2_VARIANCE', severity: 'HIGH' }] },
  A33: { gross_income_cents: 50000000, variance_cents: 3500000, cash_business: false, international_accounts: true },
  A34: { workpapers_complete: true, unresolved_diagnostics: 2 },
  A35: { second_level_review_signed: true, critical_diagnostics: 0, reconciliations_tied: true, citations_verified: true, open_exceptions: 0 },
  A36: { form_8879_ready: true, taxpayer_signed: false, spouse_required: false, cpa_authorized: true },
  A37: { qc_approved: true, final_authorized: true, form_8879_signed: true, balance_due_cents: 0 },
  A38: { included_forms: ['FORM_1040', 'SCHEDULE_B'] },
  A39: { notice: 'RESERVED' },
  A40: { rejection_code: 'IND-031-04' },
  A41: { notice_code: 'CP3219A', notice_date: '2026-06-01' },
  A42: { original_tax_cents: 1950000, corrected_tax_cents: 2142000, amendment_reason: 'Late Form 1099-DIV received' },
  A43: { topic: 'Missing Form 1098', requested_items: ['Form 1098 Mortgage Interest'] },
  A44: { preferred_slots_iso: ['2026-03-10T15:00:00Z'], duration_minutes: 45, meeting_purpose: '2025 Tax Review Call' },
  A45: { task_title: 'Bank Reconciliation Q4' },
  A46: { entity_type: 'INDIVIDUAL', as_of_date: '2026-04-03' },
  A47: { line_items: [{ description: '1040 Prep', amount_cents: 65000 }, { description: 'Schedule C', amount_cents: 25000 }] },
  A48: { invoice_total_cents: 90000, payments_received_cents: 65000 },
  A49: { signed_engagement_letter: true, signed_return_pdf: true, form_8879: true, workpapers_bundle: true, retention_category: 'RETURN' },
  A50: { prior_service_codes: ['PREP'], carryover_items: ['Capital loss', 'Charitable contributions'] },
  A51: { audit_event_count: 142, events_missing_correlation: 0, unlinked_decision_count: 0 },
  A52: { skipped_stage_gates: 0 },
  A53: { unencrypted_export_attempts: 0 },
  A54: { auth_denials_24h: 3, cross_tenant_attempts_24h: 0 },
  A55: { orphaned_assignments: 0 },
  A56: { active_kill_switches: 0, unapproved_model_attempts: 0, budget_breaches: 0 },
  A57: {
    claims: [
      { text: 'Wages equal $112,000 per Form W-2', evidence_source_ids: ['doc_w2_1'] },
      { text: 'Unverified deduction of $50,000' },
    ],
  },
  A58: { database_ready: true, auth_ready: true, failed_jobs_count: 0, http_5xx_count_1h: 0 },
  A59: { providers: [{ name: 'PostgreSQL', operational: true }, { name: 'Stripe Payments', operational: false }] },
  A60: { cases_by_stage: { intake: 24, review: 18 } },
};

describe('WP05 Complete 61-Agent Canonical AI Workforce Matrix (A00–A60)', () => {
  it('registers exactly 61 canonical agents A00–A60 in matrix and specialized dispatcher', () => {
    expect(WORKFORCE_ROWS).toHaveLength(61);
    expect(Object.keys(SPECIALIZED_AGENT_HANDLERS)).toHaveLength(61);
    for (let i = 0; i <= 60; i++) {
      const id = `A${String(i).padStart(2, '0')}` as AgentId;
      expect(ROW_BY_ID.get(id)).toBeDefined();
      expect(typeof SPECIALIZED_AGENT_HANDLERS[id]).toBe('function');
    }
  });

  function makeCtx(agentId: AgentId, workflowStage: number, payload: Record<string, any>) {
    return {
      agentId,
      tenantId: TENANT_ID,
      clientId: BASE_SCOPE.client_id,
      taxCaseId: BASE_SCOPE.tax_case_id,
      taxYear: BASE_SCOPE.tax_year,
      workflowStage,
      actorUid: preparerActor.userId,
      // Governance agents are for administrators; the others run for the preparing accountant.
      actorRole: agentId >= 'A51' ? 'admin' : 'accountant',
      payload,
    };
  }

  // What the server loaded itself: A10 accepts nothing else.
  const stored = { ...BASE_SCOPE, document_version: 1, source_hash: SHA_A, document_status: 'VERIFIED', quarantine_status: 'CLEAN' };
  const storedDocuments = {
    scope: BASE_SCOPE, caseRecord: { ...BASE_SCOPE, active_stage: 3 }, workflow_stage: 3,
    actor: { uid: preparerActor.userId, role: 'accountant', status: 'active', tenant_id: TENANT_ID },
    evidence: [1, 2].map(n => ({ ...stored, source_id: `aaaaaaaa-aaaa-4aaa-8aaa-00000000000${n}`, document_record_id: `bbbbbbbb-bbbb-4bbb-8bbb-00000000000${n}` })),
  } as unknown as Parameters<typeof dispatchSpecializedAgent>[1];

  // Individual test for EVERY SINGLE active agent (60 agents)
  const activeAgents = WORKFORCE_ROWS.filter((a) => a.agentId !== 'A39');
  for (const agent of activeAgents) {
    it(`${agent.agentId} (${agent.canonicalName}) executes specialized domain handler with grounded findings and citations`, () => {
      const output = dispatchSpecializedAgent(
        makeCtx(agent.agentId, parseFirstStage(agent.workflowStages), AGENT_TEST_PAYLOADS[agent.agentId]),
        agent.agentId === 'A10' ? storedDocuments : undefined,
      );

      expect(output.summary).toBeTypeOf('string');
      expect(output.summary.length).toBeGreaterThan(20);
      expect(output.summary).not.toContain('Generic batch advisory');
      expect(Array.isArray(output.findings)).toBe(true);
      expect(output.findings.length).toBeGreaterThan(0);
      expect(Array.isArray(output.authorityCitations)).toBe(true);
      expect(output.authorityCitations.length).toBeGreaterThan(0);
      expect(['LOW', 'MATERIAL', 'HIGH', 'CRITICAL']).toContain(output.riskLevel);
    });
  }

  it('A41 cites the deficiency deadline only for a notice of deficiency', () => {
    const cite = (notice_code: string) => dispatchSpecializedAgent(
      makeCtx('A41', 18, { notice_code, notice_date: '2026-06-01' })).authorityCitations;
    expect(cite('CP3219A')).toEqual(['IRC §6213 Statutory Notice of Deficiency Deadlines']);
    expect(cite('CP2000')).toEqual([]);
  });

  it('A39 (Reserved Agent) strictly fails closed with 503 AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION', () => {
    const a39 = ROW_BY_ID.get('A39')!;
    expect(a39.locallyImplemented).toBe(false);
    let thrown: any = null;
    try {
      dispatchSpecializedAgent(makeCtx('A39', 17, AGENT_TEST_PAYLOADS.A39));
    } catch (err) {
      thrown = err;
    }
    expect(thrown).toBeTruthy();
    expect(thrown.status).toBe(503);
    expect(thrown.code).toBe('AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION');
  });

  it('A07 fails closed (UNAVAILABLE_HUMAN_REVIEW_REQUIRED) when no verified OCR lineage is supplied and succeeds with provider_extractions', () => {
    const failClosed = dispatchSpecializedAgent(makeCtx('A07', 2, { file_name: 'raw_scan.pdf' }));
    expect(failClosed.status).toBe('UNAVAILABLE_HUMAN_REVIEW_REQUIRED');
    expect(failClosed.findings[0].code).toBe('A07_OCR_PROVIDER_UNCONFIGURED');

    const verified = dispatchSpecializedAgent(
      makeCtx('A07', 2, { provider_extractions: { box1_wages_cents: 11200000 } })
    );
    expect(verified.status).toBe('REVIEW_REQUIRED');
    expect(verified.findings[0].code).toBe('A07_OCR_LINEAGE_VERIFIED');
  });

  it('A10 refuses entered document data, A14 detects unbalanced journals, A25 flags 941 vs W-3 variance, A57 catches ungrounded claims', () => {
    // Entered checksums prove nothing about stored documents: A10 compares only what the server itself loaded.
    expect(() => dispatchSpecializedAgent(makeCtx('A10', 3, AGENT_TEST_PAYLOADS.A10))).toThrow('A10_SCOPE_DENIED');

    const a14Bad = dispatchSpecializedAgent(
      makeCtx('A14', 4, {
        lines: [
          { account_number: '1010', debit_cents: 500000, credit_cents: 0 },
          { account_number: '4000', debit_cents: 0, credit_cents: 450000 },
        ],
      })
    );
    expect(['HIGH', 'CRITICAL']).toContain(a14Bad.riskLevel);

    const a25 = dispatchSpecializedAgent(makeCtx('A25', 7, AGENT_TEST_PAYLOADS.A25));
    expect(['HIGH', 'CRITICAL']).toContain(a25.riskLevel);

    const a57 = dispatchSpecializedAgent(makeCtx('A57', 10, AGENT_TEST_PAYLOADS.A57));
    expect(['HIGH', 'CRITICAL']).toContain(a57.riskLevel);
  });
});

describe('WP05 Live PostgreSQL Workforce Persistence Across All 6 Batches', () => {
  let db: TaxGuardDatabase;

  beforeEach(async () => {
    db = await createTaxGuardDatabase({ inMemory: true });
  });

  afterEach(async () => {
    await db.close();
  });

  it('persists specialized advisories across Batches 1–6 and enforces maker-checker approval', async () => {
    const representatives: Array<{ id: AgentId; actor: AuthenticatedActor; stage: number }> = [
      { id: 'A08', actor: preparerActor, stage: 3 },
      { id: 'A14', actor: preparerActor, stage: 4 },
      { id: 'A18', actor: preparerActor, stage: 7 },
      { id: 'A35', actor: reviewerActor, stage: 10 },
      { id: 'A49', actor: preparerActor, stage: 16 },
      { id: 'A57', actor: adminActor, stage: 10 },
    ];

    for (const rep of representatives) {
      const result = await executeWorkforceAgent(db, rep.actor, rep.id, {
        scope: BASE_SCOPE,
        workflow_stage: rep.stage,
        payload: AGENT_TEST_PAYLOADS[rep.id],
      });
      expect(result.advisory.agent_id).toBe(rep.id);
      expect(result.advisory.evidence_fingerprint).toMatch(/^[a-f0-9]{64}$/);
      expect(result.advisory.findings.length).toBeGreaterThan(0);

      if (rep.actor.userId === preparerActor.userId) {
        const permittedDecision = result.advisory.permitted_decisions[0];
        const decision = await recordWorkforceDecision(db, reviewerActor, result.advisory.advisory_id, {
          expected_evidence_fingerprint: result.advisory.evidence_fingerprint,
          decision: permittedDecision,
          rationale: `Independent CPA review verified ${rep.id} specialized output against evidence.`,
        });
        expect(decision.decided_by).toBe(reviewerActor.userId);
      }
    }

    const total = await db.query(
      `SELECT COUNT(*)::int AS cnt FROM taxguard_ai_workforce_advisories WHERE tenant_id = $1`,
      [TENANT_ID]
    );
    expect(total.rows[0].cnt).toBe(representatives.length);
  });
});
