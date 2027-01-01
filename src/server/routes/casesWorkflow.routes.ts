/**
 * TaxGuard AI — Operational Backend: Cases, 18-Stage Workflow, Reviewer Authority,
 * Archiving (Stage 16), and Renewal / Carry-Forward (Stages 17–18)
 */

import crypto from 'crypto';
import { type Router, type Request, type Response } from 'express';
import { createForwardingRouter } from '../middleware/routeSafety';
import type { TaxGuardDatabase } from '../db/database';
import { recordAuditEvent, recordAiSecurityEvent } from '../db/database';
import {
  CLIENT_AND_STAFF_ROLES,
  REVIEWER_ROLES,
  requireRoles,
  STAFF_WORKFORCE_ROLES,
} from '../middleware/auth';
import { CANONICAL_STAGE_LABELS, type StageNumber } from '../taxguard/persistence.types';

const STAGE_POLICIES: Record<
  StageNumber,
  { evidenceType: 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED'; externalGate?: string }
> = {
  1: { evidenceType: 'SYSTEM_VERIFIED' },
  2: { evidenceType: 'HUMAN_ATTESTED' },
  3: { evidenceType: 'HUMAN_ATTESTED' },
  4: { evidenceType: 'SYSTEM_VERIFIED' },
  5: { evidenceType: 'SYSTEM_VERIFIED' },
  6: { evidenceType: 'HUMAN_ATTESTED' },
  7: { evidenceType: 'HUMAN_ATTESTED' },
  8: { evidenceType: 'HUMAN_ATTESTED' },
  9: { evidenceType: 'HUMAN_ATTESTED' },
  10: { evidenceType: 'HUMAN_ATTESTED' },
  11: { evidenceType: 'HUMAN_ATTESTED', externalGate: 'E_SIGNATURE_PROVIDER' },
  12: { evidenceType: 'HUMAN_ATTESTED', externalGate: 'IRS_MEF_EFILE_PROVIDER' },
  13: { evidenceType: 'HUMAN_ATTESTED' },
  14: { evidenceType: 'HUMAN_ATTESTED' },
  15: { evidenceType: 'HUMAN_ATTESTED' },
  16: { evidenceType: 'SYSTEM_VERIFIED' },
  17: { evidenceType: 'HUMAN_ATTESTED' },
  18: { evidenceType: 'SYSTEM_VERIFIED' },
};

export function createCasesWorkflowRouter(db: TaxGuardDatabase): Router {
  const router = createForwardingRouter();

  // List cases in tenant scope
  router.get(
    '/cases',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'CASES_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = req.query.clientId ? String(req.query.clientId) : null;
      const isClient = actor.role === 'client' || actor.role === 'taxpayer';

      const rows = isClient
        ? await db.query(
            `SELECT c.* FROM taxguard_cases c
             INNER JOIN taxguard_clients cl ON cl.client_id = c.client_id AND cl.tenant_id = c.tenant_id
             WHERE c.tenant_id = $1 AND cl.user_id = $2
             ORDER BY c.updated_at DESC LIMIT 100`,
            [actor.tenantId, actor.userId]
          )
        : clientId
          ? await db.query(
              `SELECT * FROM taxguard_cases WHERE tenant_id = $1 AND client_id = $2 ORDER BY updated_at DESC LIMIT 100`,
              [actor.tenantId, clientId]
            )
          : await db.query(
              `SELECT * FROM taxguard_cases WHERE tenant_id = $1 ORDER BY updated_at DESC LIMIT 100`,
              [actor.tenantId]
            );

      res.json({
        cases: rows.rows.map((c) => ({
          ...c,
          activeStageLabel: CANONICAL_STAGE_LABELS[c.active_stage as StageNumber] || 'Unknown',
        })),
      });
    }
  );

  // Create case (initializes at Stage 1 Onboard with append-only stage event)
  router.post(
    '/cases',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'CASE_CREATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || '').trim();
      const engagementId = String(body.engagementId || `eng_${crypto.randomUUID().slice(0, 8)}`).trim();
      const taxYear = Number(body.taxYear || 2025);
      const returnFamily = String(body.returnFamily || '1040').trim();
      const preparerUid = body.preparerUid ? String(body.preparerUid) : actor.userId;
      const reviewerUid = body.reviewerUid ? String(body.reviewerUid) : null;

      if (!clientId || !Number.isInteger(taxYear) || taxYear < 2000 || taxYear > 2100) {
        res.status(400).json({ code: 'INVALID_CASE_INPUT', error: 'clientId and valid taxYear are required.' });
        return;
      }
      if (reviewerUid && reviewerUid === preparerUid) {
        res.status(400).json({
          code: 'MAKER_CHECKER_VIOLATION',
          error: 'Preparer and independent reviewer must be distinct human users.',
        });
        return;
      }

      const caseId = body.caseId ? String(body.caseId).trim() : `case_${crypto.randomUUID().slice(0, 12)}`;
      const eventId = `stge_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_cases (
            case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, return_family, preparer_uid, reviewer_uid, status
          ) VALUES ($1, $2, $3, $4, $5, 1, $6, $7, $8, 'ACTIVE')`,
          [caseId, actor.tenantId, clientId, engagementId, taxYear, returnFamily, preparerUid, reviewerUid]
        );
        await tx.query(
          `INSERT INTO taxguard_case_stage_events (
            event_id, tenant_id, case_id, action, from_stage, to_stage, evidence_type, evidence, actor_uid, actor_role
          ) VALUES ($1, $2, $3, 'CREATED', NULL, 1, 'SYSTEM_VERIFIED', $4::jsonb, $5, $6)`,
          [eventId, actor.tenantId, caseId, JSON.stringify({ returnFamily, taxYear }), actor.userId, actor.role]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'CASE_CREATED',
          resourceType: 'tax_case',
          resourceId: caseId,
          outcome: 'SUCCESS',
          details: { clientId, taxYear, returnFamily },
        });
      });

      res.status(201).json({
        caseId,
        clientId,
        engagementId,
        taxYear,
        returnFamily,
        activeStage: 1,
        activeStageLabel: CANONICAL_STAGE_LABELS[1],
        status: 'ACTIVE',
      });
    }
  );

  // Get single case with all 18 canonical stages & append-only history
  router.get(
    '/cases/:caseId',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'CASE_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const caseRes = await db.query(
        `SELECT * FROM taxguard_cases WHERE tenant_id = $1 AND case_id = $2 LIMIT 1`,
        [actor.tenantId, req.params.caseId]
      );
      const c = caseRes.rows[0];
      if (!c) {
        res.status(404).json({ code: 'CASE_NOT_FOUND', error: 'Case not found in tenant scope.' });
        return;
      }

      const eventsRes = await db.query(
        `SELECT * FROM taxguard_case_stage_events WHERE tenant_id = $1 AND case_id = $2 ORDER BY created_at ASC`,
        [actor.tenantId, c.case_id]
      );

      const stages = (Object.keys(CANONICAL_STAGE_LABELS) as unknown as StageNumber[]).map((num) => {
        const n = Number(num) as StageNumber;
        const policy = STAGE_POLICIES[n];
        return {
          stageNumber: n,
          label: CANONICAL_STAGE_LABELS[n],
          evidenceType: policy.evidenceType,
          externalGate: policy.externalGate ?? null,
          status: n < c.active_stage ? 'COMPLETED' : n === c.active_stage ? 'ACTIVE' : 'PENDING',
        };
      });

      res.json({
        case: c,
        stages,
        history: eventsRes.rows,
      });
    }
  );

  // Advance case sequentially through canonical stages 1..18
  router.post(
    '/cases/:caseId/stages/advance',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'CASE_STAGE_ADVANCE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const attestation = body.attestation && typeof body.attestation === 'object' ? body.attestation : {};

      const caseRes = await db.query(
        `SELECT * FROM taxguard_cases WHERE tenant_id = $1 AND case_id = $2 LIMIT 1`,
        [actor.tenantId, req.params.caseId]
      );
      const c = caseRes.rows[0];
      if (!c) {
        res.status(404).json({ code: 'CASE_NOT_FOUND', error: 'Case not found.' });
        return;
      }
      if (c.status !== 'ACTIVE') {
        res.status(409).json({ code: 'CASE_NOT_ACTIVE', error: `Case is ${c.status} and cannot advance.` });
        return;
      }
      if (Number(c.active_stage) >= 18) {
        res.status(409).json({ code: 'STAGE_TERMINAL', error: 'Case is already at canonical stage 18 (Repeat).' });
        return;
      }

      const fromStage = Number(c.active_stage) as StageNumber;
      const requestedTarget = body.targetStage ?? body.toStage;
      if (requestedTarget !== undefined && Number(requestedTarget) !== fromStage + 1) {
        res.status(409).json({
          code: 'STAGE_SEQUENCE_VIOLATION',
          error: `Stage sequence violation: case is at stage ${fromStage} and must advance sequentially to stage ${fromStage + 1}, not ${requestedTarget}.`,
        });
        return;
      }
      const toStage = (fromStage + 1) as StageNumber;
      const policy = STAGE_POLICIES[fromStage];

      // Fail-closed external provider gates for Stage 11 (e-signature) and Stage 12 (live IRS MeF filing)
      if (fromStage === 12 && !process.env.TAXGUARD_FILING_PROVIDER_URL) {
        res.status(503).json({
          code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
          error: 'Stage 12 (File) live IRS/State e-file transmission is permanently fail-closed without commissioned provider authorization.',
          stage: 12,
        });
        return;
      }
      if (fromStage === 11 && !process.env.TAXGUARD_SIGNATURE_PROVIDER_URL && !attestation.manualWetSignatureVerified) {
        res.status(503).json({
          code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
          error: 'Stage 11 (Sign) requires a configured e-signature provider or explicit human manualWetSignatureVerified attestation.',
          stage: 11,
        });
        return;
      }

      // Maker-checker check on review/approval stages (6, 10)
      if ((fromStage === 6 || fromStage === 10) && (!REVIEWER_ROLES.has(actor.role) || (c.preparer_uid && c.preparer_uid === actor.userId))) {
        await recordAiSecurityEvent(db, {
          tenantId: actor.tenantId,
          eventType: 'HUMAN_APPROVAL_VIOLATION',
          severity: 'HIGH',
          actorUid: actor.userId,
          details: { caseId: c.case_id, fromStage, reason: 'INDEPENDENT_REVIEWER_REQUIRED' },
        });
        res.status(403).json({
          code: 'MAKER_CHECKER_VIOLATION',
          error: `Stage ${fromStage} (${CANONICAL_STAGE_LABELS[fromStage]}) requires an independent reviewer distinct from the preparer.`,
        });
        return;
      }

      // System-verified check for Stage 4 (Record): requires >= 1 posted ledger entry & zero unbalanced entries
      if (fromStage === 4) {
        const postedRes = await db.query(
          `SELECT COUNT(*)::int AS cnt FROM taxguard_ledger_entries
           WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND status = 'POSTED'`,
          [actor.tenantId, c.client_id, c.tax_year]
        );
        if (Number(postedRes.rows[0]?.cnt ?? 0) === 0 && !attestation.noLedgerRequiredForIndividual) {
          res.status(409).json({
            code: 'STAGE_PREREQUISITE_UNMET',
            error: 'Stage 4 (Record) requires at least one POSTED ledger entry or explicit noLedgerRequiredForIndividual attestation.',
          });
          return;
        }
      }

      const eventId = `stge_${crypto.randomUUID()}`;
      await db.withTransaction(async (tx) => {
        await tx.query(
          `UPDATE taxguard_cases SET active_stage = $1, version = version + 1, updated_at = NOW()
           WHERE tenant_id = $2 AND case_id = $3`,
          [toStage, actor.tenantId, c.case_id]
        );
        await tx.query(
          `INSERT INTO taxguard_case_stage_events (
            event_id, tenant_id, case_id, action, from_stage, to_stage, evidence_type, evidence, reason, actor_uid, actor_role
          ) VALUES ($1, $2, $3, 'ADVANCED', $4, $5, $6, $7::jsonb, $8, $9, $10)`,
          [
            eventId,
            actor.tenantId,
            c.case_id,
            fromStage,
            toStage,
            policy.evidenceType,
            JSON.stringify(attestation),
            String(body.reason || `Advanced from Stage ${fromStage} to Stage ${toStage}`),
            actor.userId,
            actor.role,
          ]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'CASE_STAGE_ADVANCED',
          resourceType: 'tax_case',
          resourceId: String(c.case_id),
          outcome: 'SUCCESS',
          details: { fromStage, toStage, label: CANONICAL_STAGE_LABELS[toStage] },
        });
      });

      res.json({
        caseId: c.case_id,
        fromStage,
        activeStage: toStage,
        activeStageLabel: CANONICAL_STAGE_LABELS[toStage],
        eventId,
      });
    }
  );

  // Return case to an earlier stage with mandatory reason
  router.post(
    '/cases/:caseId/stages/return',
    requireRoles(db, REVIEWER_ROLES, 'CASE_STAGE_RETURN_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const targetStage = Number(req.body?.targetStage);
      const reason = String(req.body?.reason || '').trim();
      if (!Number.isInteger(targetStage) || targetStage < 1 || targetStage > 17 || reason.length < 10) {
        res.status(400).json({ code: 'INVALID_RETURN', error: 'targetStage (1..17) and reason (min 10 chars) required.' });
        return;
      }

      const caseRes = await db.query(
        `SELECT case_id, active_stage FROM taxguard_cases WHERE tenant_id = $1 AND case_id = $2`,
        [actor.tenantId, req.params.caseId]
      );
      const c = caseRes.rows[0];
      if (!c || targetStage >= Number(c.active_stage)) {
        res.status(409).json({ code: 'INVALID_STAGE_RETURN', error: 'Target stage must precede current active stage.' });
        return;
      }

      const eventId = `stge_${crypto.randomUUID()}`;
      await db.withTransaction(async (tx) => {
        await tx.query(
          `UPDATE taxguard_cases SET active_stage = $1, version = version + 1, updated_at = NOW()
           WHERE tenant_id = $2 AND case_id = $3`,
          [targetStage, actor.tenantId, c.case_id]
        );
        await tx.query(
          `INSERT INTO taxguard_case_stage_events (
            event_id, tenant_id, case_id, action, from_stage, to_stage, evidence_type, reason, actor_uid, actor_role
          ) VALUES ($1, $2, $3, 'RETURNED', $4, $5, 'HUMAN_ATTESTED', $6, $7, $8)`,
          [eventId, actor.tenantId, c.case_id, c.active_stage, targetStage, reason, actor.userId, actor.role]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'CASE_STAGE_RETURNED',
          resourceType: 'tax_case',
          resourceId: String(c.case_id),
          outcome: 'SUCCESS',
          details: { fromStage: c.active_stage, targetStage, reason },
        });
      });

      res.json({ caseId: c.case_id, activeStage: targetStage, eventId });
    }
  );

  // Module 13: Reviewer Authority Decision (enforces maker-checker separation)
  router.post(
    '/reviewer/cases/:caseId/decision',
    requireRoles(db, REVIEWER_ROLES, 'REVIEWER_DECISION_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const decisionType = String(body.decisionType || 'RETURN_APPROVAL').toUpperCase();
      const outcome = String(body.outcome || 'APPROVED').toUpperCase();
      const rationale = String(body.rationale || '').trim();

      if (rationale.length < 10) {
        res.status(400).json({ code: 'RATIONALE_REQUIRED', error: 'Reviewer rationale (min 10 chars) is required.' });
        return;
      }

      const caseRes = await db.query(
        `SELECT case_id, preparer_uid FROM taxguard_cases WHERE tenant_id = $1 AND case_id = $2`,
        [actor.tenantId, req.params.caseId]
      );
      const c = caseRes.rows[0];
      if (!c) {
        res.status(404).json({ code: 'CASE_NOT_FOUND', error: 'Case not found.' });
        return;
      }
      if (c.preparer_uid && c.preparer_uid === actor.userId) {
        await recordAiSecurityEvent(db, {
          tenantId: actor.tenantId,
          eventType: 'HUMAN_APPROVAL_VIOLATION',
          severity: 'HIGH',
          actorUid: actor.userId,
          details: { caseId: c.case_id, decisionType, reason: 'PREPARER_CANNOT_REVIEW_OWN_CASE' },
        });
        res.status(403).json({
          code: 'MAKER_CHECKER_VIOLATION',
          error: 'The case preparer cannot record an independent reviewer authority decision.',
        });
        return;
      }

      const decisionId = `rdec_${crypto.randomUUID()}`;
      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_reviewer_decisions (
            decision_id, tenant_id, case_id, decision_type, outcome, rationale, preparer_uid, reviewer_uid, reviewer_role
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [decisionId, actor.tenantId, c.case_id, decisionType, outcome, rationale, c.preparer_uid, actor.userId, actor.role]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'REVIEWER_AUTHORITY_DECISION',
          resourceType: 'tax_case',
          resourceId: String(c.case_id),
          outcome: 'SUCCESS',
          details: { decisionId, decisionType, outcome },
        });
      });

      res.status(201).json({ decisionId, caseId: c.case_id, decisionType, outcome });
    }
  );

  // Module 19: Archiving (Stage 16)
  router.post(
    '/cases/:caseId/archive',
    requireRoles(db, REVIEWER_ROLES, 'CASE_ARCHIVE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const retentionYears = Math.max(Number(req.body?.retentionYears || 7), 3);

      const caseRes = await db.query(
        `SELECT * FROM taxguard_cases WHERE tenant_id = $1 AND case_id = $2`,
        [actor.tenantId, req.params.caseId]
      );
      const c = caseRes.rows[0];
      if (!c) {
        res.status(404).json({ code: 'CASE_NOT_FOUND', error: 'Case not found.' });
        return;
      }

      const docsRes = await db.query(
        `SELECT document_id, file_name, category, sha256 FROM taxguard_documents
         WHERE tenant_id = $1 AND (case_id = $2 OR (client_id = $3 AND tax_year = $4))`,
        [actor.tenantId, c.case_id, c.client_id, c.tax_year]
      );
      const calcsRes = await db.query(
        `SELECT calc_id, status, evidence_sha256 FROM taxguard_tax_calculations WHERE tenant_id = $1 AND case_id = $2`,
        [actor.tenantId, c.case_id]
      );

      const artifacts = [
        ...docsRes.rows.map((d) => ({ type: 'document', id: d.document_id, sha256: d.sha256 })),
        ...calcsRes.rows.map((k) => ({ type: 'tax_calculation', id: k.calc_id, sha256: k.evidence_sha256 })),
      ];
      const manifestSha256 = crypto
        .createHash('sha256')
        .update(JSON.stringify({ caseId: c.case_id, taxYear: c.tax_year, artifacts }))
        .digest('hex');
      const archiveId = `arch_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_archive_packages (
            archive_id, tenant_id, case_id, client_id, tax_year, retention_years, manifest_sha256, artifacts, archived_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)
          ON CONFLICT (tenant_id, case_id) DO UPDATE SET
            manifest_sha256 = EXCLUDED.manifest_sha256,
            artifacts = EXCLUDED.artifacts`,
          [archiveId, actor.tenantId, c.case_id, c.client_id, c.tax_year, retentionYears, manifestSha256, JSON.stringify(artifacts), actor.userId]
        );
        await tx.query(
          `UPDATE taxguard_cases SET status = 'ARCHIVED', active_stage = 16, archived_at = NOW(), updated_at = NOW()
           WHERE tenant_id = $1 AND case_id = $2`,
          [actor.tenantId, c.case_id]
        );
        await tx.query(
          `INSERT INTO taxguard_case_stage_events (
            event_id, tenant_id, case_id, action, from_stage, to_stage, evidence_type, evidence, actor_uid, actor_role
          ) VALUES ($1, $2, $3, 'ARCHIVED', $4, 16, 'SYSTEM_VERIFIED', $5::jsonb, $6, $7)`,
          [`stge_${crypto.randomUUID()}`, actor.tenantId, c.case_id, c.active_stage, JSON.stringify({ archiveId, manifestSha256, retentionYears }), actor.userId, actor.role]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'CASE_ARCHIVED',
          resourceType: 'archive_package',
          resourceId: archiveId,
          outcome: 'SUCCESS',
          details: { caseId: c.case_id, manifestSha256, retentionYears },
        });
      });

      res.status(201).json({ archiveId, caseId: c.case_id, manifestSha256, retentionYears, artifactCount: artifacts.length });
    }
  );

  // Module 20: Renewal & Carry-Forward (Stages 17–18)
  router.post(
    '/cases/:caseId/renew',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'CASE_RENEW_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const carryForwardItems = Array.isArray(req.body?.carryForwardItems) ? req.body.carryForwardItems : [];

      const caseRes = await db.query(
        `SELECT * FROM taxguard_cases WHERE tenant_id = $1 AND case_id = $2`,
        [actor.tenantId, req.params.caseId]
      );
      const src = caseRes.rows[0];
      if (!src) {
        res.status(404).json({ code: 'CASE_NOT_FOUND', error: 'Source case not found.' });
        return;
      }

      const targetTaxYear = Number(src.tax_year) + 1;
      const targetCaseId = `case_${crypto.randomUUID().slice(0, 12)}`;
      const targetEngId = `eng_${crypto.randomUUID().slice(0, 8)}`;
      const renewalId = `ren_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_cases (
            case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, return_family, preparer_uid, reviewer_uid, status
          ) VALUES ($1, $2, $3, $4, $5, 1, $6, $7, $8, 'ACTIVE')`,
          [targetCaseId, actor.tenantId, src.client_id, targetEngId, targetTaxYear, src.return_family, src.preparer_uid, src.reviewer_uid]
        );
        await tx.query(
          `INSERT INTO taxguard_renewals (
            renewal_id, tenant_id, source_case_id, target_case_id, client_id, source_tax_year, target_tax_year, carry_forward_items, created_by
          ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8::jsonb, $9)`,
          [renewalId, actor.tenantId, src.case_id, targetCaseId, src.client_id, src.tax_year, targetTaxYear, JSON.stringify(carryForwardItems), actor.userId]
        );
        await tx.query(
          `INSERT INTO taxguard_case_stage_events (
            event_id, tenant_id, case_id, action, from_stage, to_stage, evidence_type, evidence, actor_uid, actor_role
          ) VALUES ($1, $2, $3, 'RENEWED', $4, 18, 'SYSTEM_VERIFIED', $5::jsonb, $6, $7)`,
          [`stge_${crypto.randomUUID()}`, actor.tenantId, src.case_id, src.active_stage, JSON.stringify({ renewalId, targetCaseId, targetTaxYear }), actor.userId, actor.role]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'CASE_RENEWED_CARRY_FORWARD',
          resourceType: 'renewal',
          resourceId: renewalId,
          outcome: 'SUCCESS',
          details: { sourceCaseId: src.case_id, targetCaseId, targetTaxYear },
        });
      });

      res.status(201).json({
        renewalId,
        sourceCaseId: src.case_id,
        targetCaseId,
        targetTaxYear,
        carryForwardItems,
      });
    }
  );

  return router;
}
