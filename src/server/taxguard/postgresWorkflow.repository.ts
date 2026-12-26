import { requireNoExternalReservation, requireReturnOpen, requireStageEvidence } from './postgresStageEvidence';
import type { DbClient } from '../db/postgres';
import { CANONICAL_STAGE_LABELS, type StageNumber } from './persistence.types';
import { appendAuditLog } from '../audit/auditService';
import { isReviewerRole, newId, sha256Hex } from '../security/authSecurity';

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

type DbTransaction = Parameters<Parameters<DbClient['withTransaction']>[0]>[0];
export interface CertifiedFactInput {
  tenantId: string;
  clientId: string;
  taxYear: number;
  category: string;
  subcategory: string;
  description: string;
  amount: number;
  sourceDocumentId?: string;
  extractionId?: string;
  actorUid: string;
  actorRole: string;
}

export class LiveWorkflowRepository {
  constructor(private readonly db: DbClient) {}

  async findCase(
    tenantId: string,
    clientId: string,
    taxYear: number,
  ): Promise<WorkflowCaseRecord | null> {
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

    return null;
  }

  async getOrCreateCase(tenantId: string, clientId: string, taxYear: number): Promise<WorkflowCaseRecord> {
    const existing = await this.findCase(tenantId, clientId, taxYear);
    if (existing) return existing;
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

      const assignments = await tx.query<{ assigned_accountant_uid: string | null; assigned_reviewer_uid: string | null }>(
        `SELECT assigned_accountant_uid, assigned_reviewer_uid FROM taxguard_clients
         WHERE tenant_id = $1 AND client_id = $2 FOR SHARE`, [tenantId, clientId],
      );
      const assigned = assignments.rows[0];
      if (!assigned) throw Object.assign(new Error('Client not found.'), { status: 404 });

      await tx.query(
        `INSERT INTO taxguard_workflow_cases (
           case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, case_status,
           stage_statuses, preparer_uid, reviewer_uid
         )
         VALUES ($1, $2, $3, $4, $5, 1, 'ACTIVE', '{"1":"IN_PROGRESS"}'::jsonb, $6, $7)
         ON CONFLICT (tenant_id, client_id, tax_year) DO NOTHING`,
        [caseId, tenantId, clientId, engId, taxYear, assigned.assigned_accountant_uid, assigned.assigned_reviewer_uid],
      );

      // Re-read inside the transaction so a concurrent insert never returns a stale default record.
      const saved = await tx.query<{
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
      const r = saved.rows[0];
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
    });
  }

  async getFullStageSnapshot(tenantId: string, clientId: string, taxYear: number) {
    const wf = await this.findCase(tenantId, clientId, taxYear);
    if (!wf) throw Object.assign(new Error('Case unavailable.'), { code: 'CASE_NOT_FOUND', status: 404 });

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
      taxYear,
      updatedAt: wf.updatedAt,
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
    if (!['advance', 'return', 'hold', 'resume'].includes(input.action)) {
      throw Object.assign(new Error('Unknown workflow action.'), { code: 'INVALID_ACTION', status: 400 });
    }
    if (!Number.isInteger(input.targetStage) || input.targetStage < 1 || input.targetStage > 18) {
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

      if (wf.case_status !== (input.action === 'resume' ? 'ON_HOLD' : 'ACTIVE')) {
        const code = wf.case_status === 'ON_HOLD' ? 'CASE_ON_HOLD' : input.action === 'resume' ? 'CASE_NOT_ON_HOLD' : 'INVALID_CASE_STATE';
        throw Object.assign(new Error('Action unavailable in current case state.'), { code, status: 409 });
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
          details: { stage: wf.active_stage, fromStatus: 'ON_HOLD', toStatus: 'ACTIVE', reason: input.reason?.trim() || null },
        });
        return { caseId: wf.case_id, activeStage: wf.active_stage, caseStatus: 'ACTIVE', rowVersion: wf.row_version + 1 };
      }

      if (input.action === 'advance' && input.targetStage !== wf.active_stage + 1) {
        throw Object.assign(
          new Error(`Cannot advance directly from Stage ${wf.active_stage} to Stage ${input.targetStage}.`),
          { code: 'STAGE_TRANSITION_FORBIDDEN', status: 409 },
        );
      }
      if (input.action === 'return' && input.targetStage >= wf.active_stage) {
        throw Object.assign(new Error('Return stage must precede the current active stage.'), { code: 'INVALID_RETURN_STAGE', status: 400 });
      }

      if (input.action === 'advance' && wf.active_stage === 1) {
        const approved = await tx.query(
          `SELECT client_id FROM taxguard_onboarding_dossiers
           WHERE tenant_id = $1 AND client_id = $2 AND status = 'APPROVED' AND consent_at IS NOT NULL`,
          [input.tenantId, input.clientId],
        );
        if (!approved.rows.length) {
          throw Object.assign(new Error('Approved onboarding required.'), { code: 'ONBOARDING_REQUIRED', status: 409 });
        }
      }

      if (input.action === 'advance' && wf.active_stage > 1) {
        await requireStageEvidence(tx, wf.active_stage, input.tenantId, input.clientId, input.taxYear);
      }
      if (input.action === 'return' && input.targetStage <= 10) {
        await requireNoExternalReservation(tx, input.tenantId, input.clientId, input.taxYear);
        await tx.query(
          `UPDATE taxguard_approvals SET status = 'RETURNED', row_version = row_version + 1
           WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND status = 'APPROVED'`,
          [input.tenantId, input.clientId, input.taxYear],
        );
      }

      const nextStatuses = { ...(wf.stage_statuses || {}) };
      if (input.action === 'advance') {
        nextStatuses[String(wf.active_stage)] = 'COMPLETED';
        nextStatuses[String(input.targetStage)] = 'IN_PROGRESS';
      } else {
        for (let stage = input.targetStage + 1; stage <= 18; stage++) {
          nextStatuses[String(stage)] = 'LOCKED';
        }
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

  async addCertifiedTaxFact(input: CertifiedFactInput) {
    return this.db.withTransaction((tx) => this.insertCertifiedFact(tx, input, newId('fact')));
  }

  /**
   * Turns one extracted value that a person accepted or corrected into a certified fact. The record id is derived from
   * the extraction, so the same value can never be counted twice.
   */
  async recordFactFromExtraction(input: Omit<CertifiedFactInput, 'taxYear' | 'amount' | 'sourceDocumentId'> & { extractionId: string }) {
    const refuse = (status: number, code: string, message: string) => Object.assign(new Error(message), { code, status });
    return this.db.withTransaction(async (tx) => {
      const found = (await tx.query<{
        document_id: string;
        doc_version: number;
        decision: string | null;
        verified_value: unknown;
        tax_year: number | null;
        doc_status: string | null;
        quarantine_status: string | null;
      }>(
        `SELECT e.document_id, e.doc_version, e.decision, e.verified_value,
                d.tax_year, d.status AS doc_status, d.quarantine_status
         FROM taxguard_evidence_extractions e
         LEFT JOIN taxguard_documents d ON d.tenant_id = e.tenant_id AND d.client_id = e.client_id
           AND d.document_id = e.document_id AND d.version = e.doc_version
         WHERE e.tenant_id = $1 AND e.client_id = $2 AND e.field_id = $3 FOR UPDATE OF e`,
        [input.tenantId, input.clientId, input.extractionId])).rows[0];
      if (!found) throw refuse(404, 'EXTRACTION_NOT_FOUND', 'Extraction not found.');
      if (found.decision !== 'ACCEPTED' && found.decision !== 'CORRECTED') {
        throw refuse(409, 'EXTRACTION_NOT_VERIFIED', 'Review this value before recording it.');
      }
      const value = found.verified_value;
      const trimmedValue = typeof value === 'string' ? value.trim() : value;
      const amount = typeof trimmedValue === 'number'
        ? trimmedValue
        : typeof trimmedValue === 'string' && /^-?\d+(\.\d{1,2})?$/.test(trimmedValue)
          ? Number(trimmedValue)
          : NaN;
      if (!Number.isFinite(amount) || Math.abs(amount) >= 1e12) throw refuse(409, 'EXTRACTION_NOT_AN_AMOUNT', 'This value is not an amount.');
      if (found.tax_year === null || found.doc_status !== 'VERIFIED' || found.quarantine_status !== 'CLEAN') {
        throw refuse(409, 'SOURCE_DOCUMENT_NOT_ACCEPTED', 'The source document is not accepted for this client and tax year.');
      }
      const recordId = `fact_ext_${sha256Hex(`${input.tenantId}:${input.extractionId}`).slice(0, 32)}`;
      if ((await tx.query('SELECT 1 FROM taxguard_reviewed_facts WHERE record_id = $1', [recordId])).rows.length) {
        throw refuse(409, 'EXTRACTION_ALREADY_RECORDED', 'This value is already a certified fact.');
      }
      return this.insertCertifiedFact(tx, { ...input, taxYear: found.tax_year, amount, sourceDocumentId: found.document_id }, recordId);
    });
  }

  private async insertCertifiedFact(tx: DbTransaction, input: CertifiedFactInput, recordId: string) {
    await requireReturnOpen(tx, input.tenantId, input.clientId, input.taxYear);
    let sourceDocumentName: string | null = null;
    if (input.sourceDocumentId) {
      // Evidence is a document of this client and year that a person accepted; its name comes from the vault.
      const source = await tx.query<{ file_name: string }>(
        `SELECT file_name FROM taxguard_documents WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND document_id = $4
           AND status = 'VERIFIED' AND quarantine_status = 'CLEAN' ORDER BY version DESC LIMIT 1`,
        [input.tenantId, input.clientId, input.taxYear, input.sourceDocumentId]);
      if (!source.rows.length) {
        throw Object.assign(new Error('The source document is not accepted for this client and tax year.'), { code: 'SOURCE_DOCUMENT_NOT_ACCEPTED', status: 409 });
      }
      sourceDocumentName = source.rows[0].file_name;
    }
    const description = input.description.trim();
    await tx.query(
      `INSERT INTO taxguard_reviewed_facts (
         record_id, tenant_id, client_id, engagement_id, tax_year, category, subcategory,
         description, source_document_id, source_document_name, normalized_value, status,
         certified_by, certified_at
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, 'RECORDED', $12, clock_timestamp())`,
      [
        recordId, input.tenantId, input.clientId, `eng_${input.taxYear}_${input.clientId}`, input.taxYear,
        input.category, input.subcategory, description, input.sourceDocumentId ?? null, sourceDocumentName,
        Number(input.amount).toFixed(2), input.actorUid,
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
      details: { category: input.category, amount: Number(input.amount).toFixed(2), ...(input.extractionId ? { extractionId: input.extractionId } : {}) },
    });
    return {
      recordId,
      category: input.category,
      subcategory: input.subcategory,
      description,
      normalizedValue: Number(input.amount),
      status: 'RECORDED',
      sourceDocumentId: input.sourceDocumentId,
      sourceDocumentName: sourceDocumentName ?? undefined,
      ...(input.extractionId ? { extractionId: input.extractionId } : {}),
    };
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
      const caseRes = await tx.query<{ case_id: string; preparer_uid: string | null; reviewer_uid: string | null; engagement_id: string }>(
        `SELECT case_id, preparer_uid, reviewer_uid, engagement_id FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 FOR UPDATE`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      const current = caseRes.rows[0];
      const preparerUid = current?.preparer_uid;
      if (!preparerUid || !current.reviewer_uid) {
        throw Object.assign(new Error('Case assignments required.'), { code: 'ASSIGNMENT_REQUIRED', status: 409 });
      }
      if (preparerUid === input.reviewerUid) {
        throw Object.assign(
          new Error('Maker-Checker violation: the assigned preparer cannot independently review and sign off their own return.'),
          { code: 'MAKER_CHECKER_SELF_REVIEW_FORBIDDEN', status: 403 },
        );
      }

      if (!isReviewerRole(input.reviewerRole) || current.reviewer_uid !== input.reviewerUid) {
        throw Object.assign(new Error('Assigned reviewer required.'), { code: 'REVIEWER_REQUIRED', status: 403 });
      }
      if (!['APPROVED', 'RETURNED_FOR_REVISION'].includes(input.decision)) {
        throw Object.assign(new Error('Explicit review decision required.'), { code: 'INVALID_REVIEW', status: 400 });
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
          current.engagement_id,
          caseRes.rows[0]?.case_id ?? `case_${input.taxYear}_${input.clientId}`,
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
      const caseRes = await tx.query<{ case_id: string; preparer_uid: string | null; reviewer_uid: string | null; engagement_id: string }>(
        `SELECT case_id, preparer_uid, reviewer_uid, engagement_id FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 FOR UPDATE`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      const calcRes = await tx.query<{ calculation_id: string; payload_json: Record<string, unknown> }>(
        `SELECT calculation_id, payload_json FROM taxguard_tax_calculations
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND form_type = '1040' FOR UPDATE`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      if (calcRes.rows.length === 0) {
        throw Object.assign(
          new Error('Cannot approve return before deterministic tax calculation is generated in Stage 09.'),
          { code: 'CALCULATION_REQUIRED', status: 409 },
        );
      }

      const current = caseRes.rows[0];
      const preparerUid = current?.preparer_uid;
      if (!preparerUid || !current.reviewer_uid) {
        throw Object.assign(new Error('Case assignments required.'), { code: 'ASSIGNMENT_REQUIRED', status: 409 });
      }
      if (preparerUid === input.actorUid) {
        throw Object.assign(
          new Error('Maker-Checker violation: preparer cannot issue final CPA return approval.'),
          { code: 'MAKER_CHECKER_SELF_APPROVAL_FORBIDDEN', status: 403 },
        );
      }

      if (input.actorRole !== 'client' && (!isReviewerRole(input.actorRole) || input.actorUid !== current.reviewer_uid)) {
        throw Object.assign(new Error('Taxpayer or assigned reviewer required.'), { code: 'APPROVER_REQUIRED', status: 403 });
      }
      if (!input.attestationText?.trim()) {
        throw Object.assign(new Error('Explicit attestation required.'), { code: 'ATTESTATION_REQUIRED', status: 400 });
      }
      const review = await tx.query<{ reviewer_uid: string }>(
        `SELECT r.reviewer_uid FROM (
           SELECT * FROM taxguard_professional_reviews
           WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND case_id = $4
           ORDER BY created_at DESC, review_id DESC LIMIT 1
         ) r JOIN taxguard_tax_calculations c
           ON c.tenant_id = r.tenant_id AND c.client_id = r.client_id AND c.tax_year = r.tax_year
         WHERE c.form_type = '1040' AND c.calculation_status <> 'PROVISIONAL'
           AND r.review_status = 'APPROVED' AND r.signed_off_by = r.reviewer_uid
           AND r.preparer_uid = $5 AND r.reviewer_uid = $6 AND r.signed_off_at >= c.calculated_at
           AND NOT EXISTS (SELECT 1 FROM taxguard_reviewed_facts f WHERE f.tenant_id = c.tenant_id AND f.client_id = c.client_id
             AND f.tax_year = c.tax_year AND f.certified_at > c.calculated_at)`,
        [input.tenantId, input.clientId, input.taxYear, current.case_id, preparerUid, current.reviewer_uid],
      );
      if (!review.rows.length) {
        throw Object.assign(new Error('Current independent review required.'), { code: 'CURRENT_REVIEW_REQUIRED', status: 409 });
      }
      // AG-D022: Block Stage 10 approval if any fact for this case/year is DISPUTED
      // or cites a source document without a current VERIFIED+CLEAN version.
      const disputed = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM taxguard_reviewed_facts
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND status = 'DISPUTED'`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      if (Number(disputed.rows[0]?.cnt || 0) > 0) {
        throw Object.assign(new Error('Resolve disputed tax facts before final return approval.'), { code: 'DISPUTED_FACTS_EXIST', status: 409 });
      }
      const unacceptedSources = await tx.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt
         FROM taxguard_reviewed_facts f
         WHERE f.tenant_id = $1 AND f.client_id = $2 AND f.tax_year = $3
           AND f.status = 'RECORDED' AND f.source_document_id IS NOT NULL
           AND NOT EXISTS (
             SELECT 1 FROM taxguard_documents d
             WHERE d.tenant_id = f.tenant_id AND d.client_id = f.client_id
               AND d.tax_year = f.tax_year AND d.document_id = f.source_document_id
               AND d.status = 'VERIFIED' AND d.quarantine_status = 'CLEAN'
           )`,
        [input.tenantId, input.clientId, input.taxYear],
      );
      if (Number(unacceptedSources.rows[0]?.cnt || 0) > 0) {
        throw Object.assign(new Error('All certified facts must cite an accepted, clean source document before approval.'), { code: 'SOURCE_DOCUMENT_NOT_ACCEPTED', status: 409 });
      }
      await requireNoExternalReservation(tx, input.tenantId, input.clientId, input.taxYear);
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
          current.engagement_id,
          input.taxYear,
          preparerUid,
          review.rows[0].reviewer_uid,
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
         ON CONFLICT (package_id) DO UPDATE SET status = 'PROVIDER_BLOCKED', signed_at = NULL, released_at = NOW(),
           envelope_id = NULL, signature_request_id = NULL, approval_id = NULL,
           row_version = taxguard_signature_packages.row_version + 1`,
        [`sig_${input.taxYear}_${input.clientId}`, input.tenantId, input.clientId, current.engagement_id, input.taxYear],
      );

      await tx.query(
        `INSERT INTO taxguard_filing_packages (package_id, tenant_id, client_id, engagement_id, tax_year, form_type, submission_mode, efile_status, provider_configured, manifest_json)
         VALUES ($1, $2, $3, $4, $5, '1040', 'FAIL_CLOSED_STAGED', 'PROVIDER_BLOCKED', FALSE, $6::jsonb)
         ON CONFLICT (package_id) DO UPDATE SET manifest_json = EXCLUDED.manifest_json,
           row_version = taxguard_filing_packages.row_version + 1
         WHERE taxguard_filing_packages.transmitted_at IS NULL`,
        [
          `fil_${input.taxYear}_${input.clientId}`,
          input.tenantId,
          input.clientId,
          current.engagement_id,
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
    const docsRes = await this.db.query<{ document_id: string; version: number; file_name: string; category: string; size_bytes: number; sha256_hash: string }>(
      `SELECT document_id, version, file_name, category, size_bytes, sha256_hash FROM taxguard_documents
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
         AND status = 'VERIFIED' AND quarantine_status = 'CLEAN' ORDER BY document_id, version`,
      [tenantId, clientId, taxYear],
    );
    // A manifest cannot attest to documents without valid persisted SHA-256 evidence.
    if (docsRes.rows.length === 0 || docsRes.rows.some((doc) =>
      typeof doc.sha256_hash !== 'string' || !/^[a-fA-F0-9]{64}$/.test(doc.sha256_hash)
    )) {
      return null;
    }
    const shaSum = sha256Hex(JSON.stringify([tenantId, clientId, taxYear, docsRes.rows]));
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
      returnType: 'Verified document inventory',
      filingDate: null,
      retentionScheduleYears: null,
      scheduledArchiveReviewDate: null,
      isLegalHoldActive: null,
      fileSizeBytes: docsRes.rows.reduce((s, d) => s + Number(d.size_bytes || 0), 0),
      sha256Hash: shaSum,
      retentionPolicyBasis: 'Retention and legal hold require firm confirmation.',
      status: 'INVENTORY_ONLY' as const,
      documents: docsRes.rows.map((d) => ({
        documentId: d.document_id, version: d.version, sha256: d.sha256_hash,
        name: d.file_name,
        type: d.category,
        size: `${Math.max(1, Math.round(Number(d.size_bytes || 0) / 1024))} KB`,
      })),
    };
  }
}
