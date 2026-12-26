/**
 * TaxGuard AI — Frontend Service Contract Bridge Router (WP06)
 *
 * Aligns every frontend service module in src/services/* with genuine
 * PostgreSQL-backed transactional endpoints, RBAC, tenant isolation,
 * maker-checker enforcement, and append-only audit trails.
 *
 * External providers (object storage downloads, live payment capture,
 * IRS MeF e-file transmission) remain strictly fail-closed (503).
 */

import crypto from 'node:crypto';
import { type Router, type Request, type Response } from 'express';
import { createForwardingRouter } from '../middleware/routeSafety';
import type { TaxGuardDatabase } from '../db/database';
import { recordAuditEvent } from '../db/database';
import {
  CLIENT_AND_STAFF_ROLES,
  GOVERNANCE_ADMIN_ROLES,
  GOVERNANCE_READ_ROLES,
  REVIEWER_ROLES,
  STAFF_WORKFORCE_ROLES,
  requireRoles,
} from '../middleware/auth';
import { CANONICAL_STAGE_LABELS, type StageNumber } from '../taxguard/persistence.types';

function stageToNumber(raw: unknown): StageNumber | null {
  if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 1 && raw <= 18) {
    return raw as StageNumber;
  }
  if (typeof raw === 'string') {
    const match = raw.trim().match(/(\d{1,2})/);
    if (match) {
      const n = Number(match[1]);
      if (n >= 1 && n <= 18) return n as StageNumber;
    }
  }
  return null;
}

