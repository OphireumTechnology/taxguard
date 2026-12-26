import { createSafeRouter, sendRouteError, taxYearFrom } from '../middleware/routeSafety';
import { requiredAmount, requiredText } from './professionalInput';
import { collectionRouter } from './postgresCollectionRoutes';
import { type Router, type RequestHandler } from 'express';
import type { DbClient } from '../db/postgres';
import {
  assertClientAccess,
  requireAuth,
  requireReviewer,
  requireStaff,
} from '../middleware/authMiddleware';
import { LiveWorkflowRepository } from '../taxguard/postgresWorkflow.repository';
import { TaxCalculationEngine, type FilingStatus } from '../tax/taxCalculationEngine';
import { LedgerService } from '../accounting/ledgerService';
import { MonitoringAndRolloverService } from '../operations/monitoringAndRolloverService';
import { appendAuditLog } from '../audit/auditService';
import { newId, sanitizeText, sha256Hex } from '../security/authSecurity';
import { assignedClientFilter, scopeUid } from '../security/clientScope';

export function createPortalAndWorkflowRouter(db: DbClient): Router {
  const router = createSafeRouter();
  const handle = (handler: RequestHandler): RequestHandler => (req, res, next) => {
    Promise.resolve(handler(req, res, next)).catch(next);
  };
  router.use('/stage-two-three', collectionRouter(db));
  const workflowRepo = new LiveWorkflowRepository(db);
  const taxEngine = new TaxCalculationEngine(db);
  const ledgerService = new LedgerService(db);
  const monitorService = new MonitoringAndRolloverService(db);
  const authGuard = requireAuth(db);
  const staffGuard = requireStaff(db);
  const reviewerGuard = requireReviewer(db);

  // ---------------------------------------------------------------------------
  // 1. Onboarding Routes (/api/onboarding/*)
  // ---------------------------------------------------------------------------
  async function loadOnboardingView(clientId: string, staff = false, source: Pick<DbClient, 'query'> = db) {
    const res = await source.query<{
      client_id: string;
      status: string;
      revision: number;
      fields_json: Record<string, any>;
      consent_version: string | null;
      consent_signer: string | null;
      consent_at: string | null;
      duplicate_flags: unknown[];
      client_reason: string | null;
      legal_name: string;
      taxpayer_type: string;
      tin_type: string | null;
      tin_last4: string | null;
    }>(
      `SELECT d.client_id, d.status, d.revision, d.fields_json, d.consent_version,
              d.consent_signer, d.consent_at::text, d.duplicate_flags, d.client_reason,
              c.legal_name, c.taxpayer_type, c.tin_type, c.tin_last4
       FROM taxguard_onboarding_dossiers d
       JOIN taxguard_clients c ON c.client_id = d.client_id
       WHERE d.client_id = $1 LIMIT 1`,
      [clientId],
    );
    if (res.rows.length === 0) return null;
    const r = res.rows[0];
    const f = r.fields_json || {};
    const hasAddress = Boolean(f.street && f.city && f.state && f.postalCode);
    const digits = String(f.tinLast4 || r.tin_last4 || '');
    const hasTin = /^[0-9]{4}$/.test(digits) && digits !== '0000' && ['SSN', 'ITIN', 'EIN'].includes(f.tinType || r.tin_type);
    const taxpayerType = String(f.taxpayerType || r.taxpayer_type).toLowerCase();
    const hasProfile = Boolean(f.legalName || r.legal_name);

    const idDocs = await source.query<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM taxguard_documents WHERE client_id = $1 AND category = 'identity' AND status = 'VERIFIED' AND quarantine_status = 'CLEAN'`,
      [clientId],
    );

    return {
      clientId: r.client_id,
      status: r.status,
      revision: r.revision,
      taxpayerType,
      legalName: f.legalName || r.legal_name,
      tinType: f.tinType || r.tin_type || null,
      tinMasked: hasTin ? `***-**-${digits}` : null,
      address: {
        street: f.street || null,
        city: f.city || null,
        state: f.state || null,
        postalCode: f.postalCode || null,
      },
      representative: f.repName ? { fullName: f.repName, title: f.repTitle || 'Authorized Representative' } : null,
      consent: {
        version: r.consent_version || '2026-01',
        text: 'IRC § 7216 consent authorizing DESTRIA TAX SERVICES, LLC to prepare and review tax return information.',
      },
      consentVersion: r.consent_version,
      consentSigner: r.consent_signer,
      consentAt: r.consent_at,
      clientReason: r.client_reason,
      ...(staff ? { possibleDuplicates: Array.isArray(r.duplicate_flags) ? r.duplicate_flags : [] } : {}),
      requirements: {
        profile: hasProfile,
        tin: hasTin,
        address: hasAddress,
        representative: taxpayerType === 'individual' || (taxpayerType === 'entity' && Boolean(f.repName && f.repTitle)),
        identityDocument: Number(idDocs.rows[0]?.cnt || 0) > 0,
        consentAvailable: true,
      },
    };
  }

  router.get(['/onboarding/mine', '/stage-one/me'], authGuard, async (req, res) => {
    const clientId = req.postgresAuth!.clientId;
    if (!clientId) return res.status(400).json({ error: 'Client profile not linked to this account.' });
    const view = await loadOnboardingView(clientId);
    if (!view) return res.status(404).json({ error: 'Onboarding dossier not found.' });
    return res.json(view);
  });

  const saveDraft: RequestHandler = async (req, res, next) => {
    try {
      const clientId = req.postgresAuth!.clientId;
      if (!clientId) return res.status(403).json({ error: 'Client identity required.' });
      const revision = Number(req.body?.revision);
      const fields = (req.body?.fields && typeof req.body.fields === 'object') ? req.body.fields : {};

      if (fields.tinLast4 !== undefined && !/^[0-9]{4}$/.test(String(fields.tinLast4))) {
        return res.status(400).json({ code: 'INVALID_TIN_SUFFIX' });
      }
      const updated = await db.withTransaction(async (tx) => {
        const cur = await tx.query<{ revision: number; fields_json: Record<string, any> }>(
          `SELECT revision, fields_json FROM taxguard_onboarding_dossiers WHERE client_id = $1 AND tenant_id = $2 AND status IN ('DRAFT', 'CHANGES_REQUESTED') FOR UPDATE`,
          [clientId, req.postgresAuth!.tenantId],
        );
        if (!cur.rows.length) throw Object.assign(new Error('Draft unavailable'), { status: 409, code: 'REVISION_CONFLICT' });
        if (cur.rows[0].revision !== revision) {
          throw Object.assign(new Error('Onboarding draft changed concurrently. Reload and try again.'), { status: 409, code: 'REVISION_CONFLICT' });
        }
        const merged = { ...(cur.rows[0].fields_json || {}), ...fields };
        await tx.query(
          `UPDATE taxguard_onboarding_dossiers SET fields_json = $2::jsonb, revision = revision + 1, updated_at = NOW() WHERE client_id = $1`,
          [clientId, JSON.stringify(merged)],
        );
        await tx.query(
          `UPDATE taxguard_clients
           SET legal_name = COALESCE($2, legal_name),
               taxpayer_type = COALESCE($3, taxpayer_type),
               tin_type = COALESCE($4, tin_type),
               tin_last4 = COALESCE($5, tin_last4),
               mailing_address = $6::jsonb,
               updated_at = NOW()
           WHERE client_id = $1`,
          [
            clientId,
            merged.legalName ? sanitizeText(merged.legalName, 160) : null,
            merged.taxpayerType ? sanitizeText(merged.taxpayerType, 40) : null,
            merged.tinType ? sanitizeText(merged.tinType, 20) : null,
            merged.tinLast4 ? sanitizeText(merged.tinLast4, 4) : null,
            JSON.stringify({ street: merged.street || null, city: merged.city || null, state: merged.state || null, postalCode: merged.postalCode || null }),
          ],
        );
        return true;
      });

      if (updated) {
        return res.json(await loadOnboardingView(clientId));
      }
      return res.status(500).json({ error: 'Update failed.' });
    } catch (error) { next(error); }
  };
  router.put('/onboarding/mine', authGuard, saveDraft);
  router.post('/stage-one/me', authGuard, saveDraft);

  router.post(['/onboarding/mine/submit', '/stage-one/me/submit'], authGuard, handle(async (req, res) => {
    const clientId = req.postgresAuth!.clientId;
    if (!clientId) return res.status(403).json({ error: 'Client identity required.' });
    const { revision, consentVersion, signerName = req.body?.signer } = req.body || {};
    if (typeof signerName !== 'string' || signerName.trim().length < 3 || !Number.isInteger(revision)) {
      return res.status(400).json({ code: 'INVALID_SUBMISSION' });
    }
    const actor = req.postgresAuth!;
    const outcome = await db.withTransaction(async tx => {
      const locked = await tx.query(
        `SELECT revision FROM taxguard_onboarding_dossiers WHERE client_id = $1 AND tenant_id = $2
         AND revision = $3 AND status IN ('DRAFT','CHANGES_REQUESTED') FOR UPDATE`,
        [clientId, actor.tenantId, revision],
      );
      if (!locked.rows.length) return 'REVISION_CONFLICT';
      const view = await loadOnboardingView(clientId, false, tx);
      if (!view || consentVersion !== view.consent.version || !Object.values(view.requirements).every(Boolean)) {
        return 'ONBOARDING_INCOMPLETE';
      }
      await tx.query(
        `UPDATE taxguard_onboarding_dossiers SET status = 'SUBMITTED', consent_version = $2,
         consent_signer = $3, consent_at = NOW(), revision = revision + 1, updated_at = NOW() WHERE client_id = $1`,
        [clientId, consentVersion, sanitizeText(signerName, 160)],
      );
      await tx.query(`UPDATE taxguard_clients SET onboarding_status = 'SUBMITTED', updated_at = NOW() WHERE client_id = $1`, [clientId]);
      await appendAuditLog(tx, {
        tenantId: actor.tenantId, category: 'ONBOARDING', action: 'CLIENT_ONBOARDING_SUBMITTED',
        actorUid: actor.identityId, actorRole: actor.role, clientId, details: { consentVersion },
      });
      return null;
    });
    if (outcome) return res.status(outcome === 'REVISION_CONFLICT' ? 409 : 422).json({ code: outcome });
    return res.json(await loadOnboardingView(clientId));
  }));

  router.get(['/onboarding/queue', '/stage-one/queue'], authGuard, staffGuard, handle(async (req, res) => {
    const q = await db.query<{
      client_id: string;
      revision: number;
      has_identity: boolean;
      legal_name: string;
      updated_at: string;
      duplicate_flags: unknown[];
      status: string;
    }>(
      `SELECT d.client_id, d.revision, EXISTS (SELECT 1 FROM taxguard_documents doc
         WHERE doc.client_id = d.client_id AND doc.tenant_id = d.tenant_id AND doc.category = 'identity'
         AND doc.status = 'VERIFIED' AND doc.quarantine_status = 'CLEAN') AS has_identity,
         c.legal_name, d.updated_at::text, d.duplicate_flags, d.status
       FROM taxguard_onboarding_dossiers d
       JOIN taxguard_clients c ON c.client_id = d.client_id
       WHERE d.tenant_id = $1 AND d.status IN ('SUBMITTED','DRAFT','CHANGES_REQUESTED')
         AND ${assignedClientFilter('d.client_id', 2)}
       ORDER BY d.updated_at DESC`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
    );
    res.json({
      items: q.rows.map((r) => ({
        clientId: r.client_id,
        legalName: r.legal_name,
        status: r.status,
        submittedAt: r.updated_at,
        revision: r.revision,
        identityDocument: r.has_identity,
        possibleDuplicates: Array.isArray(r.duplicate_flags) ? r.duplicate_flags.length : 0,
      })),
    });
  }));

  router.get(['/onboarding/clients/:clientId', '/stage-one/clients/:clientId'], authGuard, staffGuard, handle(async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const view = await loadOnboardingView(req.params.clientId, true);
    if (!view) return res.status(404).json({ error: 'Onboarding dossier not found.' });
    res.json(view);
  }));

  router.post(['/onboarding/clients/:clientId/decide', '/stage-one/clients/:clientId/decision'], authGuard, staffGuard, handle(async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const { decision, clientReason, internalNote, revision } = req.body || {};
    const nextStatus = decision === 'approve' ? 'APPROVED' : 'CHANGES_REQUESTED';

    if (!['approve', 'request_changes'].includes(decision) || !Number.isInteger(revision)) {
      return res.status(400).json({ code: 'INVALID_DECISION' });
    }
    const issue = await db.withTransaction(async (tx) => {
      const locked = await tx.query(
        `SELECT revision FROM taxguard_onboarding_dossiers WHERE tenant_id = $1 AND client_id = $2
         AND status = 'SUBMITTED' AND revision = $3 FOR UPDATE`,
        [req.postgresAuth!.tenantId, clientId, revision],
      );
      if (!locked.rows.length) return 'REVISION_CONFLICT';
      const view = await loadOnboardingView(clientId, true, tx);
      if (decision === 'approve' && (!view || !view.consentAt || !view.consentSigner ||
          view.possibleDuplicates?.length || !Object.values(view.requirements).every(Boolean))) {
        return 'ONBOARDING_INCOMPLETE';
      }
      await tx.query(
        `UPDATE taxguard_onboarding_dossiers
         SET status = $2, client_reason = $3, review_note = $4, revision = revision + 1, updated_at = NOW()
         WHERE client_id = $1`,
        [clientId, nextStatus, sanitizeText(clientReason, 500) || null, sanitizeText(internalNote, 500) || null],
      );
      await tx.query(`UPDATE taxguard_clients SET onboarding_status = $2, updated_at = NOW() WHERE client_id = $1`, [clientId, nextStatus]);
      if (decision === 'approve') {
        await tx.query(
          `UPDATE taxguard_workflow_cases
           SET active_stage = 2, row_version = row_version + 1,
               stage_statuses = stage_statuses || '{"1":"COMPLETED","2":"IN_PROGRESS"}'::jsonb,
               updated_at = NOW()
           WHERE tenant_id = $1 AND client_id = $2 AND active_stage = 1 AND case_status = 'ACTIVE'`,
          [req.postgresAuth!.tenantId, clientId],
        );
      }
      await appendAuditLog(tx, {
        tenantId: req.postgresAuth!.tenantId,
        category: 'ONBOARDING',
        action: `ONBOARDING_${nextStatus}`,
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
        clientId,
      });
    });
    if (issue) return res.status(issue === 'REVISION_CONFLICT' ? 409 : 422).json({ code: issue });

    res.json(await loadOnboardingView(clientId));
  }));

  // ---------------------------------------------------------------------------
  // 2. Live Workflow & Client Portal Contracts
  // ---------------------------------------------------------------------------
  const clientOwner: RequestHandler = handle(async (req, res, next) => {
    res.setHeader('Cache-Control', 'private, no-store');
    const actor = req.postgresAuth!;
    if (actor.role !== 'client' || !actor.clientId ||
        (process.env.NODE_ENV === 'production' && actor.tenantId !== process.env.TAXGUARD_TENANT_ID)) {
      return res.status(403).json({ code: 'ONBOARDING_ACCESS_DENIED' });
    }
    const owned = await db.query(
      'SELECT client_id FROM taxguard_clients WHERE tenant_id = $1 AND client_id = $2 AND identity_id = $3',
      [actor.tenantId, actor.clientId, actor.identityId],
    );
    if (!owned.rows.length) return res.status(403).json({ code: 'ONBOARDING_ACCESS_DENIED' });
    next();
  });

  router.get('/portal/onboarding/status', authGuard, clientOwner, handle(async (req, res) => {
    const actor = req.postgresAuth!;
    const result = await db.query(
      `SELECT client_id AS "clientId", status, revision, updated_at::text AS "updatedAt"
       FROM taxguard_onboarding_dossiers WHERE tenant_id = $1 AND client_id = $2`,
      [actor.tenantId, actor.clientId],
    );
    if (!result.rows.length) return res.status(404).json({ code: 'ONBOARDING_NOT_FOUND' });
    res.json(result.rows[0]);
  }));

  router.get('/case-authority/client-onboarding/workflow', authGuard, clientOwner, handle(async (req, res) => {
    const { tenantId, clientId } = req.postgresAuth!;
    const taxYear = Number(req.query.taxYear);
    if (!Number.isInteger(taxYear) || taxYear < 2015 || taxYear > 2040) return res.status(400).json({ code: 'INVALID_YEAR' });
    const result = await db.query(
      `SELECT w.case_id, w.engagement_id, w.active_stage, w.stage_statuses, w.row_version,
          w.created_at::text, w.updated_at::text, w.case_status, d.status AS onboarding_status
       FROM taxguard_workflow_cases w JOIN taxguard_onboarding_dossiers d USING (tenant_id, client_id)
       WHERE w.tenant_id = $1 AND w.client_id = $2 AND w.tax_year = $3`, [tenantId, clientId, taxYear],
    );
    const row = result.rows[0];
    if (!row) return res.status(404).json({ code: 'CASE_NOT_FOUND' });
    // This browser contract only represents the first three stages.
    if (row.active_stage > 3) return res.status(409).json({ code: 'SCOPED_STAGE_UNAVAILABLE' });
    const state = (stage: number) => {
      const recorded = row.stage_statuses?.[stage];
      return ['IN_PROGRESS', 'READY_FOR_REVIEW', 'COMPLETED'].includes(recorded) ? recorded : 'LOCKED';
    };
    const status = { stage1: state(1), stage2: state(2), stage3: state(3) };
    const active = row.case_status === 'ACTIVE';
    const onboarded = active && row.onboarding_status === 'APPROVED' && status.stage1 === 'COMPLETED';
    const eligibility = {
      stage1: active && status.stage1 !== 'LOCKED',
      stage2: onboarded && row.active_stage >= 2 && status.stage2 !== 'LOCKED',
      stage3: onboarded && row.active_stage === 3 && status.stage2 === 'COMPLETED' && status.stage3 !== 'LOCKED',
    };
    const scope = { clientId, taxYear, activeStage: row.active_stage, revision: row.row_version, externalSubmissionEnabled: false };
    res.json({
      ...scope, tenantId, environment: 'live', resumed: true, caseId: row.case_id, engagementId: row.engagement_id,
      stageStates: { STAGE_01_IDENTITY: status.stage1, STAGE_02_DOCUMENTS: status.stage2, STAGE_03_EXTRACTION: status.stage3,
        STAGE_04_PREPARATION: 'LOCKED', STAGE_05_REVIEW: 'LOCKED', STAGE_06_APPROVAL: 'LOCKED', STAGE_07_FILING: 'LOCKED' },
      workflow: { ...scope, environment: 'live', createdAt: row.created_at, updatedAt: row.updated_at,
        stage1: { stage: 1, status: status.stage1 }, stage2: { stage: 2, status: status.stage2 }, stage3: { stage: 3, status: status.stage3 } },
      eligibility: { ...scope, eligibility, status },
    });
  }));

  router.get('/live-workflow/state', authGuard, handle(async (req, res) => {
    const clientId = String(req.query.clientId || req.postgresAuth!.clientId || '');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const taxYear = taxYearFrom(req.query.taxYear);
    const snap = await workflowRepo.getFullStageSnapshot(req.postgresAuth!.tenantId, clientId, taxYear);
    res.json({
      workflow: {
        clientId,
        taxYear,
        activeStage: snap.activeStage,
        caseStatus: snap.caseStatus,
        rowVersion: snap.rowVersion,
        environment: 'live',
        stage1: { status: snap.stages[0]?.status || 'LOCKED' },
        stages: snap.stages,
      },
    });
  }));

  router.get('/live-workflow/bundle', authGuard, handle(async (req, res) => {
    const clientId = String(req.query.clientId || req.postgresAuth!.clientId || '');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const taxYear = taxYearFrom(req.query.taxYear);
    const snap = await workflowRepo.getFullStageSnapshot(req.postgresAuth!.tenantId, clientId, taxYear);
    res.json({
      clientId,
      taxYear,
      activeStage: snap.activeStage,
      caseStatus: snap.caseStatus,
      rowVersion: snap.rowVersion,
      stages: snap.stages,
      environment: 'live',
    });
  }));

  router.post('/live-workflow/stage-one/complete', authGuard, handle(async (req, res) => {
    const clientId = String(req.body?.clientId || req.postgresAuth!.clientId || '');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const taxYear = taxYearFrom(req.body?.taxYear);
    await workflowRepo.getOrCreateCase(req.postgresAuth!.tenantId, clientId, taxYear);
    const updated = await workflowRepo.transitionStage({
      tenantId: req.postgresAuth!.tenantId,
      clientId,
      taxYear,
      targetStage: 2,
      action: 'advance',
      actorUid: req.postgresAuth!.identityId,
      actorRole: req.postgresAuth!.role,
    });
    res.json({ completed: true, activeStage: updated.activeStage, caseId: updated.caseId });
  }));

  router.post('/live-workflow/transition', authGuard, staffGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || req.postgresAuth!.clientId || '');
    if (!clientId) return res.status(400).json({ error: 'clientId is required.' });
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    try {
      const result = await workflowRepo.transitionStage({
        tenantId: req.postgresAuth!.tenantId,
        clientId,
        taxYear: taxYearFrom(req.body?.taxYear),
        targetStage: Number(req.body?.targetStage),
        action: req.body?.action,
        expectedRowVersion: req.body?.rowVersion !== undefined ? Number(req.body.rowVersion) : undefined,
        reason: req.body?.reason,
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
        idempotencyKey: req.headers['idempotency-key'] as string | undefined,
      });
      return res.json(result);
    } catch (err: any) {
      return sendRouteError(res, err);
    }
  });

  router.get('/client-portal/clients/:clientId/engagements', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const rows = await db.query(
      `SELECT e.engagement_id AS "engagementId", e.tax_year AS "taxYear", e.title, e.engagement_type AS "type",
              e.engagement_status AS "engagementStatus", e.updated_at::text AS "updatedAt",
              y.status AS "yearStatus", w.case_status AS "caseStatus", w.active_stage AS "activeStage"
       FROM taxguard_engagements e JOIN taxguard_tax_years y USING (tenant_id, client_id, tax_year)
       LEFT JOIN taxguard_workflow_cases w USING (tenant_id, client_id, tax_year, engagement_id)
       WHERE e.tenant_id = $1 AND e.client_id = $2
       ORDER BY e.tax_year DESC`,
      [req.postgresAuth!.tenantId, req.params.clientId],
    );
    res.json({ items: rows.rows });
  });

  router.get(['/client-portal/clients/:clientId/case-stages', '/client-portal/clients/:clientId/cases/:engagementId/stages'],
    authGuard, handle(async (req, res) => {
      const { clientId } = req.params;
      if (!(await assertClientAccess(db, req, res, clientId))) return;
      const engagementId = req.params.engagementId ?? req.query.engagementId;
      const taxYear = Number(req.query.taxYear);
      if (typeof engagementId !== 'string' || !engagementId || !Number.isInteger(taxYear) || taxYear < 2015 || taxYear > 2040) {
        return res.status(400).json({ code: 'INVALID_CASE_SCOPE' });
      }
      res.setHeader('Cache-Control', 'private, no-store');
      const tenantId = req.postgresAuth!.tenantId;
      const existing = await workflowRepo.findCase(tenantId, clientId, taxYear);
      if (!existing || existing.engagementId !== engagementId) return res.json({ engagementId, taxYear, caseExists: false });
      const snap = await workflowRepo.getFullStageSnapshot(tenantId, clientId, taxYear);
      if (snap.engagementId !== engagementId) return res.status(409).json({ code: 'CASE_CHANGED' });
      if (req.params.engagementId) return res.json(snap);
      res.json({ ...snap, activeStagePolicy: null, activeStageChecks: null,
        stages: snap.stages.slice(0, 8).map(({ stage, status }) => ({ stage, status, completedAt: null })) });
    }));

  router.get('/client-portal/clients/:clientId/consultations', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const appts = await db.query<{
      appointment_id: string;
      title: string;
      starts_at: string;
      ends_at: string;
      timezone: string;
      mode: string;
      status: string;
      created_at: string;
    }>(
      `SELECT appointment_id, title, starts_at, ends_at, timezone, mode, status, created_at::text
       FROM taxguard_appointments
       WHERE tenant_id = $1 AND client_id = $2
       ORDER BY created_at DESC LIMIT 50`,
      [req.postgresAuth!.tenantId, req.params.clientId],
    );
    res.json({
      items: appts.rows.map((a) => ({
        requestId: a.appointment_id,
        topic: a.title,
        status: a.status,
        preferredWindows: null,
        createdAt: a.created_at,
        appointment: {
          appointmentId: a.appointment_id,
          endsAt: a.ends_at,
          status: a.status,
          startsAt: a.starts_at,
          timezone: a.timezone,
          mode: a.mode,
        },
      })),
      nextCursor: null,
    });
  });

  router.get('/client-signatures/clients/:clientId/signature-packages', authGuard, clientOwner, handle(async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const result = await db.query(
      `SELECT package_id AS "packageId", tax_year AS "taxYear", released_at::text AS "releasedAt",
              status, 'NOT_AVAILABLE' AS signature
       FROM taxguard_signature_packages WHERE tenant_id = $1 AND client_id = $2
         AND status = 'AWAITING_SIGNATURE' AND provider_status = 'CONFIGURED' AND released_at IS NOT NULL
       ORDER BY tax_year DESC`, [req.postgresAuth!.tenantId, req.params.clientId],
    );
    res.json({ signature: 'NOT_AVAILABLE', items: result.rows });
  }));

  router.get('/client-portal/clients/:clientId/signature-packages', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const pkgs = await db.query(
      `SELECT package_id AS "packageId", tax_year AS "taxYear", released_at::text AS "releasedAt",
              status, provider_status AS "providerStatus", form_code AS "formCode"
       FROM taxguard_signature_packages
       WHERE tenant_id = $1 AND client_id = $2
       ORDER BY tax_year DESC`,
      [req.postgresAuth!.tenantId, req.params.clientId],
    );
    res.json(pkgs.rows);
  });

  // ---------------------------------------------------------------------------
  // 3. Client Dashboard Summary, Questionnaire & Profile
  // ---------------------------------------------------------------------------
  router.get('/client-dashboard/summary', authGuard, async (req, res) => {
    const clientId = String(req.query.clientId || req.postgresAuth!.clientId || '');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const taxYear = taxYearFrom(req.query.taxYear);
    const [docs, engs, msgs, appts, invs, reqs, wf] = await Promise.all([
      db.query(`SELECT document_id AS "documentId", file_name AS "fileName", status, category, tax_year AS "taxYear" FROM taxguard_documents WHERE tenant_id = $1 AND client_id = $2`, [req.postgresAuth!.tenantId, clientId]),
      db.query(`SELECT engagement_id AS "engagementId", tax_year AS "taxYear", title, engagement_status AS status FROM taxguard_engagements WHERE tenant_id = $1 AND client_id = $2`, [req.postgresAuth!.tenantId, clientId]),
      db.query(`SELECT thread_id AS "threadId", subject, status FROM taxguard_comm_threads WHERE tenant_id = $1 AND client_id = $2`, [req.postgresAuth!.tenantId, clientId]),
      db.query(`SELECT appointment_id AS id, title, starts_at AS "startsAt", status FROM taxguard_appointments WHERE tenant_id = $1 AND client_id = $2`, [req.postgresAuth!.tenantId, clientId]),
      db.query(`SELECT invoice_id AS "invoiceId", invoice_number AS "invoiceNumber", total::text, balance_due::text AS "balanceDue", status FROM taxguard_invoices WHERE tenant_id = $1 AND client_id = $2`, [req.postgresAuth!.tenantId, clientId]),
      db.query(`SELECT request_id AS "requestId", title, category, status, tax_year AS "taxYear" FROM taxguard_document_requests WHERE tenant_id = $1 AND client_id = $2`, [req.postgresAuth!.tenantId, clientId]),
      workflowRepo.getOrCreateCase(req.postgresAuth!.tenantId, clientId, taxYear),
    ]);
    res.json({
      documents: docs.rows,
      engagements: engs.rows,
      messages: msgs.rows,
      appointments: appts.rows,
      invoices: invs.rows,
      questionnaire: wf.questionnaireAnswers,
      requirements: reqs.rows,
      requests: reqs.rows,
    });
  });

  router.get('/client-dashboard/read', authGuard, async (req, res) => {
    const resource = String(req.query.resource || '');
    const clientId = String(req.query.clientId || req.postgresAuth!.clientId || '');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const taxYear = taxYearFrom(req.query.taxYear);

    if (resource === 'questionnaire') {
      const wf = await workflowRepo.getOrCreateCase(req.postgresAuth!.tenantId, clientId, taxYear);
      return res.json({
        clientId,
        taxYear,
        tenantId: req.postgresAuth!.tenantId,
        version: wf.questionnaireVersion,
        questionnaire: wf.questionnaireAnswers,
      });
    }
    if (resource === 'collection_requests' || resource === 'requests') {
      const reqs = await db.query(
        `SELECT request_id AS "requestId", client_id AS "clientId", tax_year AS "taxYear", title, category,
                required, due_date AS "dueDate", instructions, status, client_response AS "clientResponse", row_version AS "rowVersion"
         FROM taxguard_document_requests WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`,
        [req.postgresAuth!.tenantId, clientId, taxYear],
      );
      return res.json({ items: reqs.rows });
    }
    return res.json({ items: [] });
  });

  const refuse = (res: any, status: number, code: string, error: string) => res.status(status).json({ error, code });
  const expectedVersion = (body: any) => (Number.isInteger(body?.expectedVersion) && body.expectedVersion > 0 ? body.expectedVersion as number : null);

  // Answers feed the reviewed facts, so they change only with the version the writer saw, and only before Stage 04.
  router.post('/client-dashboard/questionnaire', authGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || req.postgresAuth!.clientId || '');
    if (!clientId) return res.status(400).json({ error: 'clientId is required.' });
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const taxYear = Number(req.body?.taxYear);
    if (!Number.isInteger(taxYear) || taxYear < 2000 || taxYear > 2100) return refuse(res, 400, 'INVALID_TAX_YEAR', 'A valid tax year is required.');
    const answers = req.body?.answers;
    if (!answers || typeof answers !== 'object' || Array.isArray(answers) || JSON.stringify(answers).length > 65_536) {
      return refuse(res, 400, 'INVALID_ANSWERS', 'Answers must be an object of at most 64 KB.');
    }
    const version = expectedVersion(req.body);
    if (!version) return refuse(res, 400, 'VERSION_REQUIRED', 'Send the questionnaire version you last read.');
    const wf = await workflowRepo.getOrCreateCase(req.postgresAuth!.tenantId, clientId, taxYear);
    try {
      const saved = await db.withTransaction(async (tx) => {
        const cur = await tx.query<{ questionnaire_version: number; active_stage: number }>(
          'SELECT questionnaire_version, active_stage FROM taxguard_workflow_cases WHERE case_id = $1 FOR UPDATE', [wf.caseId]);
        if (cur.rows[0].active_stage > 3) throw Object.assign(new Error('The questionnaire is closed after Stage 03.'), { status: 409, code: 'QUESTIONNAIRE_LOCKED' });
        if (cur.rows[0].questionnaire_version !== version) throw Object.assign(new Error('The questionnaire changed. Reload it.'), { status: 409, code: 'VERSION_CONFLICT' });
        const upd = await tx.query<{ questionnaire_version: number }>(
          `UPDATE taxguard_workflow_cases SET questionnaire_answers = $2::jsonb, questionnaire_version = questionnaire_version + 1, updated_at = NOW()
           WHERE case_id = $1 RETURNING questionnaire_version`, [wf.caseId, JSON.stringify(answers)]);
        await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'INTAKE', action: 'TAX_QUESTIONNAIRE_SAVED',
          actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, clientId, caseId: wf.caseId,
          details: { taxYear, version: upd.rows[0].questionnaire_version, keys: Object.keys(answers).slice(0, 50) } });
        return upd.rows[0].questionnaire_version;
      });
      res.json({ saved: true, version: saved });
    } catch (err) { sendRouteError(res, err); }
  });

  const CLOSED_REQUEST = ['FULFILLED', 'RESOLVED', 'WAIVED', 'CANCELLED'];
  router.post('/client-dashboard/requests/respond', authGuard, async (req, res) => {
    const { requestId, content } = req.body || {};
    if (!requestId || !content) return res.status(400).json({ error: 'requestId and content are required.' });
    if (req.postgresAuth!.role !== 'client') return refuse(res, 403, 'CLIENT_RESPONSE_ONLY', 'Only the client answers a document request.');
    const version = expectedVersion(req.body);
    if (!version) return refuse(res, 400, 'VERSION_REQUIRED', 'Send the request version you last read.');
    const reqRow = await db.query<{ client_id: string }>(
      `SELECT client_id FROM taxguard_document_requests WHERE tenant_id = $1 AND request_id = $2 LIMIT 1`,
      [req.postgresAuth!.tenantId, String(requestId)],
    );
    if (reqRow.rows.length === 0) return res.status(404).json({ error: 'Request not found.' });
    const clientId = reqRow.rows[0].client_id;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    try {
      const next = await db.withTransaction(async (tx) => {
        const cur = await tx.query<{ status: string; row_version: number }>(
          'SELECT status, row_version FROM taxguard_document_requests WHERE request_id = $1 FOR UPDATE', [String(requestId)]);
        if (CLOSED_REQUEST.includes(cur.rows[0].status)) throw Object.assign(new Error('The request is closed.'), { status: 409, code: 'REQUEST_CLOSED' });
        if (cur.rows[0].row_version !== version) throw Object.assign(new Error('The request changed. Reload it.'), { status: 409, code: 'VERSION_CONFLICT' });
        const upd = await tx.query<{ row_version: number }>(
          `UPDATE taxguard_document_requests SET client_response = $2, status = 'SUBMITTED', row_version = row_version + 1, updated_at = NOW()
           WHERE request_id = $1 RETURNING row_version`, [String(requestId), sanitizeText(content, 2000)]);
        await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'INTAKE', action: 'DOCUMENT_REQUEST_ANSWERED',
          actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, clientId, targetId: String(requestId) });
        return upd.rows[0].row_version;
      });
      res.json({ saved: true, status: 'SUBMITTED', version: next });
    } catch (err) { sendRouteError(res, err); }
  });

  router.post('/client-dashboard/collection-requests', authGuard, staffGuard, async (req, res) => {
    const { clientId, taxYear, engagementId, title, category, instructions, dueDate } = req.body || {};
    if (!clientId || !title) return res.status(400).json({ error: 'clientId and title are required.' });
    const year = Number(taxYear);
    if (!Number.isInteger(year) || year < 2000 || year > 2100) return refuse(res, 400, 'INVALID_TAX_YEAR', 'A valid tax year is required.');
    if (dueDate !== undefined && dueDate !== null && !/^\d{4}-\d{2}-\d{2}$/.test(String(dueDate))) return refuse(res, 400, 'INVALID_DUE_DATE', 'Use YYYY-MM-DD.');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const requestId = newId('creq');
    await db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_document_requests (request_id, tenant_id, client_id, engagement_id, tax_year, title, category, instructions, due_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'OPEN')`,
        [requestId, req.postgresAuth!.tenantId, clientId, engagementId || `eng_${year}_${clientId}`, year, sanitizeText(title, 200), sanitizeText(category || 'income', 50), sanitizeText(instructions, 1000), dueDate || null],
      );
      await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'INTAKE', action: 'DOCUMENT_REQUEST_CREATED',
        actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, clientId, targetId: requestId, details: { taxYear: year } });
    });
    res.status(201).json({ requestId, status: 'OPEN', version: 1 });
  });

  router.post('/client-dashboard/collection-requests/resolve', authGuard, staffGuard, async (req, res) => {
    const { clientId, requestId } = req.body || {};
    if (!clientId || !requestId) return res.status(400).json({ error: 'clientId and requestId are required.' });
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    try {
      await db.withTransaction(async (tx) => {
        const cur = await tx.query<{ status: string }>(
          'SELECT status FROM taxguard_document_requests WHERE tenant_id = $1 AND request_id = $2 AND client_id = $3 FOR UPDATE',
          [req.postgresAuth!.tenantId, String(requestId), clientId]);
        if (!cur.rows[0]) throw Object.assign(new Error('Request not found.'), { status: 404, code: 'REQUEST_NOT_FOUND' });
        if (CLOSED_REQUEST.includes(cur.rows[0].status)) throw Object.assign(new Error('The request is already closed.'), { status: 409, code: 'REQUEST_CLOSED' });
        await tx.query(`UPDATE taxguard_document_requests SET status = 'RESOLVED', row_version = row_version + 1, updated_at = NOW() WHERE request_id = $1`, [String(requestId)]);
        await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'INTAKE', action: 'DOCUMENT_REQUEST_RESOLVED',
          actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, clientId, targetId: String(requestId), details: { from: cur.rows[0].status } });
      });
      res.json({ resolved: true });
    } catch (err) { sendRouteError(res, err); }
  });

  router.get('/client/profile', authGuard, async (req, res) => {
    const clientId = String(req.query.clientId || req.postgresAuth!.clientId || '');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const r = await db.query<{
      legal_name: string;
      email: string;
      client_id: string;
      phone: string | null;
      mailing_address: Record<string, unknown>;
      comm_prefs: Record<string, unknown>;
    }>(
      `SELECT legal_name, email, client_id, phone, mailing_address, comm_prefs
       FROM taxguard_clients WHERE client_id = $1 LIMIT 1`,
      [clientId],
    );
    if (r.rows.length === 0) return res.status(404).json({ error: 'Client profile not found.' });
    const c = r.rows[0];
    res.json({
      legalName: c.legal_name,
      email: c.email,
      clientId: c.client_id,
      contact: {
        phone: c.phone || '',
        mailingAddress: c.mailing_address || {},
        communicationPreferences: c.comm_prefs || { email: true, sms: false, portal: true },
      },
    });
  });

  router.patch('/client/profile/ordinary', authGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || req.postgresAuth!.clientId || '');
    if (!clientId) return res.status(400).json({ error: 'clientId required.' });
    const isPlainObject = (v: unknown) => v === undefined || (Boolean(v) && typeof v === 'object' && !Array.isArray(v) && JSON.stringify(v).length <= 4096);
    const { phone, mailingAddress, communicationPreferences } = req.body || {};
    if ((phone !== undefined && (typeof phone !== 'string' || !/^[0-9+().\-\s]{0,32}$/.test(phone))) || !isPlainObject(mailingAddress) || !isPlainObject(communicationPreferences)) {
      return refuse(res, 400, 'INVALID_PROFILE_CHANGE', 'Phone, address or preferences are not valid.');
    }
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const fields = Object.entries({ phone, mailingAddress, communicationPreferences }).filter(([, v]) => v !== undefined).map(([k]) => k);
    await db.withTransaction(async (tx) => {
      await tx.query(
        `UPDATE taxguard_clients
         SET phone = COALESCE($2, phone),
             mailing_address = COALESCE($3::jsonb, mailing_address),
             comm_prefs = COALESCE($4::jsonb, comm_prefs),
             updated_at = NOW()
         WHERE client_id = $1`,
        [clientId, phone !== undefined ? sanitizeText(phone, 32) : null,
          mailingAddress ? JSON.stringify(mailingAddress) : null, communicationPreferences ? JSON.stringify(communicationPreferences) : null],
      );
      // Only the names of the changed fields are logged, not their values.
      await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'CLIENT_PROFILE', action: 'PROFILE_ORDINARY_UPDATED',
        actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, clientId, details: { fields } });
    });
    res.json({ updated: true });
  });

  router.post('/client/profile/amendment', authGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || req.postgresAuth!.clientId || '');
    if (!clientId) return res.status(400).json({ error: 'clientId required.' });
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    await appendAuditLog(db, {
      tenantId: req.postgresAuth!.tenantId,
      category: 'CLIENT_PROFILE',
      action: 'PROFILE_AMENDMENT_REQUESTED',
      actorUid: req.postgresAuth!.identityId,
      actorRole: req.postgresAuth!.role,
      clientId,
      details: { field: sanitizeText(req.body?.field, 64), reason: sanitizeText(req.body?.reason, 300) },
    });
    res.status(201).json({ submitted: true, status: 'PENDING_STAFF_VERIFICATION' });
  });

  // ---------------------------------------------------------------------------
  // 4. Case Authority Routes (/api/case-authority/:tenantId/:clientId/:engagementId/cases/:taxYear/*)
  // ---------------------------------------------------------------------------
  const caseBase = '/case-authority/:tenantId/:clientId/:engagementId/cases/:taxYear';

  router.get(`${caseBase}/records`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    const rows = await db.query(
      `SELECT record_id AS "recordId", category, subcategory, description,
              source_document_id AS "sourceDocumentId", source_document_name AS "sourceDocumentName",
              normalized_value::float8 AS "normalizedValue", status, created_at::text AS "createdAt"
       FROM taxguard_reviewed_facts
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, clientId, year],
    );
    res.json({ records: rows.rows });
  });

  router.post(`${caseBase}/records`, authGuard, staffGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const rec = await workflowRepo.addCertifiedTaxFact({
      tenantId: req.postgresAuth!.tenantId,
      clientId,
      taxYear: taxYearFrom(taxYear),
      category: requiredText(req.body?.category, 'category', 50),
      subcategory: requiredText(req.body?.subcategory, 'subcategory', 80),
      description: requiredText(req.body?.description, 'description', 240),
      amount: requiredAmount(req.body?.amount, 'amount'),
      sourceDocumentId: req.body?.sourceDocumentId ? requiredText(req.body.sourceDocumentId, 'source document', 128) : undefined,
      actorUid: req.postgresAuth!.identityId,
      actorRole: req.postgresAuth!.role,
    });
    res.status(201).json({ record: rec });
  });

  router.get(`${caseBase}/reconciliations`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    const rows = await db.query(
      `SELECT reconciliation_id AS "reconciliationId", category,
              source_total::float8 AS "sourceTotal", recorded_total::float8 AS "recordedTotal",
              statement_balance::float8 AS "statementBalance", book_balance::float8 AS "bookBalance",
              variance::float8 AS variance, status, notes
       FROM taxguard_reconciliations
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, clientId, year],
    );
    res.json({ reconciliations: rows.rows });
  });

  router.post(`${caseBase}/reconciliations`, authGuard, staffGuard, async (req, res) => {
    const { tenantId, clientId, taxYear, engagementId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    try {
      const rec = await ledgerService.createOrFinalizeReconciliation({
        tenantId: req.postgresAuth!.tenantId,
        clientId,
        taxYear: taxYearFrom(taxYear),
        engagementId,
        category: requiredText(req.body?.category, 'category', 100),
        accountId: req.body?.accountId,
        statementBalance: requiredAmount(req.body?.statementBalance ?? req.body?.sourceTotal, 'statement balance'),
        bookBalance: requiredAmount(req.body?.bookBalance ?? req.body?.recordedTotal, 'book balance'),
        notes: req.body?.notes,
        finalize: Boolean(req.body?.finalize),
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.status(201).json({ reconciliation: rec });
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get(`${caseBase}/reviews`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    const rows = await db.query(
      `SELECT review_id AS "reviewId", preparer_uid AS "preparerUid", reviewer_uid AS "reviewerUid",
              checklist_json AS checklist, workpaper_notes AS "workpaperNotes", review_status AS status,
              signed_off_by AS "signedOffBy", signed_off_at::text AS "signedOffAt"
       FROM taxguard_professional_reviews
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, clientId, year],
    );
    res.json({ reviews: rows.rows });
  });

  router.post(`${caseBase}/reviews`, authGuard, reviewerGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    try {
      const review = await workflowRepo.submitProfessionalReview({
        tenantId: req.postgresAuth!.tenantId,
        clientId,
        taxYear: taxYearFrom(taxYear),
        decision: req.body?.decision,
        workpaperNotes: sanitizeText(req.body?.workpaperNotes || '', 2000),
        checklist: Array.isArray(req.body?.checklist) ? req.body.checklist : [],
        reviewerUid: req.postgresAuth!.identityId,
        reviewerRole: req.postgresAuth!.role,
      });
      res.status(201).json({ review });
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get(`${caseBase}/reports`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    const stmts = await ledgerService.getTrialBalanceAndStatements(req.postgresAuth!.tenantId, clientId, year);
    const calc = await taxEngine.getLatestCalculation(req.postgresAuth!.tenantId, clientId, year);
    const reports: any[] = [];
    if (stmts.trialBalance.accounts.some((a) => Number(a.debitTotal) > 0 || Number(a.creditTotal) > 0)) {
      reports.push({
        id: `rep_tb_${year}_${clientId}`,
        category: 'FINANCIAL_STATEMENT',
        title: `TY ${year} Compiled Trial Balance, P&L & Balance Sheet`,
        documentRef: `FIN-TB-${year}`,
        generatedDate: new Date().toISOString().slice(0, 10),
        certifiedBy: null,
        fileSizeBytes: Buffer.byteLength(JSON.stringify(stmts)),
        status: 'PREVIEW',
        sha256Hash: sha256Hex(JSON.stringify(stmts)),
      });
    }
    if (calc) {
      reports.push({
        id: `rep_wp_${year}_${clientId}`,
        category: 'TAX_WORKPAPER',
        title: `TY ${year} Federal Form 1040 Calculation & Schedule Tie-Out`,
        documentRef: calc.calculationId,
        generatedDate: new Date().toISOString().slice(0, 10),
        certifiedBy: null,
        fileSizeBytes: Buffer.byteLength(JSON.stringify(calc)),
        status: 'PREVIEW',
        sha256Hash: sha256Hex(JSON.stringify(calc)),
      });
    }
    res.json({ reports, statements: stmts });
  });

  router.get(`${caseBase}/planning`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    const rows = await db.query(
      `SELECT scenario_id AS id, title, target_tax_year AS "targetTaxYear", description,
              projected_savings::float8 AS "projectedSavings", category AS "recommendationCategory",
              advisory_basis AS "advisoryBasis", status
       FROM taxguard_planning_scenarios
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, clientId, year],
    );
    res.json({ scenarios: rows.rows });
  });

  router.post(`${caseBase}/planning`, authGuard, staffGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    const title = requiredText(req.body?.title, 'title', 200);
    const advisoryBasis = requiredText(req.body?.advisoryBasis, 'advisory basis', 100);
    const projectedSavings = req.body?.projectedSavings === undefined ? 0 : requiredAmount(req.body.projectedSavings, 'projected savings');
    const scenarioId = newId('plan');
    await db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_planning_scenarios (
           scenario_id, tenant_id, client_id, tax_year, target_tax_year, title, description,
           projected_savings, category, advisory_basis, status, created_by
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'PROPOSAL_UNDER_REVIEW', $11)`,
        [
          scenarioId,
          req.postgresAuth!.tenantId,
          clientId,
          year,
          req.body?.targetTaxYear === undefined ? year + 1 : taxYearFrom(req.body.targetTaxYear),
          title,
          sanitizeText(req.body?.description || '', 1500),
          projectedSavings.toFixed(2),
          sanitizeText(req.body?.recommendationCategory || 'General', 60),
          advisoryBasis,
          req.postgresAuth!.identityId,
        ],
      );
      await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'PLANNING', action: 'SCENARIO_PROPOSED', actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role, clientId, targetId: scenarioId, details: { taxYear: year } });
    });
    res.status(201).json({ scenarioId, status: 'PROPOSAL_UNDER_REVIEW' });
  });

  router.post(`${caseBase}/planning/:scenarioId/review`, authGuard, reviewerGuard, handle(async (req, res) => {
    const { tenantId, clientId, taxYear, scenarioId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    const actor = req.postgresAuth!;
    const decision = req.body?.decision;
    const reason = sanitizeText(req.body?.reason, 500);
    if (!['REVIEWED', 'WAIVED'].includes(decision) || !reason) {
      return res.status(400).json({ code: 'PLANNING_DECISION_REQUIRED' });
    }
    const recorded = await db.withTransaction(async tx => {
      const result = await tx.query(
        `UPDATE taxguard_planning_scenarios SET status = $1
         WHERE tenant_id = $2 AND client_id = $3 AND tax_year = $4 AND scenario_id = $5
           AND created_by <> $6 AND status = 'PROPOSAL_UNDER_REVIEW'
           AND EXISTS (SELECT 1 FROM taxguard_workflow_cases WHERE tenant_id = $2 AND client_id = $3
             AND tax_year = $4 AND reviewer_uid = $6 AND preparer_uid <> $6 AND case_status = 'ACTIVE')
         RETURNING scenario_id`,
        [decision, actor.tenantId, clientId, year, scenarioId, actor.identityId],
      );
      if (!result.rows.length) return false;
      await appendAuditLog(tx, {
        tenantId: actor.tenantId, category: 'WORKFLOW', action: 'PLANNING_' + decision,
        actorUid: actor.identityId, actorRole: actor.role, clientId, targetId: scenarioId, details: { reason, taxYear: year },
      });
      return true;
    });
    if (!recorded) return res.status(409).json({ code: 'PLANNING_REVIEW_UNAVAILABLE' });
    res.json({ scenarioId, status: decision });
  }));

  router.get(`${caseBase}/1040-calculation`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const existing = await taxEngine.getLatestCalculation(req.postgresAuth!.tenantId, clientId, taxYearFrom(taxYear));
    res.json(existing ? { calculation: existing.calculation, schedules: existing.schedules, sourceLineage: existing.sourceLineage } : { calculation: null });
  });

  router.post(`${caseBase}/1040-calculation`, authGuard, staffGuard, async (req, res) => {
    const { tenantId, clientId, taxYear, engagementId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const out = await taxEngine.calculateFromCertifiedRecords({
      tenantId: req.postgresAuth!.tenantId,
      clientId,
      engagementId,
      taxYear: taxYearFrom(taxYear),
      formType: req.body?.formType || '1040',
      filingStatus: req.body?.filingStatus as FilingStatus | undefined,
      wagesSalariesTips: req.body?.wagesSalariesTips,
      taxableInterest: req.body?.taxableInterest,
      ordinaryDividends: req.body?.ordinaryDividends,
      qualifiedDividends: req.body?.qualifiedDividends,
      businessIncome: req.body?.businessIncome,
      itemizedDeductions: req.body?.itemizedDeductions,
      totalCredits: req.body?.totalCredits,
      totalWithholding: req.body?.totalWithholding,
      estimatedPayments: req.body?.estimatedPayments,
      actorUid: req.postgresAuth!.identityId,
      actorRole: req.postgresAuth!.role,
    });
    res.status(201).json(out);
  });

  router.get(`${caseBase}/approve`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    const rows = await db.query(
      `SELECT approval_id AS "approvalId", approval_type AS "approvalType", preparer_uid AS "preparerUid",
              reviewer_uid AS "reviewerUid", status, attestation_text AS "attestationText",
              hash_seal AS "hashSeal", approved_at::text AS "approvedAt"
       FROM taxguard_approvals
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3
       ORDER BY approved_at DESC`,
      [req.postgresAuth!.tenantId, clientId, year],
    );
    const calc = await taxEngine.getLatestCalculation(req.postgresAuth!.tenantId, clientId, year);
    res.json({ approvals: rows.rows, calculation: calc?.calculation ?? null });
  });

  router.post(`${caseBase}/approve`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    try {
      const approval = await workflowRepo.approveTaxReturn({
        tenantId: req.postgresAuth!.tenantId,
        clientId,
        taxYear: taxYearFrom(taxYear),
        attestationText: sanitizeText(req.body?.attestationText || '', 1000),
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.status(201).json({ approval });
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get(`${caseBase}/filing`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const pkgs = await db.query(
      `SELECT package_id AS "packageId", form_type AS "formType", submission_mode AS "submissionMode",
              efile_status AS "efileStatus", provider_configured AS "providerConfigured", manifest_json AS manifest
       FROM taxguard_filing_packages
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`,
      [req.postgresAuth!.tenantId, clientId, taxYearFrom(taxYear)],
    );
    res.json({
      providerConfigured: false,
      failClosedReason: 'IRS MeF & State ERO transmission credentials are not commissioned in this environment.',
      packages: pkgs.rows,
    });
  });

  router.get(`${caseBase}/archive/manifest/default`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const manifest = await workflowRepo.createArchiveManifest(req.postgresAuth!.tenantId, clientId, taxYearFrom(taxYear), req.postgresAuth!.identityId);
    res.json({ manifest });
  });

  router.get(`${caseBase}/renew`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    const rows = await db.query(
      `SELECT renewal_id AS "renewalId", prior_tax_year AS "priorTaxYear", target_tax_year AS "targetTaxYear",
              new_engagement_id AS "newEngagementId", status, fee_quote::float8 AS "feeQuote",
              client_consented_at::text AS "clientConsentedAt", approved_at::text AS "approvedAt"
       FROM taxguard_renewals
       WHERE tenant_id = $1 AND client_id = $2 AND (prior_tax_year = $3 OR target_tax_year = $4)
       ORDER BY target_tax_year DESC`,
      [req.postgresAuth!.tenantId, clientId, year, year + 1],
    );
    res.json({ renewals: rows.rows });
  });

  router.post(`${caseBase}/renew`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    try {
      const result = await monitorService.offerOrConsentRenewal({
        tenantId: req.postgresAuth!.tenantId,
        clientId,
        priorTaxYear: year,
        targetTaxYear: req.body?.targetTaxYear === undefined ? year + 1 : taxYearFrom(req.body.targetTaxYear),
        feeQuote: req.body?.feeQuote,
        action: req.body?.action,
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.status(201).json(result);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get(`${caseBase}/repeat/default`, authGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const rollovers = await db.query<{
      from_tax_year: number;
      to_tax_year: number;
      carryovers_json: unknown[];
      fixed_assets_json: unknown[];
      status: string;
    }>(
      `SELECT from_tax_year, to_tax_year, carryovers_json, fixed_assets_json, status
       FROM taxguard_annual_rollovers
       WHERE tenant_id = $1 AND client_id = $2 AND to_tax_year = $3
       ORDER BY to_tax_year DESC`,
      [req.postgresAuth!.tenantId, clientId, taxYearFrom(taxYear)],
    );
    const engs = await db.query<{ tax_year: number; engagement_status: string; title: string }>(
      `SELECT tax_year, engagement_status, title FROM taxguard_engagements WHERE tenant_id = $1 AND client_id = $2 ORDER BY tax_year DESC`,
      [req.postgresAuth!.tenantId, clientId],
    );
    res.json({
      carryovers: rollovers.rows[0]?.carryovers_json || [],
      fixedAssets: rollovers.rows[0]?.fixed_assets_json || [],
      historicalCycles: engs.rows.map((e) => ({
        year: e.tax_year,
        status: e.engagement_status.toUpperCase(),
        filings: e.title,
        efileAck: 'STAGED_LOCAL_AUTHORITY',
      })),
    });
  });

  router.post(`${caseBase}/rollover`, authGuard, staffGuard, async (req, res) => {
    const { tenantId, clientId, taxYear } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId, tenantId))) return;
    const year = taxYearFrom(taxYear);
    try {
      const result = await monitorService.executeAnnualRollover({
        tenantId: req.postgresAuth!.tenantId,
        clientId,
        fromTaxYear: year,
        toTaxYear: req.body?.toTaxYear === undefined ? year + 1 : taxYearFrom(req.body.toTaxYear),
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.status(201).json(result);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  return router;
}
