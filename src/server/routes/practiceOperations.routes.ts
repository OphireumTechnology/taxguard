/**
 * TaxGuard AI — Operational Backend: Billing (Module 14), Communications (Module 15),
 * Appointments (Module 16), Background Jobs (Module 17), Reporting & Practice Search (Module 18),
 * Client Dashboard Read, and Careers Applicants
 */

import crypto from 'crypto';
import { type Router, type Request, type Response } from 'express';
import { createForwardingRouter } from '../middleware/routeSafety';
import type { TaxGuardDatabase } from '../db/database';
import { recordAuditEvent } from '../db/database';
import {
  CLIENT_AND_STAFF_ROLES,
  GOVERNANCE_ADMIN_ROLES,
  requireRoles,
  STAFF_WORKFORCE_ROLES,
} from '../middleware/auth';

export function createPracticeOperationsRouter(db: TaxGuardDatabase): Router {
  const router = createForwardingRouter();

  // ======================== MODULE 14: BILLING ========================
  router.get(
    '/billing/invoices',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'BILLING_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = req.query.clientId ? String(req.query.clientId) : null;
      const isClient = actor.role === 'client' || actor.role === 'taxpayer';
      const rows = isClient
        ? await db.query(
            `SELECT * FROM taxguard_billing_invoices WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC LIMIT 100`,
            [actor.tenantId, actor.userId]
          )
        : clientId
          ? await db.query(
              `SELECT * FROM taxguard_billing_invoices WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC LIMIT 100`,
              [actor.tenantId, clientId]
            )
          : await db.query(
              `SELECT * FROM taxguard_billing_invoices WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
              [actor.tenantId]
            );
      res.json({ invoices: rows.rows });
    }
  );

  router.post(
    '/billing/invoices',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'BILLING_CREATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || '').trim();
      const lineItems = Array.isArray(body.lineItems) ? body.lineItems : [];
      const idempotencyKey = String(req.header('Idempotency-Key') || body.idempotencyKey || `invk_${crypto.randomUUID()}`);

      if (!clientId || lineItems.length === 0) {
        res.status(400).json({ code: 'INVALID_INVOICE', error: 'clientId and at least one line item are required.' });
        return;
      }

      const existing = await db.query(
        `SELECT * FROM taxguard_billing_invoices WHERE tenant_id = $1 AND idempotency_key = $2`,
        [actor.tenantId, idempotencyKey]
      );
      if (existing.rows[0]) {
        res.status(200).json({ invoice: existing.rows[0], replayed: true });
        return;
      }

      const subtotalCents = lineItems.reduce(
        (sum: number, item: any) => sum + Math.max(0, Math.trunc(Number(item.amountCents || item.unitCents || 0))),
        0
      );
      const adjustmentsCents = Math.trunc(Number(body.adjustmentsCents || 0));
      const totalCents = Math.max(0, subtotalCents + adjustmentsCents);
      const invoiceId = `inv_${crypto.randomUUID()}`;
      const invoiceNumber = `DTS-${new Date().getFullYear()}-${crypto.randomBytes(3).toString('hex').toUpperCase()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_billing_invoices (
            invoice_id, tenant_id, client_id, case_id, invoice_number, idempotency_key,
            subtotal_cents, adjustments_cents, total_cents, line_items, status, created_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10::jsonb,'DRAFT',$11)`,
          [invoiceId, actor.tenantId, clientId, body.caseId || null, invoiceNumber, idempotencyKey, subtotalCents, adjustmentsCents, totalCents, JSON.stringify(lineItems), actor.userId]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'BILLING_INVOICE_CREATED',
          resourceType: 'billing_invoice',
          resourceId: invoiceId,
          outcome: 'SUCCESS',
          details: { invoiceNumber, totalCents },
        });
      });

      res.status(201).json({ invoice: { invoiceId, invoiceNumber, clientId, subtotalCents, totalCents, status: 'DRAFT' } });
    }
  );

  router.post(
    '/billing/invoices/:invoiceId/issue',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'BILLING_ISSUE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const updated = await db.query(
        `UPDATE taxguard_billing_invoices SET status = 'ISSUED', updated_at = NOW()
         WHERE tenant_id = $1 AND invoice_id = $2 AND status = 'DRAFT'
         RETURNING *`,
        [actor.tenantId, req.params.invoiceId]
      );
      if (!updated.rows[0]) {
        res.status(404).json({ code: 'INVOICE_NOT_FOUND', error: 'Draft invoice not found.' });
        return;
      }
      res.json({ invoice: updated.rows[0] });
    }
  );

  // Live payment capture permanently fail-closed until Stripe/processor commissioned
  router.post(
    '/billing/invoices/:invoiceId/charge',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'PAYMENT_DENIED'),
    (_req: Request, res: Response) => {
      res.status(503).json({
        code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
        error: 'Live payment processing is disabled pending separate owner commissioning of payment provider credentials.',
      });
    }
  );

  // ======================== MODULE 15: COMMUNICATIONS ========================
  router.get(
    '/communications',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'COMM_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = String(req.query.clientId || actor.userId);
      const isClient = actor.role === 'client' || actor.role === 'taxpayer';
      const rows = isClient
        ? await db.query(
            `SELECT * FROM taxguard_communications
             WHERE tenant_id = $1 AND client_id = $2 AND visibility = 'CLIENT_VISIBLE'
             ORDER BY created_at ASC LIMIT 200`,
            [actor.tenantId, actor.userId]
          )
        : await db.query(
            `SELECT * FROM taxguard_communications
             WHERE tenant_id = $1 AND ($2 = '' OR client_id = $2)
             ORDER BY created_at ASC LIMIT 200`,
            [actor.tenantId, clientId]
          );
      res.json({ messages: rows.rows });
    }
  );

  router.post(
    '/communications',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'COMM_WRITE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || actor.userId).trim();
      const messageBody = String(body.body || body.message || '').trim();
      if (!messageBody) {
        res.status(400).json({ code: 'EMPTY_MESSAGE', error: 'Message body is required.' });
        return;
      }
      const isClient = actor.role === 'client' || actor.role === 'taxpayer';
      const visibility = isClient ? 'CLIENT_VISIBLE' : body.visibility === 'INTERNAL_STAFF_ONLY' ? 'INTERNAL_STAFF_ONLY' : 'CLIENT_VISIBLE';
      const messageId = `msg_${crypto.randomUUID()}`;
      const threadId = String(body.threadId || `thr_${clientId}`);

      await db.query(
        `INSERT INTO taxguard_communications (
          message_id, tenant_id, client_id, case_id, thread_id, sender_uid, sender_role, subject, body, visibility
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10)`,
        [messageId, actor.tenantId, clientId, body.caseId || null, threadId, actor.userId, actor.role, body.subject ? String(body.subject) : null, messageBody, visibility]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'COMMUNICATION_POSTED',
        resourceType: 'communication',
        resourceId: messageId,
        outcome: 'SUCCESS',
        details: { clientId, visibility },
      });
      res.status(201).json({ messageId, threadId, visibility });
    }
  );

  // ======================== MODULE 16: APPOINTMENTS ========================
  router.get(
    '/appointments',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'APPT_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const isClient = actor.role === 'client' || actor.role === 'taxpayer';
      const rows = isClient
        ? await db.query(
            `SELECT * FROM taxguard_appointments WHERE tenant_id = $1 AND client_id = $2 ORDER BY scheduled_start ASC`,
            [actor.tenantId, actor.userId]
          )
        : await db.query(
            `SELECT * FROM taxguard_appointments WHERE tenant_id = $1 ORDER BY scheduled_start ASC LIMIT 200`,
            [actor.tenantId]
          );
      res.json({ appointments: rows.rows });
    }
  );

  router.post(
    '/appointments',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'APPT_CREATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || actor.userId).trim();
      const title = String(body.title || 'Tax Consultation').trim();
      const scheduledStart = String(body.scheduledStart || '');
      const scheduledEnd = String(body.scheduledEnd || '');
      if (!scheduledStart || !scheduledEnd || Date.parse(scheduledEnd) <= Date.parse(scheduledStart)) {
        res.status(400).json({ code: 'INVALID_APPOINTMENT_WINDOW', error: 'scheduledEnd must be after scheduledStart.' });
        return;
      }
      const appointmentId = `appt_${crypto.randomUUID()}`;
      await db.query(
        `INSERT INTO taxguard_appointments (
          appointment_id, tenant_id, client_id, case_id, staff_uid, title, scheduled_start, scheduled_end, mode, notes, created_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
        [appointmentId, actor.tenantId, clientId, body.caseId || null, body.staffUid || null, title, scheduledStart, scheduledEnd, String(body.mode || 'VIDEO'), body.notes || null, actor.userId]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'APPOINTMENT_SCHEDULED',
        resourceType: 'appointment',
        resourceId: appointmentId,
        outcome: 'SUCCESS',
      });
      res.status(201).json({ appointmentId, title, scheduledStart, scheduledEnd, status: 'SCHEDULED' });
    }
  );

  router.patch(
    '/appointments/:appointmentId',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'APPT_UPDATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const status = String(req.body?.status || 'CONFIRMED').toUpperCase();
      const updated = await db.query(
        `UPDATE taxguard_appointments SET status = $1 WHERE tenant_id = $2 AND appointment_id = $3 RETURNING *`,
        [status, actor.tenantId, req.params.appointmentId]
      );
      if (!updated.rows[0]) {
        res.status(404).json({ code: 'APPOINTMENT_NOT_FOUND', error: 'Appointment not found.' });
        return;
      }
      res.json({ appointment: updated.rows[0] });
    }
  );

  // ======================== MODULE 17: DURABLE BACKGROUND JOBS ========================
  router.get(
    '/jobs',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'JOBS_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_jobs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [actor.tenantId]
      );
      res.json({ jobs: rows.rows });
    }
  );

  router.post(
    '/jobs',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'JOBS_CREATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const jobType = String(req.body?.jobType || '').trim();
      if (!jobType) {
        res.status(400).json({ code: 'JOB_TYPE_REQUIRED', error: 'jobType is required.' });
        return;
      }
      const idempotencyKey = String(req.header('Idempotency-Key') || req.body?.idempotencyKey || `jk_${crypto.randomUUID()}`);
      const existing = await db.query(
        `SELECT * FROM taxguard_jobs WHERE tenant_id = $1 AND idempotency_key = $2`,
        [actor.tenantId, idempotencyKey]
      );
      if (existing.rows[0]) {
        res.status(200).json({ job: existing.rows[0], replayed: true });
        return;
      }
      const jobId = `job_${crypto.randomUUID()}`;
      await db.query(
        `INSERT INTO taxguard_jobs (job_id, tenant_id, job_type, payload, idempotency_key, created_by)
         VALUES ($1, $2, $3, $4::jsonb, $5, $6)`,
        [jobId, actor.tenantId, jobType, JSON.stringify(req.body?.payload || {}), idempotencyKey, actor.userId]
      );
      res.status(201).json({ job: { jobId, jobType, status: 'QUEUED' } });
    }
  );

  router.post(
    '/jobs/:jobId/process',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'JOBS_PROCESS_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const updated = await db.withTransaction(async (tx) => {
        const resRow = await tx.query(
          `UPDATE taxguard_jobs
           SET status = 'SUCCEEDED', attempts = attempts + 1,
               result = $1::jsonb, updated_at = NOW()
           WHERE tenant_id = $2 AND job_id = $3 AND status IN ('QUEUED', 'FAILED')
           RETURNING *`,
          [JSON.stringify({ processedBy: actor.userId, completedAt: new Date().toISOString() }), actor.tenantId, req.params.jobId]
        );
        if (!resRow.rows[0]) return null;
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'BACKGROUND_JOB_PROCESSED',
          resourceType: 'background_job',
          resourceId: String(req.params.jobId),
          outcome: 'SUCCESS',
        });
        return resRow.rows[0];
      });
      if (!updated) {
        res.status(404).json({ code: 'JOB_NOT_FOUND', error: 'Queued or failed job not found.' });
        return;
      }
      res.json({ job: updated });
    }
  );

  // ======================== MODULE 18: REPORTING, PRACTICE SEARCH & CLIENT DASHBOARD ========================
  router.get(
    '/practice/summary',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'PRACTICE_SUMMARY_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const [clients, cases, invoices, jobs] = await Promise.all([
        db.query(`SELECT COUNT(*)::int AS cnt FROM taxguard_clients WHERE tenant_id = $1 AND status = 'active'`, [actor.tenantId]),
        db.query(`SELECT active_stage, COUNT(*)::int AS cnt FROM taxguard_cases WHERE tenant_id = $1 GROUP BY active_stage`, [actor.tenantId]),
        db.query(`SELECT COALESCE(SUM(total_cents), 0)::bigint AS billed_cents FROM taxguard_billing_invoices WHERE tenant_id = $1`, [actor.tenantId]),
        db.query(`SELECT status, COUNT(*)::int AS cnt FROM taxguard_jobs WHERE tenant_id = $1 GROUP BY status`, [actor.tenantId]),
      ]);
      res.json({
        activeClients: Number(clients.rows[0]?.cnt ?? 0),
        casesByStage: cases.rows,
        totalBilledCents: Number(invoices.rows[0]?.billed_cents ?? 0),
        jobsByStatus: jobs.rows,
      });
    }
  );

  router.get(
    '/practice/search',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'PRACTICE_SEARCH_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const q = String(req.query.q || '').trim();
      const pattern = `%${q}%`;
      const [clients, cases] = await Promise.all([
        db.query(
          `SELECT client_id, legal_name, email, status FROM taxguard_clients
           WHERE tenant_id = $1 AND (legal_name ILIKE $2 OR email ILIKE $2 OR client_id ILIKE $2)
           LIMIT 25`,
          [actor.tenantId, pattern]
        ),
        db.query(
          `SELECT case_id, client_id, tax_year, active_stage, status FROM taxguard_cases
           WHERE tenant_id = $1 AND (case_id ILIKE $2 OR client_id ILIKE $2)
           LIMIT 25`,
          [actor.tenantId, pattern]
        ),
      ]);
      res.json({ query: q, clients: clients.rows, cases: cases.rows });
    }
  );

  router.post(
    '/admin/clients/:clientId/reassign',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'CLIENT_REASSIGN_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const staffId = String(req.body?.staffId || '').trim();
      if (!staffId) {
        res.status(400).json({ code: 'STAFF_ID_REQUIRED', error: 'staffId is required.' });
        return;
      }
      await db.query(
        `UPDATE taxguard_clients SET assigned_staff_id = $1, updated_at = NOW() WHERE tenant_id = $2 AND client_id = $3`,
        [staffId, actor.tenantId, req.params.clientId]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'CLIENT_REASSIGNED',
        resourceType: 'client',
        resourceId: String(req.params.clientId),
        outcome: 'SUCCESS',
        details: { staffId },
      });
      res.json({ ok: true, clientId: req.params.clientId, staffId });
    }
  );

  router.get(
    '/client/dashboard/:section?',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'CLIENT_DASHBOARD_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = String(req.query.clientId || actor.userId);
      const taxYear = Number(req.query.taxYear || 2025);
      const [cases, reqs, docs, invoices, messages, appointments] = await Promise.all([
        db.query(`SELECT * FROM taxguard_cases WHERE tenant_id = $1 AND client_id = $2 ORDER BY tax_year DESC`, [actor.tenantId, clientId]),
        db.query(`SELECT * FROM taxguard_document_requirements WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`, [actor.tenantId, clientId, taxYear]),
        db.query(`SELECT document_id, file_name, category, scan_status, review_status, created_at FROM taxguard_documents WHERE tenant_id = $1 AND client_id = $2 AND confidentiality <> 'STAFF_WORKPAPER'`, [actor.tenantId, clientId]),
        db.query(`SELECT * FROM taxguard_billing_invoices WHERE tenant_id = $1 AND client_id = $2`, [actor.tenantId, clientId]),
        db.query(`SELECT * FROM taxguard_communications WHERE tenant_id = $1 AND client_id = $2 AND visibility = 'CLIENT_VISIBLE' ORDER BY created_at DESC LIMIT 20`, [actor.tenantId, clientId]),
        db.query(`SELECT * FROM taxguard_appointments WHERE tenant_id = $1 AND client_id = $2 ORDER BY scheduled_start ASC`, [actor.tenantId, clientId]),
      ]);
      res.json({
        section: req.params.section || 'overview',
        clientId,
        taxYear,
        cases: cases.rows,
        requirements: reqs.rows,
        documents: docs.rows,
        invoices: invoices.rows,
        messages: messages.rows,
        appointments: appointments.rows,
      });
    }
  );

  // Durable Careers Applicants (public apply + authenticated HR/admin review)
  router.post('/careers/apply', async (req: Request, res: Response) => {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const jobId = String(body.jobId || '').trim();
    const fullName = String(body.fullName || body.name || '').trim();
    const email = String(body.email || '').trim().toLowerCase();
    if (!jobId || !fullName || !email.includes('@')) {
      res.status(400).json({ code: 'INVALID_APPLICATION', error: 'jobId, fullName, and valid email are required.' });
      return;
    }
    const applicantId = `app_${crypto.randomUUID()}`;
    await db.query(
      `INSERT INTO taxguard_careers_applicants (applicant_id, job_id, full_name, email, phone, summary)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [applicantId, jobId, fullName, email, body.phone ? String(body.phone) : null, body.summary ? String(body.summary) : null]
    );
    res.status(201).json({ applicantId, jobId, status: 'NEW' });
  });

  router.get(
    '/careers/applicants',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'CAREERS_ADMIN_DENIED'),
    async (_req: Request, res: Response) => {
      const rows = await db.query(`SELECT * FROM taxguard_careers_applicants ORDER BY created_at DESC LIMIT 100`);
      res.json({ applicants: rows.rows });
    }
  );

  router.patch(
    '/careers/applicants/:id',
    requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'CAREERS_ADMIN_DENIED'),
    async (req: Request, res: Response) => {
      const status = String(req.body?.status || 'REVIEWING').toUpperCase();
      const updated = await db.query(
        `UPDATE taxguard_careers_applicants SET status = $1, updated_at = NOW() WHERE applicant_id = $2 RETURNING *`,
        [status, req.params.id]
      );
      if (!updated.rows[0]) {
        res.status(404).json({ code: 'APPLICANT_NOT_FOUND', error: 'Applicant not found.' });
        return;
      }
      res.json({ applicant: updated.rows[0] });
    }
  );

  return router;
}
