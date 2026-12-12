import type { DbClient } from '../db/postgres';
import { CANONICAL_STAGE_LABELS, type StageNumber } from './persistence.types';
import { appendAuditLog } from '../audit/auditService';
import { newId, sha256Hex } from '../security/authSecurity';

export interface WorkflowCaseRecord {
  caseId: string;
  tenantId: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  activeStage: StageNumber;
  caseStatus: string;
  stageStatuses: Record<string, string>;
  questionnaireAnswers: Record<string, unknown>;
  questionnaireVersion: number;
  preparerUid: string | null;
  reviewerUid: string | null;
  holdReason: string | null;
  rowVersion: number;
  updatedAt: string;
}

export class LiveWorkflowRepository {
  constructor(private readonly db: DbClient) {}

  async getOrCreateCase(
    tenantId: string,
    clientId: string,
    taxYear: number,
  ): Promise<WorkflowCaseRecord> {
    const existing = await this.db.query<{
      case_id: string;
      tenant_id: string;
      client_id: string;
      engagement_id: string;
      tax_year: number;
      active_stage: number;
      case_status: string;
      stage_statuses: Record<string, string>;
      questionnaire_answers: Record<string, unknown>;
      questionnaire_version: number;
      preparer_uid: string | null;
      reviewer_uid: string | null;
      hold_reason: string | null;
      row_version: number;
      updated_at: string;
    }>(
      `SELECT case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, case_status,
              stage_statuses, questionnaire_answers, questionnaire_version, preparer_uid, reviewer_uid,
              hold_reason, row_version, updated_at::text
       FROM taxguard_workflow_cases
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       LIMIT 1`,
      [tenantId, clientId, taxYear],
    );

    if (existing.rows.length > 0) {
      const r = existing.rows[0];
      return {
        caseId: r.case_id,
        tenantId: r.tenant_id,
        clientId: r.client_id,
        engagementId: r.engagement_id,
        taxYear: r.tax_year,
        activeStage: r.active_stage as StageNumber,
        caseStatus: r.case_status,
        stageStatuses: r.stage_statuses || {},
        questionnaireAnswers: r.questionnaire_answers || {},
        questionnaireVersion: r.questionnaire_version,
        preparerUid: r.preparer_uid,
        reviewerUid: r.reviewer_uid,
        holdReason: r.hold_reason,
        rowVersion: r.row_version,
        updatedAt: r.updated_at,
      };
    }

    return this.db.withTransaction(async (tx) => {
      const tyId = `ty_${taxYear}_${clientId}`;
      const engId = `eng_${taxYear}_${clientId}`;
      const caseId = `case_${taxYear}_${clientId}`;

      await tx.query(
        `INSERT INTO taxguard_tax_years (id, tenant_id, client_id, tax_year, status)
         VALUES ($1, $2, $3, $4, 'OPEN')
         ON CONFLICT (tenant_id, client_id, tax_year) DO NOTHING`,
        [tyId, tenantId, clientId, taxYear],
      );

      await tx.query(
        `INSERT INTO taxguard_engagements (engagement_id, tenant_id, client_id, tax_year, title, engagement_type, engagement_status)
         VALUES ($1, $2, $3, $4, $5, 'TAX_PREPARATION', 'active')
         ON CONFLICT (engagement_id) DO NOTHING`,
        [engId, tenantId, clientId, taxYear, `${taxYear} Tax Preparation & Advisory`],
      );

      await tx.query(
        `INSERT INTO taxguard_workflow_cases (
           case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, case_status,
           stage_statuses, preparer_uid, reviewer_uid
         )
         VALUES ($1, $2, $3, $4, $5, 1, 'ACTIVE', '{"1":"IN_PROGRESS"}'::jsonb, 'usr-staff-01', 'usr-reviewer-01')
         ON CONFLICT (tenant_id, client_id, tax_year) DO NOTHING`,
        [caseId, tenantId, clientId, engId, taxYear],
      );

      return {
        caseId,
        tenantId,
        clientId,
        engagementId: engId,
        taxYear,
        activeStage: 1,
        caseStatus: 'ACTIVE',
        stageStatuses: { '1': 'IN_PROGRESS' },
        questionnaireAnswers: {},
        questionnaireVersion: 1,
        preparerUid: 'usr-staff-01',
        reviewerUid: 'usr-reviewer-01',
        holdReason: null,
        rowVersion: 1,
        updatedAt: new Date().toISOString(),
      };
    });
  }

