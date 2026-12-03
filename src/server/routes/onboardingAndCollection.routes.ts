/**
 * TaxGuard AI — Operational Backend: Client Onboarding, Profile Amendments,
 * Tax Questionnaires, Document Requirements, Stage 02 Collection,
 * W-2 / W-2C Evidence Matching, and Stage 03 Reconciliation
 */

import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import type { TaxGuardDatabase } from '../db/database';
import { recordAuditEvent } from '../db/database';
import {
  CLIENT_AND_STAFF_ROLES,
  requireRoles,
  STAFF_WORKFORCE_ROLES,
} from '../middleware/auth';
import type { GeneratedDocumentRequirement, TaxQuestionnaireAnswers } from '../taxguard/taxQuestionnaire';

function generateRequirementsFromQuestionnaire(answers: TaxQuestionnaireAnswers): GeneratedDocumentRequirement[] {
  const reqs: GeneratedDocumentRequirement[] = [
    { id: 'req_gov_id', title: 'Government-Issued Photo ID', category: 'IDENTITY', required: true, reason: 'Mandatory taxpayer identity verification', status: 'MISSING' },
    { id: 'req_prior_return', title: 'Prior-Year Federal & State Tax Returns', category: 'PRIOR_RETURN', required: true, reason: 'Carry-forward & AGI verification', status: 'MISSING' },
  ];
  if (answers.hasW2) {
    reqs.push({ id: 'req_w2', title: 'Form W-2 Wage and Tax Statements (All Employers)', category: 'W-2', required: true, reason: 'Reported W-2 employment income', status: 'MISSING' });
  }
  if (answers.has1099) {
    reqs.push({ id: 'req_1099', title: 'Forms 1099-NEC / 1099-MISC / 1099-INT / 1099-DIV', category: '1099', required: true, reason: 'Reported non-employee or investment 1099 income', status: 'MISSING' });
  }
  if (answers.hasSelfEmployment || answers.hasBusinessEntity) {
    reqs.push({ id: 'req_pnl', title: 'Business Profit & Loss Statement and Balance Sheet', category: 'BUSINESS_FINANCIALS', required: true, reason: 'Schedule C / Business entity return', status: 'MISSING' });
  }
  if (answers.hasRentalProperty) {
    reqs.push({ id: 'req_rental', title: 'Rental Income & Expense Summary + Form 1098', category: 'RENTAL', required: true, reason: 'Schedule E rental activity', status: 'MISSING' });
  }
  if (answers.hasInvestments || answers.hasCrypto) {
    reqs.push({ id: 'req_brokerage', title: 'Consolidated Brokerage 1099-B & Cost Basis Statements', category: '1099-B', required: true, reason: 'Capital gains / digital asset reporting', status: 'MISSING' });
  }
  if (answers.hasMortgageInterest) {
    reqs.push({ id: 'req_1098', title: 'Form 1098 Mortgage Interest Statement', category: '1098', required: true, reason: 'Itemized deduction evaluation', status: 'MISSING' });
  }
  if (answers.hasHealthSavingsAccount) {
    reqs.push({ id: 'req_hsa', title: 'Forms 1099-SA and 5498-SA (HSA)', category: 'HSA', required: true, reason: 'Form 8889 reporting', status: 'MISSING' });
  }
  if (answers.hasForeignAccounts) {
    reqs.push({ id: 'req_fbar', title: 'Foreign Bank & Financial Account Max Balances (FBAR / Form 8938)', category: 'FOREIGN', required: true, reason: 'Mandatory FinCEN 114 / FATCA evaluation', status: 'MISSING' });
  }
  return reqs;
}