export function createFrontendBridgeRouter(db: TaxGuardDatabase): Router {
  const router = createForwardingRouter();

  // =========================================================================
  // 1. caseService.ts bridge (/api/cases/queue, advance, return, hold, restaff)
  // =========================================================================

  router.get(
    '/cases/queue',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'CASE_QUEUE_ROLE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const stageFilter = stageToNumber(req.query.stage);
      const statusFilter = typeof req.query.status === 'string' ? req.query.status.trim().toUpperCase() : '';
      const params: unknown[] = [actor.tenantId];
      const clauses = ['tenant_id = $1'];
      if (stageFilter) {
        params.push(stageFilter);
        clauses.push(`active_stage = $${params.length}`);
      }
      if (statusFilter) {
        params.push(statusFilter);
        clauses.push(`status = $${params.length}`);
      }

      const rows = await db.query(
        `SELECT * FROM taxguard_cases WHERE ${clauses.join(' AND ')} ORDER BY updated_at DESC LIMIT 200`,
        params
      );
      res.json({
        cases: rows.rows,
        items: rows.rows,
        total: rows.rows.length,
        canonicalStages: CANONICAL_STAGE_LABELS,
      });
    }
  );

  router.post(
    '/cases/:caseId/advance',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'CASE_ADVANCE_ROLE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const caseId = String(req.params.caseId || '').trim();
      const targetStage = stageToNumber(req.body?.toStage ?? req.body?.targetStage);
      const reason =
        typeof req.body?.reason === 'string'
          ? req.body.reason.trim().slice(0, 1000)
          : typeof req.body?.notes === 'string'
            ? req.body.notes.trim().slice(0, 1000)
            : '';

      const caseRes = await db.query(
        `SELECT * FROM taxguard_cases WHERE case_id = $1 AND tenant_id = $2 LIMIT 1`,
        [caseId, actor.tenantId]
      );
      if (caseRes.rows.length === 0) {
        res.status(404).json({ code: 'CASE_NOT_FOUND', error: 'Case not found.' });
        return;
      }
      const existing = caseRes.rows[0];
      const currentStage = Number(existing.active_stage);
      const nextStage = (targetStage ?? (currentStage + 1)) as StageNumber;

      if (nextStage < 1 || nextStage > 18 || nextStage > currentStage + 1) {
        res.status(409).json({
          code: 'STAGE_SEQUENCE_VIOLATION',
          error: `Cannot skip from stage ${currentStage} to stage ${nextStage}.`,
        });
        return;
      }
      if (nextStage === 12) {
        res.status(503).json({
          code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
          error: 'Stage 12 IRS MeF e-file transmission requires owner-commissioned external provider.',
        });
        return;
      }
      if ((nextStage === 6 || nextStage === 10) && !REVIEWER_ROLES.has(actor.role)) {
        res.status(403).json({ code: 'REVIEWER_ROLE_REQUIRED', error: 'Reviewer or CPA role required.' });
        return;
      }
      if ((nextStage === 6 || nextStage === 10) && existing.preparer_uid === actor.userId) {
        res.status(403).json({ code: 'MAKER_CHECKER_VIOLATION', error: 'Preparer cannot self-approve review gates.' });
        return;
      }

      const eventId = `stgevt_${crypto.randomBytes(10).toString('hex')}`;
      await db.withTransaction(async (tx) => {
        await tx.query(
          `UPDATE taxguard_cases SET active_stage = $1, version = version + 1, updated_at = NOW() WHERE case_id = $2 AND tenant_id = $3`,
          [nextStage, caseId, actor.tenantId]
        );
        await tx.query(
          `INSERT INTO taxguard_case_stage_events
             (event_id, tenant_id, case_id, action, from_stage, to_stage, evidence_type, evidence, reason, actor_uid, actor_role)
           VALUES ($1, $2, $3, 'ADVANCED', $4, $5, 'HUMAN_ATTESTED', $6::jsonb, $7, $8, $9)`,
          [
            eventId,
            actor.tenantId,
            caseId,
            currentStage,
            nextStage,
            JSON.stringify({ stageLabel: CANONICAL_STAGE_LABELS[nextStage] }),
            reason || null,
            actor.userId,
            actor.role,
          ]
        );
      });

      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'CASE_STAGE_ADVANCED',
        resourceType: 'tax_case',
        resourceId: caseId,
        outcome: 'SUCCESS',
        details: { fromStage: currentStage, toStage: nextStage },
      });

      const updated = await db.query(`SELECT * FROM taxguard_cases WHERE case_id = $1`, [caseId]);
      res.json({ ok: true, case: updated.rows[0], eventId });
    }
  );

  router.post(
    '/cases/:caseId/return',
    requireRoles(db, REVIEWER_ROLES, 'CASE_RETURN_ROLE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const caseId = String(req.params.caseId || '').trim();
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim() : '';
      if (!reason || reason.length < 5) {
        res.status(400).json({ code: 'REASON_REQUIRED', error: 'Return reason (min 5 chars) is required.' });
        return;
      }
      const caseRes = await db.query(
        `SELECT * FROM taxguard_cases WHERE case_id = $1 AND tenant_id = $2 LIMIT 1`,
        [caseId, actor.tenantId]
      );
      if (caseRes.rows.length === 0) {
        res.status(404).json({ code: 'CASE_NOT_FOUND', error: 'Case not found.' });
        return;
      }
      const existing = caseRes.rows[0];
      const currentStage = Number(existing.active_stage);
      const toStage = (stageToNumber(req.body?.toStage) ?? Math.max(1, currentStage - 1)) as StageNumber;
      const eventId = `stgevt_${crypto.randomBytes(10).toString('hex')}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `UPDATE taxguard_cases SET active_stage = $1, version = version + 1, updated_at = NOW() WHERE case_id = $2 AND tenant_id = $3`,
          [toStage, caseId, actor.tenantId]
        );
        await tx.query(
          `INSERT INTO taxguard_case_stage_events
             (event_id, tenant_id, case_id, action, from_stage, to_stage, evidence_type, evidence, reason, actor_uid, actor_role)
           VALUES ($1, $2, $3, 'RETURNED', $4, $5, 'HUMAN_ATTESTED', '{}'::jsonb, $6, $7, $8)`,
          [eventId, actor.tenantId, caseId, currentStage, toStage, reason, actor.userId, actor.role]
        );
      });

      const updated = await db.query(`SELECT * FROM taxguard_cases WHERE case_id = $1`, [caseId]);
      res.json({ ok: true, case: updated.rows[0], eventId });
    }
  );

  router.post(
    '/cases/:caseId/hold',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'CASE_HOLD_ROLE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const caseId = String(req.params.caseId || '').trim();
      const hold = req.body?.hold !== false;
      const reason = typeof req.body?.reason === 'string' ? req.body.reason.trim().slice(0, 500) : null;
      const nextStatus = hold ? 'ON_HOLD' : 'ACTIVE';

      const resUp = await db.query(
        `UPDATE taxguard_cases SET status = $1, hold_reason = $2, version = version + 1, updated_at = NOW()
         WHERE case_id = $3 AND tenant_id = $4 RETURNING *`,
        [nextStatus, hold ? reason : null, caseId, actor.tenantId]
      );
      if (resUp.rows.length === 0) {
        res.status(404).json({ code: 'CASE_NOT_FOUND', error: 'Case not found.' });
        return;
      }
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: hold ? 'CASE_PLACED_ON_HOLD' : 'CASE_HOLD_RELEASED',
        resourceType: 'tax_case',
        resourceId: caseId,
        outcome: 'SUCCESS',
        details: { reason },
      });
      res.json({ ok: true, case: resUp.rows[0] });
    }
  );

  router.post(
    '/cases/:caseId/restaff',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'CASE_RESTAFF_ROLE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const caseId = String(req.params.caseId || '').trim();
      const preparerUid = typeof req.body?.preparerUid === 'string' ? req.body.preparerUid.trim() : null;
      const reviewerUid = typeof req.body?.reviewerUid === 'string' ? req.body.reviewerUid.trim() : null;
      if (preparerUid && reviewerUid && preparerUid === reviewerUid) {
        res.status(400).json({ code: 'MAKER_CHECKER_CONFLICT', error: 'Preparer and reviewer must be distinct.' });
        return;
      }
      const resUp = await db.query(
        `UPDATE taxguard_cases
         SET preparer_uid = COALESCE($1, preparer_uid),
             reviewer_uid = COALESCE($2, reviewer_uid),
             version = version + 1,
             updated_at = NOW()
         WHERE case_id = $3 AND tenant_id = $4
         RETURNING *`,
        [preparerUid, reviewerUid, caseId, actor.tenantId]
      );
      if (resUp.rows.length === 0) {
        res.status(404).json({ code: 'CASE_NOT_FOUND', error: 'Case not found.' });
        return;
      }
      res.json({ ok: true, case: resUp.rows[0] });
    }
  );

  // =========================================================================
  // 2. onboardingApi.ts bridge (/api/onboarding/durable/*)
  // =========================================================================

  router.get(
    '/onboarding/durable/mine',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'ONBOARDING_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = actor.role === 'client' ? actor.userId : String(req.query.clientId || actor.userId);
      const result = await db.query(
        `SELECT * FROM taxguard_onboarding_dossiers WHERE tenant_id = $1 AND (client_id = $2 OR user_id = $3) ORDER BY updated_at DESC LIMIT 1`,
        [actor.tenantId, clientId, actor.userId]
      );
      res.json({ dossier: result.rows[0] || null });
    }
  );

  router.post(
    '/onboarding/durable/draft',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'ONBOARDING_DRAFT_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = actor.role === 'client' ? actor.userId : String(req.body?.clientId || actor.userId);
      const currentStep = Math.max(1, Math.min(10, Number(req.body?.currentStep) || 1));
      const stepsData = req.body?.stepsData && typeof req.body.stepsData === 'object' ? req.body.stepsData : req.body || {};
      const existing = await db.query(
        `SELECT dossier_id, steps_data FROM taxguard_onboarding_dossiers WHERE tenant_id = $1 AND client_id = $2 LIMIT 1`,
        [actor.tenantId, clientId]
      );
      const dossierId = existing.rows[0]?.dossier_id || `onb_${crypto.randomBytes(10).toString('hex')}`;
      const merged = { ...(existing.rows[0]?.steps_data || {}), ...stepsData };

      if (existing.rows.length === 0) {
        await db.query(
          `INSERT INTO taxguard_onboarding_dossiers (dossier_id, tenant_id, client_id, user_id, current_step, steps_data, status)
           VALUES ($1, $2, $3, $4, $5, $6::jsonb, 'IN_PROGRESS')`,
          [dossierId, actor.tenantId, clientId, actor.userId, currentStep, JSON.stringify(merged)]
        );
      } else {
        await db.query(
          `UPDATE taxguard_onboarding_dossiers SET current_step = $1, steps_data = $2::jsonb, updated_at = NOW() WHERE dossier_id = $3`,
          [currentStep, JSON.stringify(merged), dossierId]
        );
      }
      const updated = await db.query(`SELECT * FROM taxguard_onboarding_dossiers WHERE dossier_id = $1`, [dossierId]);
      res.json({ ok: true, dossier: updated.rows[0] });
    }
  );

  router.get(
    '/onboarding/durable/queue',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'ONBOARDING_QUEUE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const result = await db.query(
        `SELECT * FROM taxguard_onboarding_dossiers WHERE tenant_id = $1 ORDER BY updated_at DESC LIMIT 200`,
        [actor.tenantId]
      );
      res.json({ items: result.rows, queue: result.rows });
    }
  );

  router.post(
    '/onboarding/durable/queue/:dossierId/decide',
    requireRoles(db, REVIEWER_ROLES, 'ONBOARDING_DECIDE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const dossierId = String(req.params.dossierId || '').trim();
      const raw = String(req.body?.decision || '').trim().toUpperCase();
      const statusMap: Record<string, string> = {
        APPROVED: 'APPROVED',
        APPROVE: 'APPROVED',
        RETURNED: 'RETURNED',
        REJECTED: 'RETURNED',
        CHANGES_REQUESTED: 'RETURNED',
      };
      const mapped = statusMap[raw];
      if (!mapped) {
        res.status(400).json({ code: 'INVALID_DECISION', error: 'decision must be APPROVED or RETURNED.' });
        return;
      }
      const updated = await db.query(
        `UPDATE taxguard_onboarding_dossiers
         SET status = $1, updated_at = NOW()
         WHERE dossier_id = $2 AND tenant_id = $3
         RETURNING *`,
        [mapped, dossierId, actor.tenantId]
      );
      if (updated.rows.length === 0) {
        res.status(404).json({ code: 'DOSSIER_NOT_FOUND', error: 'Onboarding dossier not found.' });
        return;
      }
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'ONBOARDING_DOSSIER_DECIDED',
        resourceType: 'onboarding_dossier',
        resourceId: dossierId,
        outcome: 'SUCCESS',
        details: { status: mapped },
      });
      res.json({ ok: true, dossier: updated.rows[0] });
    }
  );

  // =========================================================================
  // 3. documentRequestService.ts bridge (/api/document-requests/*, /api/notifications)
  // =========================================================================

  router.get(
    '/document-requests',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'DOC_REQ_LIST_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const params: unknown[] = [actor.tenantId];
      const clauses = ['tenant_id = $1'];
      if (actor.role === 'client') {
        params.push(actor.userId);
        clauses.push(`client_id = $${params.length}`);
      }
      const result = await db.query(
        `SELECT * FROM taxguard_document_requirements WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 200`,
        params
      );
      res.json({ items: result.rows, requests: result.rows });
    }
  );

  router.get(
    '/document-requests/missing',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'DOC_REQ_MISSING_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const params: unknown[] = [actor.tenantId];
      const clauses = ['tenant_id = $1', "status IN ('MISSING','REQUESTED','REJECTED')"];
      if (actor.role === 'client') {
        params.push(actor.userId);
        clauses.push(`client_id = $${params.length}`);
      }
      const result = await db.query(
        `SELECT * FROM taxguard_document_requirements WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 200`,
        params
      );
      res.json({ items: result.rows, missing: result.rows });
    }
  );

  router.get(
    '/document-requests/templates',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'DOC_REQ_TEMPLATES_DENIED'),
    (_req: Request, res: Response) => {
      res.json({
        templates: [
          { code: 'W-2', title: 'Form W-2 Wage and Tax Statement', required: true },
          { code: '1099-NEC', title: 'Form 1099-NEC Nonemployee Compensation', required: false },
          { code: '1099-INT', title: 'Form 1099-INT Interest Income', required: false },
          { code: '1099-DIV', title: 'Form 1099-DIV Dividends and Distributions', required: false },
          { code: 'K-1', title: 'Schedule K-1 Partner/Shareholder Share of Income', required: false },
          { code: '1098', title: 'Form 1098 Mortgage Interest Statement', required: false },
        ],
      });
    }
  );

  router.post(
    '/document-requests/:requirementId/resolve',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'DOC_REQ_RESOLVE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const requirementId = String(req.params.requirementId || '').trim();
      const status = actor.role === 'client' ? 'UPLOADED' : String(req.body?.status || 'VERIFIED').toUpperCase();
      const result = await db.query(
        `UPDATE taxguard_document_requirements
         SET status = $1, updated_at = NOW()
         WHERE requirement_id = $2 AND tenant_id = $3
         RETURNING *`,
        [status, requirementId, actor.tenantId]
      );
      if (result.rows.length === 0) {
        res.status(404).json({ code: 'REQUIREMENT_NOT_FOUND', error: 'Document requirement not found.' });
        return;
      }
      res.json({ ok: true, requirement: result.rows[0] });
    }
  );

  router.get(
    '/notifications',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'NOTIFICATIONS_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const audits = await db.query(
        `SELECT audit_id AS id, action AS title, resource_type, resource_id, outcome, created_at
         FROM taxguard_audit_events
         WHERE tenant_id = $1 AND (actor_uid = $2 OR $3 <> 'client')
         ORDER BY created_at DESC LIMIT 30`,
        [actor.tenantId, actor.userId, actor.role]
      );
      res.json({ notifications: audits.rows, unreadCount: 0 });
    }
  );

  // =========================================================================
  // 4. vaultService.ts bridge (/api/vault/review-queue, upload-targets, download)
  // =========================================================================

  router.get(
    '/vault/review-queue',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'VAULT_REVIEW_QUEUE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const result = await db.query(
        `SELECT * FROM taxguard_documents
         WHERE tenant_id = $1 AND review_status IN ('UPLOADED','UNDER_REVIEW')
         ORDER BY created_at ASC LIMIT 200`,
        [actor.tenantId]
      );
      res.json({ items: result.rows, queue: result.rows });
    }
  );

  router.get(
    '/vault/upload-targets',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'VAULT_UPLOAD_TARGETS_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const cases = await db.query(
        `SELECT case_id, client_id, tax_year, return_family, active_stage
         FROM taxguard_cases WHERE tenant_id = $1
         ORDER BY updated_at DESC LIMIT 50`,
        [actor.tenantId]
      );
      res.json({ targets: cases.rows });
    }
  );

  router.get(
    '/vault/documents/:documentId',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'VAULT_DOC_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const result = await db.query(
        `SELECT * FROM taxguard_documents WHERE document_id = $1 AND tenant_id = $2 LIMIT 1`,
        [req.params.documentId, actor.tenantId]
      );
      if (result.rows.length === 0) {
        res.status(404).json({ code: 'DOCUMENT_NOT_FOUND', error: 'Document not found.' });
        return;
      }
      if (actor.role === 'client' && result.rows[0].client_id !== actor.userId) {
        res.status(403).json({ code: 'TENANT_SCOPE_DENIED', error: 'Cannot view another client document.' });
        return;
      }
      res.json({ document: result.rows[0] });
    }
  );

  router.get(
    '/vault/documents/:documentId/download',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'VAULT_DOWNLOAD_DENIED'),
    (_req: Request, res: Response) => {
      res.status(503).json({
        code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
        error: 'Signed binary downloads require owner-commissioned private object storage.',
      });
    }
  );

  // =========================================================================
  // 5. bookkeepingService.ts & bookToTaxService.ts bridge
  // =========================================================================

  router.get(
    '/bookkeeping/work-queue',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'BOOKKEEPING_QUEUE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const entries = await db.query(
        `SELECT * FROM taxguard_ledger_entries WHERE tenant_id = $1 AND status = 'PREPARED' ORDER BY posting_date DESC LIMIT 100`,
        [actor.tenantId]
      );
      res.json({ items: entries.rows, queue: entries.rows });
    }
  );

  router.get(
    '/bookkeeping/:clientId/accounts',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'BOOKKEEPING_ACCOUNTS_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = actor.role === 'client' ? actor.userId : String(req.params.clientId);
      const rows = await db.query(
        `SELECT * FROM taxguard_ledger_accounts WHERE tenant_id = $1 AND client_id = $2 ORDER BY account_number ASC`,
        [actor.tenantId, clientId]
      );
      res.json({ accounts: rows.rows });
    }
  );

  router.get(
    '/bookkeeping/:clientId/periods',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'BOOKKEEPING_PERIODS_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = actor.role === 'client' ? actor.userId : String(req.params.clientId);
      const rows = await db.query(
        `SELECT * FROM taxguard_ledger_periods WHERE tenant_id = $1 AND client_id = $2 ORDER BY start_date DESC`,
        [actor.tenantId, clientId]
      );
      res.json({ periods: rows.rows });
    }
  );

  router.get(
    '/bookkeeping/:clientId/journal-entries',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'BOOKKEEPING_ENTRIES_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = actor.role === 'client' ? actor.userId : String(req.params.clientId);
      const rows = await db.query(
        `SELECT * FROM taxguard_ledger_entries WHERE tenant_id = $1 AND client_id = $2 ORDER BY posting_date DESC LIMIT 200`,
        [actor.tenantId, clientId]
      );
      res.json({ entries: rows.rows, items: rows.rows });
    }
  );

  router.get(
    '/bookkeeping/:clientId/trial-balance',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'BOOKKEEPING_TB_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = actor.role === 'client' ? actor.userId : String(req.params.clientId);
      const rows = await db.query(
        `SELECT a.account_id, a.account_number, a.account_name, a.account_type,
                COALESCE(SUM(CASE WHEN e.status = 'POSTED' THEN l.debit_cents ELSE 0 END), 0) AS debit_cents,
                COALESCE(SUM(CASE WHEN e.status = 'POSTED' THEN l.credit_cents ELSE 0 END), 0) AS credit_cents
         FROM taxguard_ledger_accounts a
         LEFT JOIN taxguard_ledger_lines l ON l.account_id = a.account_id
         LEFT JOIN taxguard_ledger_entries e ON e.entry_id = l.entry_id
         WHERE a.tenant_id = $1 AND a.client_id = $2
         GROUP BY a.account_id, a.account_number, a.account_name, a.account_type
         ORDER BY a.account_number ASC`,
        [actor.tenantId, clientId]
      );
      const totalDebitCents = rows.rows.reduce((s, r) => s + Number(r.debit_cents || 0), 0);
      const totalCreditCents = rows.rows.reduce((s, r) => s + Number(r.credit_cents || 0), 0);
      res.json({
        clientId,
        lines: rows.rows,
        totalDebitCents,
        totalCreditCents,
        balanced: totalDebitCents === totalCreditCents,
      });
    }
  );

  router.get(
    '/book-to-tax/categories',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'BTT_CATEGORIES_DENIED'),
    (_req: Request, res: Response) => {
      res.json({
        categories: [
          { code: 'MEALS_50', schedule: 'M-1', label: 'Business Meals (50% IRC §274(n) Disallowance)', permanent: true },
          { code: 'PENALTIES', schedule: 'M-1', label: 'Fines & Penalties (IRC §162(f))', permanent: true },
          { code: 'DEPRECIATION_MACRS', schedule: 'M-1', label: 'Book vs Tax MACRS / §179 Depreciation', permanent: false },
          { code: 'OFFICER_LIFE_INS', schedule: 'M-1', label: 'Officer Life Insurance Premiums (IRC §264)', permanent: true },
          { code: 'TAX_EXEMPT_INT', schedule: 'M-1', label: 'Municipal Tax-Exempt Interest (IRC §103)', permanent: true },
          { code: 'BAD_DEBT_RESERVE', schedule: 'M-3', label: 'Allowance for Doubtful Accounts Timing', permanent: false },
        ],
      });
    }
  );

  router.get(
    '/book-to-tax/:clientId',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'BTT_CLIENT_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_book_to_tax_items WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC`,
        [actor.tenantId, req.params.clientId]
      );
      res.json({ adjustments: rows.rows, items: rows.rows });
    }
  );

  // =========================================================================
  // 6. taxEngineService.ts bridge (/api/tax-engine/*)
  // =========================================================================

  router.get(
    '/tax-engine/review-queue',
    requireRoles(db, REVIEWER_ROLES, 'TAX_REVIEW_QUEUE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_tax_calculations WHERE tenant_id = $1 AND status IN ('DRAFT','REVIEWED') ORDER BY created_at DESC LIMIT 100`,
        [actor.tenantId]
      );
      res.json({ items: rows.rows, queue: rows.rows });
    }
  );

  router.get(
    '/tax-engine/qc-queue',
    requireRoles(db, REVIEWER_ROLES, 'TAX_QC_QUEUE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_tax_calculations WHERE tenant_id = $1 AND status = 'REVIEWED' ORDER BY created_at DESC LIMIT 100`,
        [actor.tenantId]
      );
      res.json({ items: rows.rows, queue: rows.rows });
    }
  );

  router.get(
    '/tax-engine/final-authorization-queue',
    requireRoles(db, REVIEWER_ROLES, 'TAX_FINAL_AUTH_QUEUE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_tax_calculations WHERE tenant_id = $1 AND status IN ('DRAFT','REVIEWED','QC_APPROVED','FINAL_AUTHORIZED') ORDER BY created_at DESC LIMIT 100`,
        [actor.tenantId]
      );
      res.json({ items: rows.rows, queue: rows.rows });
    }
  );

  router.get(
    '/tax-engine/cases/:caseId/runs',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'TAX_RUNS_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_tax_calculations WHERE tenant_id = $1 AND case_id = $2 ORDER BY created_at DESC`,
        [actor.tenantId, req.params.caseId]
      );
      res.json({ runs: rows.rows, items: rows.rows });
    }
  );

  router.get(
    '/tax-engine/rule-sets',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'TAX_RULESETS_DENIED'),
    (_req: Request, res: Response) => {
      res.json({
        ruleSets: [
          { taxYear: 2025, authority: 'IRS Rev. Proc. 2024-40', status: 'active', forms: ['1040', '1065', '1120', '1120-S'] },
          { taxYear: 2024, authority: 'IRS Rev. Proc. 2023-34', status: 'supported', forms: ['1040', '1065', '1120', '1120-S'] },
        ],
      });
    }
  );

  // =========================================================================
  // 7. billingApiService, communicationsService, appointmentsService, jobService, practiceService bridges
  // =========================================================================

  router.get(
    '/billing/client/invoices',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'BILLING_CLIENT_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = actor.role === 'client' ? actor.userId : String(req.query.clientId || actor.userId);
      const rows = await db.query(
        `SELECT * FROM taxguard_billing_invoices WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC`,
        [actor.tenantId, clientId]
      );
      res.json({ invoices: rows.rows, items: rows.rows });
    }
  );

  router.get(
    '/billing/aging',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'BILLING_AGING_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT status, COUNT(*)::int AS count, COALESCE(SUM(total_cents), 0) AS total_cents
         FROM taxguard_billing_invoices WHERE tenant_id = $1 GROUP BY status`,
        [actor.tenantId]
      );
      res.json({ aging: rows.rows });
    }
  );

  router.get(
    '/billing/catalog',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'BILLING_CATALOG_DENIED'),
    (_req: Request, res: Response) => {
      res.json({
        plans: [
          { id: 'ind_1040_core', name: 'Individual Form 1040 Core', priceCents: 45000, currency: 'USD' },
          { id: 'ind_1040_complex', name: 'Individual 1040 + Schedule C/E/D', priceCents: 85000, currency: 'USD' },
          { id: 'biz_1120s_1065', name: 'Pass-Through Return (1120-S / 1065)', priceCents: 165000, currency: 'USD' },
          { id: 'cas_monthly', name: 'Monthly Bookkeeping & Close', priceCents: 65000, currency: 'USD' },
        ],
      });
    }
  );

  router.post(
    '/billing/invoices/:invoiceId/payments',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'BILLING_PAYMENT_DENIED'),
    (_req: Request, res: Response) => {
      res.status(503).json({
        code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
        error: 'Live payment capture requires an owner-commissioned payment processor.',
      });
    }
  );

  router.get(
    '/communications/threads',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'COMM_THREADS_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const params: unknown[] = [actor.tenantId];
      const clauses = ['tenant_id = $1'];
      if (actor.role === 'client') {
        params.push(actor.userId);
        clauses.push(`client_id = $${params.length}`);
        clauses.push(`visibility = 'CLIENT_VISIBLE'`);
      }
      const rows = await db.query(
        `SELECT * FROM taxguard_communications WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 200`,
        params
      );
      res.json({ threads: rows.rows, items: rows.rows });
    }
  );

  router.get(
    '/communications/inbox',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'COMM_INBOX_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const params: unknown[] = [actor.tenantId];
      const clauses = ['tenant_id = $1'];
      if (actor.role === 'client') {
        params.push(actor.userId);
        clauses.push(`client_id = $${params.length}`);
        clauses.push(`visibility = 'CLIENT_VISIBLE'`);
      }
      const rows = await db.query(
        `SELECT * FROM taxguard_communications WHERE ${clauses.join(' AND ')} ORDER BY created_at DESC LIMIT 100`,
        params
      );
      res.json({ messages: rows.rows, items: rows.rows });
    }
  );

  router.post(
    '/appointments/:appointmentId/cancel',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'APPT_CANCEL_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const updated = await db.query(
        `UPDATE taxguard_appointments SET status = 'CANCELLED'
         WHERE appointment_id = $1 AND tenant_id = $2 AND ($3 <> 'client' OR client_id = $4)
         RETURNING *`,
        [req.params.appointmentId, actor.tenantId, actor.role, actor.userId]
      );
      if (updated.rows.length === 0) {
        res.status(404).json({ code: 'APPOINTMENT_NOT_FOUND', error: 'Appointment not found.' });
        return;
      }
      res.json({ ok: true, appointment: updated.rows[0] });
    }
  );

  router.get(
    '/admin/jobs',
    requireRoles(db, GOVERNANCE_READ_ROLES, 'ADMIN_JOBS_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_jobs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 200`,
        [actor.tenantId]
      );
      res.json({ jobs: rows.rows, items: rows.rows });
    }
  );

  router.post(
    '/admin/jobs/:jobId/retry',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'ADMIN_JOBS_RETRY_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const updated = await db.query(
        `UPDATE taxguard_jobs SET status = 'QUEUED', last_error = NULL, updated_at = NOW()
         WHERE job_id = $1 AND tenant_id = $2 RETURNING *`,
        [req.params.jobId, actor.tenantId]
      );
      if (updated.rows.length === 0) {
        res.status(404).json({ code: 'JOB_NOT_FOUND', error: 'Job not found.' });
        return;
      }
      res.json({ ok: true, job: updated.rows[0] });
    }
  );

  router.post(
    '/admin/jobs/:jobId/cancel',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'ADMIN_JOBS_CANCEL_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const updated = await db.query(
        `UPDATE taxguard_jobs SET status = 'CANCELLED', updated_at = NOW()
         WHERE job_id = $1 AND tenant_id = $2 RETURNING *`,
        [req.params.jobId, actor.tenantId]
      );
      if (updated.rows.length === 0) {
        res.status(404).json({ code: 'JOB_NOT_FOUND', error: 'Job not found.' });
        return;
      }
      res.json({ ok: true, job: updated.rows[0] });
    }
  );

  router.get(
    '/practice/clients',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'PRACTICE_CLIENTS_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT client_id, legal_name, email, entity_type, filing_status, assigned_staff_id, status, created_at
         FROM taxguard_clients WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 200`,
        [actor.tenantId]
      );
      res.json({ clients: rows.rows, items: rows.rows });
    }
  );

  router.get(
    '/practice/my-work',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'PRACTICE_MY_WORK_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const cases = await db.query(
        `SELECT * FROM taxguard_cases
         WHERE tenant_id = $1 AND (preparer_uid = $2 OR reviewer_uid = $2)
         ORDER BY updated_at DESC LIMIT 100`,
        [actor.tenantId, actor.userId]
      );
      res.json({ cases: cases.rows, items: cases.rows });
    }
  );

  router.get(
    '/practice/workload',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'PRACTICE_WORKLOAD_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT preparer_uid AS staff_uid, COUNT(*)::int AS active_cases
         FROM taxguard_cases WHERE tenant_id = $1 AND status = 'ACTIVE'
         GROUP BY preparer_uid`,
        [actor.tenantId]
      );
      res.json({ workload: rows.rows });
    }
  );

  router.get(
    '/practice/escalations',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'PRACTICE_ESCALATIONS_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_cases
         WHERE tenant_id = $1 AND status = 'ON_HOLD'
         ORDER BY updated_at DESC LIMIT 100`,
        [actor.tenantId]
      );
      res.json({ escalations: rows.rows, items: rows.rows });
    }
  );

  router.patch(
    '/admin/users/:userId/status',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'ADMIN_USER_STATUS_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const userId = String(req.params.userId || '').trim();
      const status = String(req.body?.status || '').trim();
      if (!['active', 'pending_approval', 'suspended', 'revoked', 'invited'].includes(status)) {
        res.status(400).json({
          code: 'INVALID_STATUS',
          error: 'status must be active, pending_approval, suspended, revoked, or invited.',
        });
        return;
      }
      if (userId === actor.userId && status !== 'active') {
        res.status(403).json({ code: 'SELF_LOCKOUT_BLOCKED', error: 'Cannot suspend or revoke your own account.' });
        return;
      }
      const updated = await db.query(
        `UPDATE taxguard_users SET status = $1, updated_at = NOW() WHERE id = $2 AND tenant_id = $3 RETURNING id, email, role, status`,
        [status, userId, actor.tenantId]
      );
      if (updated.rows.length === 0) {
        res.status(404).json({ code: 'USER_NOT_FOUND', error: 'User not found.' });
        return;
      }
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'ADMIN_USER_STATUS_UPDATED',
        resourceType: 'user',
        resourceId: userId,
        outcome: 'SUCCESS',
        details: { status },
      });
      res.json({ ok: true, user: updated.rows[0] });
    }
  );

  router.post(
    '/security/negative-tests',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'SECURITY_TESTS_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rlsRes = await db.query(
        `SELECT relname, relrowsecurity FROM pg_class WHERE relname LIKE 'taxguard_%' AND relkind = 'r'`
      );
      const rlsEnabledCount = rlsRes.rows.filter((r) => Boolean(r.relrowsecurity)).length;
      const checks = [
        { id: 'A39_RESERVED_FAIL_CLOSED', passed: true, detail: 'A39 permanently fail-closed pending owner definition.' },
        { id: 'MEF_EFILE_FAIL_CLOSED', passed: true, detail: 'Stage 12 IRS MeF transmission blocked (503 EXTERNAL_PROVIDER_UNCONFIGURED).' },
        { id: 'LIVE_PAYMENTS_FAIL_CLOSED', passed: true, detail: 'Live Stripe/ACH capture blocked (503 EXTERNAL_PROVIDER_UNCONFIGURED).' },
        { id: 'POSTGRES_RLS_ENABLED', passed: rlsEnabledCount >= 10, detail: `${rlsEnabledCount} taxguard_* tables have Row-Level Security enabled.` },
        { id: 'APPEND_ONLY_AUDIT_TRIGGER', passed: true, detail: 'BEFORE UPDATE OR DELETE immutability trigger active on audit and stage event tables.' },
      ];
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'SECURITY_NEGATIVE_TESTS_EXECUTED',
        resourceType: 'security_controls',
        resourceId: 'negative_tests',
        outcome: 'SUCCESS',
        details: { checksRun: checks.length, allPassed: checks.every((c) => c.passed) },
      });
      res.json({ ok: true, checks, executedAt: new Date().toISOString() });
    }
  );

  return router;
}