  async getFullStageSnapshot(tenantId: string, clientId: string, taxYear: number) {
    const wf = await this.getOrCreateCase(tenantId, clientId, taxYear);

    const docsRes = await this.db.query<{ status: string; quarantine_status: string; cnt: string }>(
      `SELECT status, quarantine_status, COUNT(*)::text AS cnt
       FROM taxguard_documents
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       GROUP BY status, quarantine_status`,
      [tenantId, clientId, taxYear],
    );
    let verifiedDocuments = 0;
    let documentsInReview = 0;
    let documentsNeedingAction = 0;
    for (const row of docsRes.rows) {
      const c = Number(row.cnt || 0);
      if (row.status === 'VERIFIED' && row.quarantine_status === 'CLEAN') verifiedDocuments += c;
      else if (['PENDING_REVIEW', 'SCAN_PENDING'].includes(row.status)) documentsInReview += c;
      else if (['REJECTED', 'REPLACEMENT_REQUESTED', 'REJECTED_MALWARE'].includes(row.status)) documentsNeedingAction += c;
    }

    const reqRes = await this.db.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt
       FROM taxguard_document_requests
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND status IN ('OPEN','REQUESTED','SUBMITTED')`,
      [tenantId, clientId, taxYear],
    );
    const openDocumentRequests = Number(reqRes.rows[0]?.cnt || 0);

    const stages = Array.from({ length: 18 }, (_, i) => {
      const stageNum = (i + 1) as StageNumber;
      const recorded = wf.stageStatuses[String(stageNum)];
      const status =
        recorded ??
        (stageNum < wf.activeStage ? 'COMPLETED' : stageNum === wf.activeStage ? 'IN_PROGRESS' : 'LOCKED');
      return {
        stage: stageNum,
        label: CANONICAL_STAGE_LABELS[stageNum],
        status,
      };
    });

    return {
      caseExists: true,
      caseId: wf.caseId,
      engagementId: wf.engagementId,
      caseStatus: wf.caseStatus,
      activeStage: wf.activeStage,
      rowVersion: wf.rowVersion,
      stages,
      evidence: {
        verifiedDocuments,
        documentsInReview,
        documentsNeedingAction,
        openDocumentRequests,
      },
      team: {
        preparerAssigned: Boolean(wf.preparerUid),
        reviewerAssigned: Boolean(wf.reviewerUid),
        independentReview: Boolean(wf.preparerUid && wf.reviewerUid && wf.preparerUid !== wf.reviewerUid),
      },
    };
  }

  async transitionStage(input: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    targetStage: number;
    action: 'advance' | 'return' | 'hold' | 'resume';
    expectedRowVersion?: number;
    reason?: string;
    actorUid: string;
    actorRole: string;
    idempotencyKey?: string;
  }) {
    if (input.targetStage < 1 || input.targetStage > 18) {
      throw Object.assign(new Error('Target stage must be between 1 and 18.'), { code: 'INVALID_STAGE', status: 400 });
    }

    return this.db.withTransaction(async (tx) => {
      const wfRes = await tx.query<{
        case_id: string;
        active_stage: number;
        case_status: string;
        stage_statuses: Record<string, string>;
        preparer_uid: string | null;
        reviewer_uid: string | null;
        row_version: number;
      }>(
        `SELECT case_id, active_stage, case_status, stage_statuses, preparer_uid, reviewer_uid, row_version
         FROM taxguard_workflow_cases
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
         FOR UPDATE`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      if (wfRes.rows.length === 0) {
        throw Object.assign(new Error('Workflow case not found.'), { code: 'CASE_NOT_FOUND', status: 404 });
      }
      const wf = wfRes.rows[0];
      if (input.expectedRowVersion !== undefined && wf.row_version !== input.expectedRowVersion) {
        throw Object.assign(new Error('Workflow case was modified concurrently. Refresh and retry.'), { code: 'ROW_VERSION_CONFLICT', status: 409 });
      }

      if (input.action === 'hold') {
        if (!input.reason || input.reason.trim().length < 5) {
          throw Object.assign(new Error('Hold reason (min 5 chars) is required.'), { code: 'REASON_REQUIRED', status: 400 });
        }
        const held = await tx.query(
          `UPDATE taxguard_workflow_cases SET case_status = 'ON_HOLD', hold_reason = $2, row_version = row_version + 1, updated_at = NOW() WHERE case_id = $1 AND tenant_id = $3 AND client_id = $4 AND tax_year = $5 AND row_version = $6 AND case_status = $7`,
          [wf.case_id, input.reason.trim(), input.tenantId, input.clientId, input.taxYear, wf.row_version, wf.case_status],
        );
        if (held.rowCount !== 1) {
          throw Object.assign(new Error('Workflow case could not be placed on hold. Refresh and retry.'), { code: 'ROW_VERSION_CONFLICT', status: 409 });
        }
        await appendAuditLog(tx, {
          tenantId: input.tenantId, category: 'WORKFLOW', action: 'CASE_PLACED_ON_HOLD',
          actorUid: input.actorUid, actorRole: input.actorRole, clientId: input.clientId, caseId: wf.case_id,
          details: { reason: input.reason.trim() },
        });
        return { caseId: wf.case_id, activeStage: wf.active_stage, caseStatus: 'ON_HOLD', rowVersion: wf.row_version + 1 };
      }

      if (input.action === 'resume') {
        if (wf.case_status !== 'ON_HOLD') {
          throw Object.assign(new Error('Only a held case can be resumed.'), { code: 'CASE_NOT_ON_HOLD', status: 409 });
        }
        const resumed = await tx.query(
          `UPDATE taxguard_workflow_cases SET case_status = 'ACTIVE', hold_reason = NULL, row_version = row_version + 1, updated_at = NOW() WHERE case_id = $1 AND tenant_id = $2 AND client_id = $3 AND tax_year = $4 AND case_status = 'ON_HOLD' AND row_version = $5`,
          [wf.case_id, input.tenantId, input.clientId, input.taxYear, wf.row_version],
        );
        if (resumed.rowCount !== 1) {
          throw Object.assign(new Error('Workflow case could not be resumed. Refresh and retry.'), { code: 'ROW_VERSION_CONFLICT', status: 409 });
        }
        await appendAuditLog(tx, {
          tenantId: input.tenantId, category: 'WORKFLOW', action: 'CASE_RESUMED',
          actorUid: input.actorUid, actorRole: input.actorRole, clientId: input.clientId, caseId: wf.case_id,
          details: { fromStatus: 'ON_HOLD', toStatus: 'ACTIVE', reason: input.reason?.trim() || null },
        });
        return { caseId: wf.case_id, activeStage: wf.active_stage, caseStatus: 'ACTIVE', rowVersion: wf.row_version + 1 };
      }

      if (wf.case_status === 'ON_HOLD') {
        throw Object.assign(new Error('Case is currently ON_HOLD. Resume case before advancing stages.'), { code: 'CASE_ON_HOLD', status: 409 });
      }

      // Gate: cannot jump more than 1 forward unless returning backwards
      if (input.action === 'advance' && input.targetStage > wf.active_stage + 1) {
        throw Object.assign(
          new Error(`Cannot skip workflow stages directly from Stage ${wf.active_stage} to Stage ${input.targetStage}.`),
          { code: 'STAGE_TRANSITION_FORBIDDEN', status: 409 },
        );
      }
      if (input.action === 'return' && input.targetStage >= wf.active_stage) {
        throw Object.assign(new Error('Return stage must precede the current active stage.'), { code: 'INVALID_RETURN_STAGE', status: 400 });
      }

      // Gate: Stage 10 -> 11 requires verified Maker-Checker approval seal
      if (input.action === 'advance' && wf.active_stage === 10 && input.targetStage >= 11) {
        const appRes = await tx.query<{ approval_id: string }>(
          `SELECT approval_id FROM taxguard_approvals
           WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND status = 'APPROVED'
           LIMIT 1`,
          [input.tenantId, input.clientId, input.taxYear],
        );
        if (appRes.rows.length === 0) {
          throw Object.assign(
            new Error('Stage 10 Maker-Checker Approval seal is required before advancing to Stage 11.'),
            { code: 'APPROVAL_GATE_REQUIRED', status: 409 },
          );
        }
      }

      const nextStatuses = { ...(wf.stage_statuses || {}) };
      if (input.action === 'advance') {
        nextStatuses[String(wf.active_stage)] = 'COMPLETED';
        nextStatuses[String(input.targetStage)] = 'IN_PROGRESS';
      } else {
        nextStatuses[String(wf.active_stage)] = 'LOCKED';
        nextStatuses[String(input.targetStage)] = 'IN_PROGRESS';
      }

      const transitioned = await tx.query(
        `UPDATE taxguard_workflow_cases
         SET active_stage = $2, stage_statuses = $3::jsonb, row_version = row_version + 1, updated_at = NOW()
         WHERE case_id = $1 AND tenant_id = $4 AND client_id = $5 AND tax_year = $6
           AND row_version = $7 AND case_status = $8 AND active_stage = $9`,
        [wf.case_id, input.targetStage, JSON.stringify(nextStatuses), input.tenantId, input.clientId, input.taxYear, wf.row_version, wf.case_status, wf.active_stage],
      );
      if (transitioned.rowCount !== 1) {
        throw Object.assign(new Error('Workflow stage could not be changed. Refresh and retry.'), { code: 'ROW_VERSION_CONFLICT', status: 409 });
      }

      await tx.query(
        `INSERT INTO taxguard_workflow_stage_events (
           id, case_id, tenant_id, client_id, from_stage, to_stage, action, actor_uid, actor_role, reason, idempotency_key
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)`,
        [
          newId('stgevt'),
          wf.case_id,
          input.tenantId,
          input.clientId,
          wf.active_stage,
          input.targetStage,
          input.action.toUpperCase(),
          input.actorUid,
          input.actorRole,
          input.reason?.trim() || null,
          input.idempotencyKey || null,
        ],
      );

      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'WORKFLOW',
        action: `STAGE_${input.action.toUpperCase()}`,
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        caseId: wf.case_id,
        details: { fromStage: wf.active_stage, toStage: input.targetStage, reason: input.reason || null },
      });

      return {
        caseId: wf.case_id,
        activeStage: input.targetStage,
        caseStatus: wf.case_status,
        stageStatuses: nextStatuses,
        rowVersion: wf.row_version + 1,
      };
    });
  }

  async addCertifiedTaxFact(input: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    category: string;
    subcategory: string;
    description: string;
    amount: number;
    sourceDocumentId?: string;
    sourceDocumentName?: string;
    actorUid: string;
    actorRole: string;
  }) {
    return this.db.withTransaction(async (tx) => {
      const recordId = newId('fact');
      await tx.query(
        `INSERT INTO taxguard_reviewed_facts (
           record_id, tenant_id, client_id, engagement_id, tax_year, category, subcategory,
           description, source_document_id, source_document_name, normalized_value, status,
           certified_by, certified_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'RECORDED', $12, NOW())`,
        [
          recordId,
          input.tenantId,
          input.clientId,
          `eng_${input.taxYear}_${input.clientId}`,
          input.taxYear,
          input.category,
          input.subcategory,
          input.description.trim(),
          input.sourceDocumentId ?? null,
          input.sourceDocumentName ?? null,
          Number(input.amount).toFixed(2),
          input.actorUid,
        ],
      );
      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'EVIDENCE',
        action: 'TAX_FACT_CERTIFIED',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        targetId: recordId,
        details: { category: input.category, amount: Number(input.amount).toFixed(2) },
      });
      return {
        recordId,
        category: input.category,
        subcategory: input.subcategory,
        description: input.description.trim(),
        normalizedValue: Number(input.amount),
        status: 'RECORDED',
        sourceDocumentId: input.sourceDocumentId,
        sourceDocumentName: input.sourceDocumentName,
      };
    });
  }

  async submitProfessionalReview(input: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    decision: 'APPROVED' | 'RETURNED_FOR_REVISION';
    workpaperNotes: string;
    checklist: unknown[];
    reviewerUid: string;
    reviewerRole: string;
  }) {
    return this.db.withTransaction(async (tx) => {
      const caseRes = await tx.query<{ case_id: string; preparer_uid: string | null }>(
        `SELECT case_id, preparer_uid FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 LIMIT 1 FOR UPDATE`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      const workflowCase = caseRes.rows[0];
      if (!workflowCase?.preparer_uid) {
        throw Object.assign(new Error('A persisted case with an assigned preparer is required.'), {
          code: 'CASE_PREPARER_REQUIRED', status: 409,
        });
      }
      const preparerUid = workflowCase.preparer_uid;
      if (preparerUid === input.reviewerUid) {
        throw Object.assign(
          new Error('Maker-Checker violation: the assigned preparer cannot independently review and sign off their own return.'),
          { code: 'MAKER_CHECKER_SELF_REVIEW_FORBIDDEN', status: 403 },
        );
      }

      const reviewId = newId('rev');
      await tx.query(
        `INSERT INTO taxguard_professional_reviews (
           review_id, tenant_id, client_id, engagement_id, case_id, tax_year,
           preparer_uid, reviewer_uid, checklist_json, workpaper_notes, review_status,
           signed_off_by, signed_off_at
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb, $10, $11, $12, NOW())`,
        [
          reviewId,
          input.tenantId,
          input.clientId,
          `eng_${input.taxYear}_${input.clientId}`,
          workflowCase.case_id,
          input.taxYear,
          preparerUid,
          input.reviewerUid,
          JSON.stringify(input.checklist || []),
          input.workpaperNotes,
          input.decision,
          input.decision === 'APPROVED' ? input.reviewerUid : null,
        ],
      );

      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'REVIEW',
        action: `PROFESSIONAL_REVIEW_${input.decision}`,
        actorUid: input.reviewerUid,
        actorRole: input.reviewerRole,
        clientId: input.clientId,
        caseId: caseRes.rows[0]?.case_id ?? null,
        targetId: reviewId,
        details: { preparerUid, decision: input.decision },
      });

      return { reviewId, status: input.decision, preparerUid, reviewerUid: input.reviewerUid };
    });
  }

  async approveTaxReturn(input: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    attestationText: string;
    actorUid: string;
    actorRole: string;
  }) {
    return this.db.withTransaction(async (tx) => {
      const caseRes = await tx.query<{ case_id: string; preparer_uid: string | null }>(
        `SELECT case_id, preparer_uid FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 LIMIT 1 FOR UPDATE`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      const calcRes = await tx.query<{ calculation_id: string; payload_json: Record<string, unknown> }>(
        `SELECT calculation_id, payload_json FROM taxguard_tax_calculations
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND form_type = '1040' LIMIT 1`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      if (calcRes.rows.length === 0) {
        throw Object.assign(
          new Error('Cannot approve return before deterministic tax calculation is generated in Stage 09.'),
          { code: 'CALCULATION_REQUIRED', status: 409 },
        );
      }

      const workflowCase = caseRes.rows[0];
      if (!workflowCase?.preparer_uid) {
        throw Object.assign(new Error('A persisted case with an assigned preparer is required.'), {
          code: 'CASE_PREPARER_REQUIRED', status: 409,
        });
      }
      const preparerUid = workflowCase.preparer_uid;
      if (preparerUid === input.actorUid) {
        throw Object.assign(
          new Error('Maker-Checker violation: preparer cannot issue final CPA return approval.'),
          { code: 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN', status: 403 },
        );
      }

      const approvalId = newId('appr');
      const hashSeal = sha256Hex(`${approvalId}:${input.clientId}:${input.taxYear}:${JSON.stringify(calcRes.rows[0].payload_json)}`);

      await tx.query(
        `INSERT INTO taxguard_approvals (
           approval_id, tenant_id, client_id, engagement_id, tax_year, approval_type,
           preparer_uid, reviewer_uid, taxpayer_uid, status, attestation_text, hash_seal
         )
         VALUES ($1, $2, $3, $4, $5, 'STAGE_10_FINAL_RETURN', $6, $7, $8, 'APPROVED', $9, $10)`,
        [
          approvalId,
          input.tenantId,
          input.clientId,
          `eng_${input.taxYear}_${input.clientId}`,
          input.taxYear,
          preparerUid,
          input.actorUid,
          input.actorRole === 'client' ? input.actorUid : null,
          input.attestationText,
          hashSeal,
        ],
      );

      await tx.query(
        `UPDATE taxguard_tax_calculations SET calculation_status = 'APPROVED'
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND form_type = '1040'`,
        [input.tenantId, input.clientId, input.taxYear],
      );

      // Auto-stage fail-closed signature & filing manifests for Stage 11 & 12 visibility
      await tx.query(
        `INSERT INTO taxguard_signature_packages (package_id, tenant_id, client_id, engagement_id, tax_year, form_code, provider_status, status)
         VALUES ($1, $2, $3, $4, $5, 'FORM_8879', 'NOT_CONFIGURED', 'PROVIDER_BLOCKED')
         ON CONFLICT DO NOTHING`,
        [`sig_${input.taxYear}_${input.clientId}`, input.tenantId, input.clientId, `eng_${input.taxYear}_${input.clientId}`, input.taxYear],
      );

      await tx.query(
        `INSERT INTO taxguard_filing_packages (package_id, tenant_id, client_id, engagement_id, tax_year, form_type, submission_mode, efile_status, provider_configured, manifest_json)
         VALUES ($1, $2, $3, $4, $5, '1040', 'FAIL_CLOSED_STAGED', 'READY_FOR_FILING', FALSE, $6::jsonb)
         ON CONFLICT DO NOTHING`,
        [
          `fil_${input.taxYear}_${input.clientId}`,
          input.tenantId,
          input.clientId,
          `eng_${input.taxYear}_${input.clientId}`,
          input.taxYear,
          JSON.stringify({ approvalId, hashSeal, jurisdictions: ['IRS-1040', 'SCDOR-SC1040'] }),
        ],
      );

      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'APPROVAL',
        action: 'RETURN_APPROVAL_SEALED',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        caseId: caseRes.rows[0]?.case_id ?? null,
        targetId: approvalId,
        details: { taxYear: input.taxYear, hashSeal },
      });

      return { approvalId, status: 'APPROVED', hashSeal, approvedAt: new Date().toISOString() };
    });
  }

  async createArchiveManifest(tenantId: string, clientId: string, taxYear: number, actorUid: string) {
    const docsRes = await this.db.query<{ file_name: string; category: string; size_bytes: number; sha256_hash: string }>(
      `SELECT file_name, category, size_bytes, sha256_hash FROM taxguard_documents
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       ORDER BY sha256_hash, file_name, category, size_bytes`,
      [tenantId, clientId, taxYear],
    );
    // A manifest cannot attest to documents without valid persisted SHA-256 evidence.
    if (docsRes.rows.length === 0 || docsRes.rows.some((doc) =>
      typeof doc.sha256_hash !== 'string' || !/^[a-fA-F0-9]{64}$/.test(doc.sha256_hash)
    )) {
      return null;
    }
    const shaSum = sha256Hex(docsRes.rows.map((d) => d.sha256_hash).join('|') + `:${clientId}:${taxYear}`);
    await appendAuditLog(this.db, {
      tenantId,
      category: 'ARCHIVE',
      action: 'ARCHIVE_MANIFEST_READ',
      actorUid,
      clientId,
      details: { taxYear, documentCount: docsRes.rows.length },
    });
    return {
      id: `arch_${taxYear}_${clientId}`,
      taxYear,
      returnType: 'Federal Form 1040 & State SC-1040 Package',
      filingDate: new Date().toISOString().slice(0, 10),
      retentionScheduleYears: 7,
      scheduledArchiveReviewDate: `${taxYear + 8}-04-15`,
      isLegalHoldActive: false,
      fileSizeBytes: docsRes.rows.reduce((s, d) => s + Number(d.size_bytes || 0), 0),
      sha256Hash: shaSum,
      retentionPolicyBasis: 'IRC § 6501 / Circular 230 Statutory 7-Year Retention Schedule',
      status: 'LOCKED_IMMUTABLE' as const,
      documents: docsRes.rows.map((d) => ({
        name: d.file_name,
        type: d.category,
        size: `${Math.max(1, Math.round(Number(d.size_bytes || 0) / 1024))} KB`,
      })),
    };
  }
}