export function createOnboardingAndCollectionRouter(db: TaxGuardDatabase): Router {
  const router = Router();

  // --- Module 3: Client Onboarding & Profile ---
  router.get(
    '/onboarding/state',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'ONBOARDING_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = String(req.query.clientId || actor.userId);
      const rowRes = await db.query(
        `SELECT * FROM taxguard_onboarding_dossiers WHERE tenant_id = $1 AND (client_id = $2 OR user_id = $3) LIMIT 1`,
        [actor.tenantId, clientId, actor.userId]
      );
      res.json({
        dossier: rowRes.rows[0] ?? {
          clientId,
          currentStep: 1,
          stepsData: {},
          irc7216Consent: false,
          engagementSigned: false,
          status: 'IN_PROGRESS',
        },
      });
    }
  );

  router.post(
    '/onboarding/step',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'ONBOARDING_WRITE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || actor.userId);
      const step = Math.max(1, Number(body.step || body.currentStep || 1));
      const data = body.data && typeof body.data === 'object' ? body.data : body;
      const dossierId = `dos_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        const existing = await tx.query(
          `SELECT dossier_id, steps_data FROM taxguard_onboarding_dossiers WHERE tenant_id = $1 AND client_id = $2`,
          [actor.tenantId, clientId]
        );
        const merged = { ...(existing.rows[0]?.steps_data || {}), [`step_${step}`]: data };
        if (existing.rows[0]) {
          await tx.query(
            `UPDATE taxguard_onboarding_dossiers
             SET current_step = $1, steps_data = $2::jsonb,
                 irc_7216_consent = COALESCE($3, irc_7216_consent),
                 engagement_signed = COALESCE($4, engagement_signed),
                 updated_at = NOW()
             WHERE dossier_id = $5`,
            [step, JSON.stringify(merged), typeof body.irc7216Consent === 'boolean' ? body.irc7216Consent : null, typeof body.engagementSigned === 'boolean' ? body.engagementSigned : null, existing.rows[0].dossier_id]
          );
        } else {
          await tx.query(
            `INSERT INTO taxguard_onboarding_dossiers (
              dossier_id, tenant_id, client_id, user_id, current_step, steps_data, irc_7216_consent, engagement_signed
            ) VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7, $8)`,
            [dossierId, actor.tenantId, clientId, actor.userId, step, JSON.stringify(merged), Boolean(body.irc7216Consent), Boolean(body.engagementSigned)]
          );
        }
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'ONBOARDING_STEP_SAVED',
          resourceType: 'onboarding_dossier',
          resourceId: existing.rows[0]?.dossier_id || dossierId,
          outcome: 'SUCCESS',
          details: { clientId, step },
        });
      });

      res.json({ ok: true, clientId, currentStep: step });
    }
  );

  router.post(
    '/onboarding/submit',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'ONBOARDING_SUBMIT_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = String(req.body?.clientId || actor.userId);
      const resRow = await db.query(
        `SELECT * FROM taxguard_onboarding_dossiers WHERE tenant_id = $1 AND client_id = $2`,
        [actor.tenantId, clientId]
      );
      const dossier = resRow.rows[0];
      if (!dossier || !dossier.irc_7216_consent || !dossier.engagement_signed) {
        res.status(409).json({
          code: 'CONSENT_AND_ENGAGEMENT_REQUIRED',
          error: 'IRC Section 7216 consent and signed engagement letter are mandatory before dossier submission.',
        });
        return;
      }

      await db.withTransaction(async (tx) => {
        await tx.query(
          `UPDATE taxguard_onboarding_dossiers SET status = 'SUBMITTED', submitted_at = NOW(), updated_at = NOW()
           WHERE dossier_id = $1`,
          [dossier.dossier_id]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'ONBOARDING_DOSSIER_SUBMITTED',
          resourceType: 'onboarding_dossier',
          resourceId: String(dossier.dossier_id),
          outcome: 'SUCCESS',
          details: { clientId },
        });
      });

      res.json({ ok: true, status: 'SUBMITTED', dossierId: dossier.dossier_id });
    }
  );

  router.patch(
    '/client/profile',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'PROFILE_UPDATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || actor.userId);
      const phone = body.phone ? String(body.phone).trim() : null;
      const stateResidency = body.stateResidency ? String(body.stateResidency).trim() : null;

      await db.query(
        `UPDATE taxguard_clients
         SET phone = COALESCE($1, phone), state_residency = COALESCE($2, state_residency), updated_at = NOW()
         WHERE tenant_id = $3 AND (client_id = $4 OR user_id = $5)`,
        [phone, stateResidency, actor.tenantId, clientId, actor.userId]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'CLIENT_PROFILE_UPDATED',
        resourceType: 'client',
        resourceId: clientId,
        outcome: 'SUCCESS',
      });
      res.json({ ok: true, clientId });
    }
  );

  router.post(
    '/client/profile/amendment',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'PROFILE_AMENDMENT_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || actor.userId);
      const reason = String(body.reason || '').trim();
      if (reason.length < 5) {
        res.status(400).json({ code: 'REASON_REQUIRED', error: 'Amendment reason is required.' });
        return;
      }
      const amendmentId = `amd_${crypto.randomUUID()}`;
      await db.query(
        `INSERT INTO taxguard_profile_amendments (amendment_id, tenant_id, client_id, requested_by, fields, reason)
         VALUES ($1, $2, $3, $4, $5::jsonb, $6)`,
        [amendmentId, actor.tenantId, clientId, actor.userId, JSON.stringify(body.fields || {}), reason]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'PROFILE_AMENDMENT_REQUESTED',
        resourceType: 'profile_amendment',
        resourceId: amendmentId,
        outcome: 'SUCCESS',
      });
      res.status(201).json({ amendmentId, status: 'PENDING_REVIEW' });
    }
  );

  // --- Module 4: Tax Questionnaires & Deterministic Document Requirement Generation ---
  router.get(
    '/client/questionnaire',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'QUESTIONNAIRE_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = String(req.query.clientId || actor.userId);
      const taxYear = Number(req.query.taxYear || 2025);
      const rowRes = await db.query(
        `SELECT * FROM taxguard_questionnaires WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`,
        [actor.tenantId, clientId, taxYear]
      );
      res.json({ questionnaire: rowRes.rows[0] ?? null });
    }
  );

  router.post(
    '/client/questionnaire',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'QUESTIONNAIRE_WRITE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || actor.userId);
      const caseId = body.caseId ? String(body.caseId) : null;
      const taxYear = Number(body.taxYear || 2025);
      const answers: TaxQuestionnaireAnswers = body.answers && typeof body.answers === 'object' ? body.answers : {};
      const submit = Boolean(body.submit);
      const generated = generateRequirementsFromQuestionnaire(answers);
      const questionnaireId = `qnr_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_questionnaires (
            questionnaire_id, tenant_id, client_id, tax_year, answers, generated_requirements, status, completed_at, updated_by
          ) VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7, $8, $9)
          ON CONFLICT (tenant_id, client_id, tax_year) DO UPDATE SET
            answers = EXCLUDED.answers,
            generated_requirements = EXCLUDED.generated_requirements,
            status = EXCLUDED.status,
            completed_at = COALESCE(EXCLUDED.completed_at, taxguard_questionnaires.completed_at),
            updated_by = EXCLUDED.updated_by,
            updated_at = NOW()`,
          [
            questionnaireId,
            actor.tenantId,
            clientId,
            taxYear,
            JSON.stringify(answers),
            JSON.stringify(generated),
            submit ? 'SUBMITTED' : 'DRAFT',
            submit ? new Date().toISOString() : null,
            actor.userId,
          ]
        );

        // Persist generated document requirements durably
        for (const reqItem of generated) {
          const reqId = `${clientId}_${taxYear}_${reqItem.id}`;
          await tx.query(
            `INSERT INTO taxguard_document_requirements (
              requirement_id, tenant_id, client_id, case_id, tax_year, title, category, required, status
            ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'MISSING')
            ON CONFLICT (requirement_id) DO NOTHING`,
            [reqId, actor.tenantId, clientId, caseId, taxYear, reqItem.title, reqItem.category, reqItem.required]
          );
        }

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'TAX_QUESTIONNAIRE_SAVED',
          resourceType: 'tax_questionnaire',
          resourceId: `${clientId}:${taxYear}`,
          outcome: 'SUCCESS',
          details: { generatedRequirementCount: generated.length, submit },
        });
      });

      res.status(201).json({
        clientId,
        taxYear,
        status: submit ? 'SUBMITTED' : 'DRAFT',
        generatedRequirements: generated,
      });
    }
  );

  // --- Module 5 & 6: Document Requirements & Stage 02 Collection ---
  router.get(
    '/document-requirements',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'DOC_REQ_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = String(req.query.clientId || actor.userId);
      const taxYear = Number(req.query.taxYear || 2025);
      const rows = await db.query(
        `SELECT * FROM taxguard_document_requirements
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
         ORDER BY created_at ASC`,
        [actor.tenantId, clientId, taxYear]
      );
      const required = rows.rows.filter((r) => r.required);
      const completed = required.filter((r) => ['UPLOADED', 'VERIFIED', 'ACCEPTED', 'WAIVED', 'NOT_APPLICABLE'].includes(r.status));
      res.json({
        requirements: rows.rows,
        readiness: {
          requiredCount: required.length,
          completedCount: completed.length,
          missingCount: required.length - completed.length,
          percentComplete: required.length ? Math.round((completed.length / required.length) * 100) : 100,
          readyForStageThree: required.length - completed.length === 0,
        },
      });
    }
  );

  router.post(
    '/document-requirements',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'DOC_REQ_CREATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || '').trim();
      const title = String(body.title || '').trim();
      const category = String(body.category || 'GENERAL').trim();
      const taxYear = Number(body.taxYear || 2025);
      if (!clientId || !title) {
        res.status(400).json({ code: 'INVALID_REQUIREMENT', error: 'clientId and title are required.' });
        return;
      }
      const requirementId = `req_${crypto.randomUUID()}`;
      await db.query(
        `INSERT INTO taxguard_document_requirements (
          requirement_id, tenant_id, client_id, case_id, tax_year, title, category, required, status, due_date
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'REQUESTED', $9)`,
        [requirementId, actor.tenantId, clientId, body.caseId || null, taxYear, title, category, body.required !== false, body.dueDate || null]
      );
      res.status(201).json({ requirementId, clientId, title, category, status: 'REQUESTED' });
    }
  );

  router.patch(
    '/document-requirements/:requirementId',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'DOC_REQ_UPDATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const status = String(req.body?.status || '').toUpperCase();
      const waiverReason = req.body?.waiverReason ? String(req.body.waiverReason) : null;
      const updated = await db.query(
        `UPDATE taxguard_document_requirements
         SET status = $1, waiver_reason = COALESCE($2, waiver_reason), updated_at = NOW()
         WHERE requirement_id = $3 AND tenant_id = $4
         RETURNING *`,
        [status, waiverReason, req.params.requirementId, actor.tenantId]
      );
      if (!updated.rows[0]) {
        res.status(404).json({ code: 'REQUIREMENT_NOT_FOUND', error: 'Document requirement not found.' });
        return;
      }
      res.json({ requirement: updated.rows[0] });
    }
  );

  // Client collection request aliases matching src/services/api.ts
  router.post(
    '/client/collection-requests',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'COLLECTION_REQ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || actor.userId);
      const title = String(body.title || 'Requested Document');
      const category = String(body.category || 'GENERAL');
      const taxYear = Number(body.taxYear || 2025);
      const requirementId = `req_${crypto.randomUUID()}`;
      await db.query(
        `INSERT INTO taxguard_document_requirements (
          requirement_id, tenant_id, client_id, case_id, tax_year, title, category, required, status
        ) VALUES ($1, $2, $3, $4, $5, $6, $7, TRUE, 'REQUESTED')`,
        [requirementId, actor.tenantId, clientId, body.caseId || null, taxYear, title, category]
      );
      res.status(201).json({ id: requirementId, status: 'REQUESTED', title, category });
    }
  );

  router.patch(
    '/client/collection-requests/:id',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'COLLECTION_REQ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const status = String(req.body?.status || 'ACCEPTED').toUpperCase();
      await db.query(
        `UPDATE taxguard_document_requirements SET status = $1, updated_at = NOW() WHERE requirement_id = $2 AND tenant_id = $3`,
        [status, req.params.id, actor.tenantId]
      );
      res.json({ id: req.params.id, status });
    }
  );

  // --- Module 7: W-2 and W-2C Evidence Matching ---
  router.post(
    '/stage2/w2-reconciliation',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'W2_RECON_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const caseId = String(body.caseId || '').trim();
      const clientId = String(body.clientId || '').trim();
      const taxYear = Number(body.taxYear || 2025);
      const w2DocumentId = String(body.w2DocumentId || '').trim();
      const w2cDocumentId = body.w2cDocumentId ? String(body.w2cDocumentId).trim() : null;

      if (!caseId || !clientId || !w2DocumentId) {
        res.status(400).json({ code: 'INVALID_W2_INPUT', error: 'caseId, clientId, and w2DocumentId are required.' });
        return;
      }

      const w2Res = await db.query(
        `SELECT * FROM taxguard_documents WHERE tenant_id = $1 AND document_id = $2`,
        [actor.tenantId, w2DocumentId]
      );
      const w2Doc = w2Res.rows[0];
      if (!w2Doc) {
        res.status(404).json({ code: 'W2_DOCUMENT_NOT_FOUND', error: 'Original W-2 document not found.' });
        return;
      }

      let w2cDoc: any = null;
      if (w2cDocumentId) {
        const w2cRes = await db.query(
          `SELECT * FROM taxguard_documents WHERE tenant_id = $1 AND document_id = $2`,
          [actor.tenantId, w2cDocumentId]
        );
        w2cDoc = w2cRes.rows[0];
        if (!w2cDoc) {
          res.status(404).json({ code: 'W2C_DOCUMENT_NOT_FOUND', error: 'Corrected W-2C document not found.' });
          return;
        }
      }

      const origFields = w2Doc.extracted_fields || {};
      const corrFields = w2cDoc?.extracted_fields || body.correctedFields || origFields;
      const origWages = Number(body.originalWagesCents ?? origFields.box1WagesCents ?? 0);
      const corrWages = Number(body.correctedWagesCents ?? corrFields.box1WagesCents ?? origWages);
      const origWithholding = Number(body.originalWithholdingCents ?? origFields.box2FederalWithholdingCents ?? 0);
      const corrWithholding = Number(body.correctedWithholdingCents ?? corrFields.box2FederalWithholdingCents ?? origWithholding);

      const wageVariance = corrWages - origWages;
      const withholdingVariance = corrWithholding - origWithholding;
      const discrepancies: Array<{ field: string; originalCents: number; correctedCents: number; varianceCents: number }> = [];
      if (wageVariance !== 0) {
        discrepancies.push({ field: 'Box 1 Wages', originalCents: origWages, correctedCents: corrWages, varianceCents: wageVariance });
      }
      if (withholdingVariance !== 0) {
        discrepancies.push({ field: 'Box 2 Federal Withholding', originalCents: origWithholding, correctedCents: corrWithholding, varianceCents: withholdingVariance });
      }

      const matchStatus = w2cDoc
        ? 'CORRECTED_SUPERSEDED'
        : discrepancies.length > 0
          ? 'VARIANCE_REQUIRES_REVIEW'
          : 'MATCHED';
      const employerEinMasked = String(body.employerEinMasked || origFields.employerEinMasked || 'XX-XXX0000');
      const reconciliationId = `w2r_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_w2_reconciliations (
            reconciliation_id, tenant_id, case_id, client_id, tax_year, employer_ein_masked,
            w2_document_id, w2c_document_id, original_wages_cents, corrected_wages_cents,
            wage_variance_cents, original_withholding_cents, corrected_withholding_cents,
            withholding_variance_cents, match_status, discrepancies, reconciled_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16::jsonb,$17)`,
          [
            reconciliationId,
            actor.tenantId,
            caseId,
            clientId,
            taxYear,
            employerEinMasked,
            w2DocumentId,
            w2cDocumentId,
            origWages,
            corrWages,
            wageVariance,
            origWithholding,
            corrWithholding,
            withholdingVariance,
            matchStatus,
            JSON.stringify(discrepancies),
            actor.userId,
          ]
        );
        if (w2cDocumentId) {
          await tx.query(
            `UPDATE taxguard_documents SET review_status = 'SUPERSEDED', superseded_by = $1, updated_at = NOW()
             WHERE tenant_id = $2 AND document_id = $3`,
            [w2cDocumentId, actor.tenantId, w2DocumentId]
          );
        }
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'W2_W2C_RECONCILIATION_RECORDED',
          resourceType: 'w2_reconciliation',
          resourceId: reconciliationId,
          outcome: 'SUCCESS',
          details: { caseId, matchStatus, wageVariance, withholdingVariance },
        });
      });

      res.status(201).json({
        reconciliationId,
        caseId,
        matchStatus,
        wageVarianceCents: wageVariance,
        withholdingVarianceCents: withholdingVariance,
        discrepancies,
      });
    }
  );

  router.get(
    '/stage2/w2-reconciliation/:caseId',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'W2_RECON_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_w2_reconciliations WHERE tenant_id = $1 AND case_id = $2 ORDER BY created_at DESC`,
        [actor.tenantId, req.params.caseId]
      );
      res.json({ reconciliations: rows.rows });
    }
  );

  // --- Module 8: Stage 03 Validation & Reconciliation ---
  router.post(
    '/stage3/validate',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'STAGE3_VALIDATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const caseId = String(req.body?.caseId || '').trim();
      const clientId = String(req.body?.clientId || '').trim();
      const taxYear = Number(req.body?.taxYear || 2025);
      if (!caseId || !clientId) {
        res.status(400).json({ code: 'INVALID_STAGE3_INPUT', error: 'caseId and clientId are required.' });
        return;
      }

      const [reqRows, docRows, w2Rows] = await Promise.all([
        db.query(`SELECT * FROM taxguard_document_requirements WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`, [actor.tenantId, clientId, taxYear]),
        db.query(`SELECT * FROM taxguard_documents WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`, [actor.tenantId, clientId, taxYear]),
        db.query(`SELECT * FROM taxguard_w2_reconciliations WHERE tenant_id = $1 AND case_id = $2`, [actor.tenantId, caseId]),
      ]);

      const exceptions: Array<{ code: string; severity: string; message: string }> = [];
      const missingReqs = reqRows.rows.filter((r) => r.required && !['UPLOADED', 'VERIFIED', 'ACCEPTED', 'WAIVED', 'NOT_APPLICABLE'].includes(r.status));
      if (missingReqs.length > 0) {
        exceptions.push({ code: 'MISSING_REQUIRED_DOCUMENTS', severity: 'HIGH', message: `${missingReqs.length} required document(s) are still missing.` });
      }
      const quarantined = docRows.rows.filter((d) => d.scan_status !== 'CLEAN');
      if (quarantined.length > 0) {
        exceptions.push({ code: 'UNSCANNED_OR_QUARANTINED_FILES', severity: 'CRITICAL', message: `${quarantined.length} document(s) have not cleared CLEAN scan status.` });
      }
      const unresolvedW2 = w2Rows.rows.filter((w) => w.match_status === 'VARIANCE_REQUIRES_REVIEW');
      if (unresolvedW2.length > 0) {
        exceptions.push({ code: 'W2_VARIANCE_UNRESOLVED', severity: 'HIGH', message: `${unresolvedW2.length} W-2/W-2C variance(s) require reviewer resolution.` });
      }

      const overallStatus = exceptions.some((e) => e.severity === 'CRITICAL')
        ? 'BLOCKED'
        : exceptions.length > 0
          ? 'EXCEPTIONS_OPEN'
          : 'PASSED';
      const checks = [
        { rule: 'REQUIRED_CHECKLIST_COMPLETE', passed: missingReqs.length === 0 },
        { rule: 'CLEAN_SCAN_GATE', passed: quarantined.length === 0 },
        { rule: 'W2_W2C_MATCHED', passed: unresolvedW2.length === 0 },
      ];
      const validationId = `val3_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_stage3_validations (
            validation_id, tenant_id, case_id, client_id, tax_year, overall_status, checks, exceptions, validated_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8::jsonb, $9)`,
          [validationId, actor.tenantId, caseId, clientId, taxYear, overallStatus, JSON.stringify(checks), JSON.stringify(exceptions), actor.userId]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'STAGE3_VALIDATION_EXECUTED',
          resourceType: 'stage3_validation',
          resourceId: validationId,
          outcome: 'SUCCESS',
          details: { caseId, overallStatus, exceptionCount: exceptions.length },
        });
      });

      res.status(201).json({ validationId, caseId, overallStatus, checks, exceptions });
    }
  );

  router.get(
    '/stage3/validations/:caseId',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'STAGE3_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_stage3_validations WHERE tenant_id = $1 AND case_id = $2 ORDER BY created_at DESC LIMIT 25`,
        [actor.tenantId, req.params.caseId]
      );
      res.json({ validations: rows.rows });
    }
  );

  return router;
}
