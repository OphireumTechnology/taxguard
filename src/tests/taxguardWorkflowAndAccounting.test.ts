import { requireStageEvidence } from '../server/taxguard/postgresStageEvidence';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbClient } from '../server/db/postgres';
import { createPgAdapter } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { LedgerService } from '../server/accounting/ledgerService';
import { TaxCalculationEngine } from '../server/tax/taxCalculationEngine';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { MonitoringAndRolloverService } from '../server/operations/monitoringAndRolloverService';

describe('WP 23.4, 23.5 & 23.7: 18-Stage Workflow, Maker-Checker, Double-Entry Ledger, Deterministic Tax & Atomic Rollover', () => {
  let db: DbClient;
  let ledger: LedgerService;
  let taxEngine: TaxCalculationEngine;
  let workflow: LiveWorkflowRepository;
  let monitor: MonitoringAndRolloverService;

  beforeAll(async () => {
    db = await createPgAdapter({ pgliteDir: 'memory://' });
    await ensureSchema(db);
    await seedDatabase(db);
    ledger = new LedgerService(db);
    taxEngine = new TaxCalculationEngine(db);
    workflow = new LiveWorkflowRepository(db);
    monitor = new MonitoringAndRolloverService(db);
  });

  afterAll(async () => {
    await db.close();
  });

  it('enforces double-entry SUM(debits)=SUM(credits), reversals, trial balance, and period locks', async () => {
    const coa = await ledger.listChartOfAccounts(DEFAULT_TENANT_ID, 'CLIENT-1001');
    const cash = coa.find((a) => a.accountCode === '1000')!;
    const rev = coa.find((a) => a.accountCode === '4000')!;
    const exp = coa.find((a) => a.accountCode === '6100')!;

    // 1. Imbalanced entry must fail
    await expect(
      ledger.postJournalEntry({
        tenantId: DEFAULT_TENANT_ID,
        clientId: 'CLIENT-1001',
        taxYear: 2025,
        entryDate: '2025-11-10',
        memo: 'Imbalanced test',
        actorUid: 'usr-bookkeeper-01',
        actorRole: 'bookkeeper',
        lines: [
          { accountId: cash.accountId, debitAmount: 500, creditAmount: 0 },
          { accountId: rev.accountId, debitAmount: 0, creditAmount: 450 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'UNBALANCED_JOURNAL_ENTRY', status: 400 });

    // 2. Post two balanced entries
    const je1 = await ledger.postJournalEntry({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      entryDate: '2025-11-10',
      memo: 'Consulting invoice collected',
      actorUid: 'usr-bookkeeper-01',
      actorRole: 'bookkeeper',
      lines: [
        { accountId: cash.accountId, debitAmount: 10000, creditAmount: 0 },
        { accountId: rev.accountId, debitAmount: 0, creditAmount: 10000 },
      ],
    });
    expect(je1.status).toBe('DRAFT');
    const reviewer = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', actorUid: 'usr-reviewer-01', actorRole: 'reviewer' };
    expect((await ledger.approveJournalEntry({ ...reviewer, entryId: je1.entryId })).status).toBe('POSTED');
    // The preparer drafts and a different reviewer posts; both steps are audited under their own names.
    const entryAudit = await db.query(
      `SELECT action, actor_uid FROM taxguard_audit_log WHERE tenant_id = $1 AND client_id = $2 AND target_id = $3 ORDER BY action`,
      [DEFAULT_TENANT_ID, 'CLIENT-1001', je1.entryId],
    );
    expect(entryAudit.rows).toEqual([
      { action: 'JOURNAL_ENTRY_DRAFTED', actor_uid: 'usr-bookkeeper-01' },
      { action: 'JOURNAL_ENTRY_POSTED', actor_uid: 'usr-reviewer-01' },
    ]);

    const je2 = await ledger.postJournalEntry({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      entryDate: '2025-11-12',
      memo: 'Software subscription',
      actorUid: 'usr-bookkeeper-01',
      actorRole: 'bookkeeper',
      lines: [
        { accountId: exp.accountId, debitAmount: 1200, creditAmount: 0 },
        { accountId: cash.accountId, debitAmount: 0, creditAmount: 1200 },
      ],
    });

    await ledger.approveJournalEntry({ ...reviewer, entryId: je2.entryId });

    // 3. Reversal entry works cleanly
    const revJe = await ledger.reverseJournalEntry({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      entryId: je2.entryId,
      reason: 'Duplicate expense entry corrected',
      actorUid: 'usr-reviewer-01',
      actorRole: 'reviewer',
    });
    expect(revJe.status).toBe('REVERSED');

    // 4. Trial Balance, P&L & Balance Sheet tie out
    const stmts = await ledger.getTrialBalanceAndStatements(DEFAULT_TENANT_ID, 'CLIENT-1001', 2025);
    expect(stmts.trialBalance.totalDebits).toBe(stmts.trialBalance.totalCredits);
    expect(stmts.profitAndLoss.netIncome).toBe('10000.00');
    expect(stmts.balanceSheet.totalAssets).toBe('10000.00');
    expect(stmts.balanceSheet.balanced).toBe(true);

    // 5. Bank reconciliation matches statement to book
    const recon = await ledger.createOrFinalizeReconciliation({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      category: 'Operating Checking',
      statementBalance: 10000,
      bookBalance: 10000,
      actorUid: 'usr-bookkeeper-01',
      actorRole: 'bookkeeper',
    });
    expect(recon.status).toBe('BALANCED');
    expect((await ledger.finalizeReconciliation({ ...reviewer, reconciliationId: recon.reconciliationId })).status).toBe('FINALIZED');
    expect(recon.variance).toBe(0);

    // 6. Closed period blocks additional postings until reopened
    await ledger.setPeriodStatus({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      periodKey: '2025-12',
      action: 'close',
      actorUid: 'usr-bookkeeper-01',
      actorRole: 'bookkeeper',
    });

    await expect(
      ledger.postJournalEntry({
        tenantId: DEFAULT_TENANT_ID,
        clientId: 'CLIENT-1001',
        taxYear: 2025,
        entryDate: '2025-12-20',
        memo: 'Should block in closed period',
        actorUid: 'usr-bookkeeper-01',
        actorRole: 'bookkeeper',
        lines: [
          { accountId: cash.accountId, debitAmount: 100, creditAmount: 0 },
          { accountId: rev.accountId, debitAmount: 0, creditAmount: 100 },
        ],
      }),
    ).rejects.toMatchObject({ code: 'ACCOUNTING_PERIOD_CLOSED', status: 409 });
  });

  it('computes deterministic Form 1040 (2025), Form 1120-S, and Form 1065 calculations with source lineage', async () => {
    await workflow.addCertifiedTaxFact({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      category: 'wages',
      subcategory: 'Form W-2',
      description: 'Primary Employer W-2',
      amount: 120000,
      actorUid: 'usr-staff-01',
      actorRole: 'accountant',
    });

    for (const [category, amount] of [['business_income', 40000], ['withholding', 24000]] as const) {
      await workflow.addCertifiedTaxFact({ tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025, category,
        subcategory: 'Synthetic', description: `Synthetic ${category}`, amount, actorUid: 'usr-staff-01', actorRole: 'accountant' });
    }

    const out1040 = await taxEngine.calculateFromCertifiedRecords({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      formType: '1040',
      filingStatus: 'SINGLE',
      actorUid: 'usr-staff-01',
      actorRole: 'accountant',
    });

    const calc1040 = out1040.calculation as Record<string, any>;
    expect(calc1040.wagesSalariesTips).toBe(120000);
    expect(calc1040.selfEmploymentTax).toBeGreaterThan(5000);
    expect(calc1040.qbiDeduction).toBeGreaterThan(7000);
    expect(calc1040.taxCalculated).toBeGreaterThan(20000);
    expect(out1040.sourceLineage.length).toBeGreaterThanOrEqual(1);

    // Form 1120-S derived from posted ledger P&L ($10,000 net income) + override support
    const sCorpFromLedger = await taxEngine.calculateFromCertifiedRecords({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      formType: '1120-S',
      actorUid: 'usr-staff-01',
      actorRole: 'accountant',
    });
    expect((sCorpFromLedger.calculation as Record<string, any>).ordinaryBusinessIncome).toBe(10000);

    const partner = await taxEngine.calculateFromCertifiedRecords({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2024,
      formType: '1065',
      businessIncome: 200000,
      actorUid: 'usr-staff-01',
      actorRole: 'accountant',
    });
    const partnerCalc = partner.calculation as Record<string, any>;
    expect(partnerCalc.ordinaryBusinessIncome).toBe(200000);
    expect(partnerCalc.scheduleK1OrdinaryIncome).toBe(200000);
  });

  it('rejects malformed commands, non-adjacent advances and invalid resumes without changing the case', async () => {
    const scope = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025 };
    const read = () => workflow.getFullStageSnapshot(scope.tenantId, scope.clientId, scope.taxYear);
    const before = await read();
    const command = { ...scope, actorUid: 'usr-staff-01', actorRole: 'accountant',
      targetStage: before.activeStage, action: 'advance' as const };
    for (const targetStage of [1, before.activeStage, before.activeStage + 2, 2.5, NaN]) {
      await expect(workflow.transitionStage({ ...command, targetStage })).rejects.toMatchObject({
        code: Number.isInteger(targetStage) ? 'STAGE_TRANSITION_FORBIDDEN' : 'INVALID_STAGE',
      });
    }
    await expect(workflow.transitionStage({ ...command, action: 'other' as never })).rejects.toMatchObject({ code: 'INVALID_ACTION' });
    await expect(workflow.transitionStage({ ...command, action: 'resume' })).rejects.toMatchObject({ code: 'CASE_NOT_ON_HOLD' });
    expect((await read()).rowVersion).toBe(before.rowVersion);
  });

  it('checks persisted evidence for each stage, including unavailable provider and archive evidence', async () => {
    await db.withTransaction(async tx => {
      for (const stage of [2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17]) {
        await expect(requireStageEvidence(tx, stage, DEFAULT_TENANT_ID, 'synthetic-empty', 2025))
          .rejects.toMatchObject({ code: stage === 10 ? 'APPROVAL_GATE_REQUIRED' : 'STAGE_EVIDENCE_REQUIRED' });
      }
    });
  });

  it('enforces 18-stage progression, optimistic locking, Maker-Checker separation, Stage 10 approval seal, and Atomic Rollover', async () => {
    const snap0 = await workflow.getFullStageSnapshot(DEFAULT_TENANT_ID, 'CLIENT-1001', 2025);
    expect(snap0.stages.length).toBe(18);

    // Optimistic version conflict must return 409
    await expect(
      workflow.transitionStage({
        tenantId: DEFAULT_TENANT_ID,
        clientId: 'CLIENT-1001',
        taxYear: 2025,
        targetStage: 3,
        action: 'advance',
        expectedRowVersion: 99999,
        actorUid: 'usr-staff-01',
        actorRole: 'accountant',
      }),
    ).rejects.toMatchObject({ code: 'ROW_VERSION_CONFLICT', status: 409 });

    // Hold and resume check
    const held = await workflow.transitionStage({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      targetStage: snap0.activeStage,
      action: 'hold',
      reason: 'Awaiting client Schedule K-1',
      actorUid: 'usr-staff-01',
      actorRole: 'accountant',
    });
    expect(held.caseStatus).toBe('ON_HOLD');

    const resumed = await workflow.transitionStage({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      targetStage: held.activeStage,
      action: 'resume',
      actorUid: 'usr-staff-01',
      actorRole: 'accountant',
    });
    expect(resumed.caseStatus).toBe('ACTIVE');
    await expect(workflow.transitionStage({
      tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025,
      targetStage: resumed.activeStage, action: 'resume', actorUid: 'usr-staff-01', actorRole: 'accountant',
    })).rejects.toMatchObject({ code: 'CASE_NOT_ON_HOLD', status: 409 });
    const events = await db.query(
      `SELECT action FROM taxguard_audit_log
       WHERE tenant_id = $1 AND client_id = $2 AND case_id = $3 AND actor_uid = $4
       AND action IN ('CASE_PLACED_ON_HOLD', 'CASE_RESUMED') ORDER BY action`,
      [DEFAULT_TENANT_ID, 'CLIENT-1001', held.caseId, 'usr-staff-01'],
    );
    expect(events.rows).toEqual([{ action: 'CASE_PLACED_ON_HOLD' }, { action: 'CASE_RESUMED' }]);

    // Maker-checker self-review must fail for the preparer (usr-staff-01)
    await expect(
      workflow.submitProfessionalReview({
        tenantId: DEFAULT_TENANT_ID,
        clientId: 'CLIENT-1001',
        taxYear: 2025,
        decision: 'APPROVED',
        workpaperNotes: 'Self-review attempt',
        checklist: [],
        reviewerUid: 'usr-staff-01',
        reviewerRole: 'accountant',
      }),
    ).rejects.toMatchObject({ code: 'MAKER_CHECKER_SELF_REVIEW_FORBIDDEN', status: 403 });

    const taxpayer = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025,
      attestationText: 'Synthetic taxpayer approval', actorUid: 'usr-client-01', actorRole: 'client' };
    await expect(workflow.approveTaxReturn(taxpayer)).rejects.toMatchObject({ code: 'CURRENT_REVIEW_REQUIRED' });

    // Independent Reviewer sign-off succeeds
    const rev = await workflow.submitProfessionalReview({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      decision: 'APPROVED',
      workpaperNotes: 'Verified by independent CPA reviewer.',
      checklist: [{ item: 'Tie-out complete', passed: true }],
      reviewerUid: 'usr-reviewer-01',
      reviewerRole: 'reviewer',
    });
    expect(rev.status).toBe('APPROVED');

    // Preparer self-approval on Stage 10 blocked; Taxpayer / Reviewer approval seals Stage 10
    await expect(
      workflow.approveTaxReturn({
        tenantId: DEFAULT_TENANT_ID,
        clientId: 'CLIENT-1001',
        taxYear: 2025,
        attestationText: 'Preparer attempt',
        actorUid: 'usr-staff-01',
        actorRole: 'accountant',
      }),
    ).rejects.toMatchObject({ code: 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN', status: 403 });

    const sealed = await workflow.approveTaxReturn({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      attestationText: 'Client approved TY 2025 figures.',
      actorUid: 'usr-client-01',
      actorRole: 'client',
    });
    expect(sealed.hashSeal.length).toBe(64);
    expect(sealed.status).toBe('APPROVED');
    await db.withTransaction(tx => requireStageEvidence(tx, 10, DEFAULT_TENANT_ID, 'CLIENT-1001', 2025));
    const saved = await db.query('SELECT reviewer_uid, taxpayer_uid FROM taxguard_approvals WHERE approval_id = $1', [sealed.approvalId]);
    expect(saved.rows[0]).toEqual({ reviewer_uid: 'usr-reviewer-01', taxpayer_uid: 'usr-client-01' });
    await expect(workflow.approveTaxReturn({ ...taxpayer, attestationText: ' ' })).rejects.toMatchObject({ code: 'ATTESTATION_REQUIRED' });

    // Seed clean document & test Stage 16 verified inventory + Stage 17 renewal
    await db.query(
      `INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, tax_year, category, file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
       VALUES ('doc_arch_1', 1, $1, 'CLIENT-1001', 2025, 'return', 'filed_2025_1040.pdf', 'application/pdf', 4096, 'archive_sha256_test', 'vault/arch_1', 'VERIFIED', 'CLEAN', 'usr-staff-01', 'accountant')
       ON CONFLICT (document_id, version) DO NOTHING`,
      [DEFAULT_TENANT_ID],
    );
    expect(await workflow.createArchiveManifest(DEFAULT_TENANT_ID, 'CLIENT-1001', 2025, 'usr-admin-01')).toBeNull();
    await db.query(
      `UPDATE taxguard_documents SET sha256_hash = $1 WHERE tenant_id = $2 AND client_id = 'CLIENT-1001'
       AND document_id = 'doc_arch_1' AND version = 1`, ['a'.repeat(64), DEFAULT_TENANT_ID],
    );
    const archive = await workflow.createArchiveManifest(DEFAULT_TENANT_ID, 'CLIENT-1001', 2025, 'usr-admin-01');
    expect(archive?.status).toBe('INVENTORY_ONLY');
    expect(archive?.filingDate).toBeNull();
    expect(archive?.documents).toContainEqual(expect.objectContaining({ documentId: 'doc_arch_1', version: 1 }));
    await expect(monitor.executeAnnualRollover({ tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001',
      fromTaxYear: 2025, toTaxYear: 2026, actorUid: 'usr-manager-01', actorRole: 'practice_manager' }))
      .rejects.toMatchObject({ code: 'RENEWAL_REQUIRED' });

    await monitor.offerOrConsentRenewal({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      priorTaxYear: 2025,
      targetTaxYear: 2026,
      feeQuote: 1450,
      action: 'offer',
      actorUid: 'usr-manager-01',
      actorRole: 'practice_manager',
    });
    await monitor.offerOrConsentRenewal({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      priorTaxYear: 2025,
      targetTaxYear: 2026,
      action: 'consent',
      actorUid: 'usr-client-01',
      actorRole: 'client',
    });
    await expect(monitor.offerOrConsentRenewal({ tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001',
      priorTaxYear: 2025, targetTaxYear: 2026, actorUid: 'usr-client-01', actorRole: 'client', action: 'approve' }))
      .rejects.toMatchObject({ code: 'RENEWAL_FORBIDDEN' });
    const renewal = await monitor.offerOrConsentRenewal({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      priorTaxYear: 2025,
      targetTaxYear: 2026,
      action: 'approve',
      actorUid: 'usr-manager-01',
      actorRole: 'practice_manager',
    });
    expect(renewal.status).toBe('COMMISSIONED');
    expect((renewal as { newEngagementId?: string }).newEngagementId).toBe('eng_2026_CLIENT-1001');

    // Injected mid-rollover failure rolls back cleanly without creating 2026 case
    await expect(
      monitor.executeAnnualRollover({
        tenantId: DEFAULT_TENANT_ID,
        clientId: 'CLIENT-1001',
        fromTaxYear: 2025,
        toTaxYear: 2026,
        actorUid: 'usr-manager-01',
        actorRole: 'practice_manager',
        simulateFailureForTest: true,
      }),
    ).rejects.toMatchObject({ code: 'ROLLOVER_SIMULATED_FAILURE', status: 500 });

    const rolledBackCheck = await db.query(
      `SELECT case_id FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = 'CLIENT-1001' AND tax_year = 2026`,
      [DEFAULT_TENANT_ID],
    );
    expect(rolledBackCheck.rows.length).toBe(0);

    // Real Atomic Rollover 2025 -> 2026
    const rollover = await monitor.executeAnnualRollover({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      fromTaxYear: 2025,
      toTaxYear: 2026,
      actorUid: 'usr-manager-01',
      actorRole: 'practice_manager',
    });
    expect(rollover.status).toBe('COMPLETED');
    expect(await workflow.getOrCreateCase(DEFAULT_TENANT_ID, 'CLIENT-1001', 2026)).toMatchObject({
      activeStage: 1, preparerUid: null, reviewerUid: null, stageStatuses: { '1': 'IN_PROGRESS' },
    });
    expect(rollover.carryoverChecklistCount).toBeGreaterThanOrEqual(0);

    // Duplicate rollover fails atomically without corrupting 2026
    await expect(
      monitor.executeAnnualRollover({
        tenantId: DEFAULT_TENANT_ID,
        clientId: 'CLIENT-1001',
        fromTaxYear: 2025,
        toTaxYear: 2026,
        actorUid: 'usr-manager-01',
        actorRole: 'practice_manager',
      }),
    ).rejects.toMatchObject({ code: 'ROLLOVER_ALREADY_EXISTS', status: 409 });

    // Notice recording & durable job lease lifecycle
    const notice = await monitor.recordTaxNotice({
      tenantId: DEFAULT_TENANT_ID,
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      jurisdiction: 'IRS',
      noticeCode: 'CP2000',
      title: 'CP2000 Interest Underreporting Notice',
      dueDate: new Date(Date.now() + 2 * 86_400_000).toISOString().slice(0, 10),
      statutoryDays: 30,
      amountDue: 640,
      actorUid: 'usr-manager-01',
      actorRole: 'practice_manager',
    });
    expect(notice.escalationLevel).toBeGreaterThanOrEqual(2);

    const leased = await monitor.acquireJobLease(DEFAULT_TENANT_ID, 'worker-vitest-1');
    expect(leased).not.toBeNull();
    expect(leased?.job_type).toBe('NOTICE_DEADLINE_MONITOR');
    await monitor.completeJob(DEFAULT_TENANT_ID, leased!.job_id);
  });
});
