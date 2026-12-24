import type { DbClient } from '../db/postgres';
import { assignedClientFilter } from '../security/clientScope';
import { appendAuditLog } from '../audit/auditService';
import { isReviewerRole, isStaffRole, newId, sha256Hex } from '../security/authSecurity';

export class MonitoringAndRolloverService {
  constructor(private readonly db: DbClient) {}

  async listMonitoringItems(tenantId: string, clientId?: string, taxYear?: number, professionalUid: string | null = null) {
    const conds: string[] = ['tenant_id = $1', assignedClientFilter('client_id', 2)];
    const params: unknown[] = [tenantId, professionalUid];
    if (clientId) {
      params.push(clientId);
      conds.push(`client_id = $${params.length}`);
    }
    if (taxYear) {
      params.push(taxYear);
      conds.push(`tax_year = $${params.length}`);
    }
    const res = await this.db.query(
      `SELECT item_id AS "itemId", client_id AS "clientId", tax_year AS "taxYear", item_type AS "itemType",
              jurisdiction, notice_code AS "noticeCode", title, due_date AS "dueDate",
              statutory_days AS "statutoryDays", amount_due::text AS "amountDue",
              status, escalation_level AS "escalationLevel", resolution_notes AS "resolutionNotes",
              assigned_uid AS "assignedUid", row_version AS "rowVersion", created_at AS "createdAt"
       FROM taxguard_monitoring_items
       WHERE ${conds.join(' AND ')}
       ORDER BY escalation_level DESC, due_date ASC`,
      params,
    );
    return res.rows;
  }

  async recordTaxNotice(input: {
    tenantId: string;
    clientId: string;
    taxYear: number;
    jurisdiction: string;
    noticeCode: string;
    title: string;
    dueDate: string;
    statutoryDays?: number;
    amountDue?: number;
    actorUid: string;
    actorRole: string;
  }) {
    const itemId = newId('mon');
    const daysLeft = Math.ceil((Date.parse(input.dueDate) - Date.now()) / 86_400_000);
    const escalationLevel = daysLeft <= 7 ? 3 : daysLeft <= 15 ? 2 : daysLeft <= 30 ? 1 : 0;
    const status = escalationLevel >= 2 ? 'ESCALATED' : 'OPEN';

    return this.db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_monitoring_items (
           item_id, tenant_id, client_id, tax_year, item_type, jurisdiction, notice_code,
           title, due_date, statutory_days, amount_due, status, escalation_level, assigned_uid
         )
         VALUES ($1, $2, $3, $4, 'NOTICE', $5, $6, $7, $8, $9, $10, $11, $12,
           (SELECT assigned_accountant_uid FROM taxguard_clients WHERE tenant_id = $2 AND client_id = $3))`,
        [
          itemId,
          input.tenantId,
          input.clientId,
          input.taxYear,
          input.jurisdiction,
          input.noticeCode,
          input.title.trim(),
          input.dueDate,
          input.statutoryDays ?? 30,
          Number(input.amountDue || 0).toFixed(2),
          status,
          escalationLevel,
        ],
      );

      // Enqueue SLA escalation monitoring job
      await tx.query(
        `INSERT INTO taxguard_durable_jobs (job_id, tenant_id, job_type, client_id, payload, status, scheduled_for)
         VALUES ($1, $2, 'NOTICE_DEADLINE_MONITOR', $3, $4::jsonb, 'pending', NOW())`,
        [newId('job'), input.tenantId, input.clientId, JSON.stringify({ itemId, noticeCode: input.noticeCode, dueDate: input.dueDate })],
      );

      // Notification outbox entry
      await tx.query(
        `INSERT INTO taxguard_notifications (notification_id, tenant_id, client_id, category, kind, title, message, channel, outbox_status)
         VALUES ($1, $2, $3, 'IRS_NOTICE', 'WARNING', $4, $5, 'IN_APP', 'QUEUED')`,
        [
          newId('ntf'),
          input.tenantId,
          input.clientId,
          `${input.jurisdiction} Notice ${input.noticeCode} Logged`,
          `Notice "${input.title}" with statutory due date ${input.dueDate} requires review.`,
        ],
      );

      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'MONITORING',
        action: 'TAX_NOTICE_LOGGED',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        targetId: itemId,
        details: { jurisdiction: input.jurisdiction, noticeCode: input.noticeCode, dueDate: input.dueDate, escalationLevel },
      });

      return { itemId, status, escalationLevel, dueDate: input.dueDate };
    });
  }

  async resolveMonitoringItem(input: {
    tenantId: string;
    itemId: string;
    professionalUid: string | null;
    resolutionNotes: string;
    actorUid: string;
    actorRole: string;
  }) {
    if (!input.resolutionNotes || input.resolutionNotes.trim().length < 5) {
      throw Object.assign(new Error('Resolution notes (min 5 chars) are required.'), { code: 'REASON_REQUIRED', status: 400 });
    }
    return this.db.withTransaction(async (tx) => {
      const res = await tx.query(
        `UPDATE taxguard_monitoring_items
         SET status = 'RESOLVED', resolution_notes = $3, row_version = row_version + 1, updated_at = NOW()
         WHERE tenant_id = $1 AND item_id = $2 AND status <> 'RESOLVED' AND ${assignedClientFilter('client_id', 4)}
         RETURNING item_id AS "itemId", status, resolution_notes AS "resolutionNotes"`,
        [input.tenantId, input.itemId, input.resolutionNotes.trim(), input.professionalUid],
      );
      if (res.rows.length === 0) {
        throw Object.assign(new Error('Monitoring item not found.'), { code: 'ITEM_NOT_FOUND', status: 404 });
      }
      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'MONITORING',
        action: 'MONITORING_ITEM_RESOLVED',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        targetId: input.itemId,
        details: { resolutionNotes: input.resolutionNotes.trim() },
      });
      return res.rows[0];
    });
  }

  async acquireJobLease(tenantId: string, workerId: string, leaseSeconds = 120) {
    return this.db.withTransaction(async (tx) => {
      const candidate = await tx.query<{ job_id: string; job_type: string; client_id: string | null; payload: Record<string, unknown> }>(
        `SELECT job_id, job_type, client_id, payload
         FROM taxguard_durable_jobs
         WHERE tenant_id = $1
           AND (status = 'pending' OR (status = 'leased' AND lease_expires_at < NOW()))
           AND scheduled_for <= NOW()
         ORDER BY created_at ASC
         LIMIT 1
         FOR UPDATE`,
        [tenantId],
      );
      if (candidate.rows.length === 0) return null;
      const job = candidate.rows[0];
      await tx.query(
        `UPDATE taxguard_durable_jobs
         SET status = 'leased', lease_owner = $2, lease_expires_at = NOW() + make_interval(secs => $3),
             attempt_count = attempt_count + 1, updated_at = NOW()
         WHERE job_id = $1`,
        [job.job_id, workerId, leaseSeconds],
      );
      return job;
    });
  }

  async completeJob(tenantId: string, jobId: string) {
    await this.db.query(
      `UPDATE taxguard_durable_jobs SET status = 'completed', lease_owner = NULL, updated_at = NOW()
       WHERE tenant_id = $1 AND job_id = $2`,
      [tenantId, jobId],
    );
  }

  async offerOrConsentRenewal(input: {
    tenantId: string;
    clientId: string;
    priorTaxYear: number;
    targetTaxYear: number;
    feeQuote?: number;
    action: 'offer' | 'consent' | 'approve';
    actorUid: string;
    actorRole: string;
  }) {
    if (!Number.isInteger(input.priorTaxYear) || input.targetTaxYear !== input.priorTaxYear + 1 ||
        !['offer', 'consent', 'approve'].includes(input.action)) {
      throw Object.assign(new Error('Invalid renewal.'), { code: 'INVALID_RENEWAL', status: 400 });
    }
    if ((input.action === 'consent' && input.actorRole !== 'client') ||
        (input.action === 'offer' && !isStaffRole(input.actorRole)) ||
        (input.action === 'approve' && !isReviewerRole(input.actorRole))) {
      throw Object.assign(new Error('Renewal role required.'), { code: 'RENEWAL_FORBIDDEN', status: 403 });
    }
    return this.db.withTransaction(async (tx) => {
      if (input.action === 'offer') {
        const renewalId = newId('ren');
        const offer = await tx.query<{ renewal_id: string }>(
          `INSERT INTO taxguard_renewals (
             renewal_id, tenant_id, client_id, prior_tax_year, target_tax_year, prior_engagement_id, status, fee_quote
           )
           VALUES ($1, $2, $3, $4, $5, $6, 'OFFERED', $7)
           ON CONFLICT (tenant_id, client_id, target_tax_year)
           DO UPDATE SET fee_quote = $7, row_version = taxguard_renewals.row_version + 1
           WHERE taxguard_renewals.status = 'OFFERED' AND taxguard_renewals.prior_tax_year = $4
           RETURNING renewal_id`,
          [
            renewalId,
            input.tenantId,
            input.clientId,
            input.priorTaxYear,
            input.targetTaxYear,
            `eng_${input.priorTaxYear}_${input.clientId}`,
            Number(input.feeQuote ?? 650).toFixed(2),
          ],
        );
        if (!offer.rows.length) throw Object.assign(new Error('Renewal terms locked.'), { code: 'RENEWAL_LOCKED', status: 409 });
        return { renewalId: offer.rows[0].renewal_id, status: 'OFFERED', targetTaxYear: input.targetTaxYear };
      }

      if (input.action === 'consent') {
        const res = await tx.query<{ renewal_id: string; status: string }>(
          `UPDATE taxguard_renewals
           SET status = 'CLIENT_CONSENTED', client_consented_by = $4, client_consented_at = NOW(), row_version = row_version + 1
           WHERE tenant_id = $1 AND client_id = $2 AND target_tax_year = $3 AND prior_tax_year = $5 AND status = 'OFFERED'
           RETURNING renewal_id, status`,
          [input.tenantId, input.clientId, input.targetTaxYear, input.actorUid, input.priorTaxYear],
        );
        if (res.rows.length === 0) {
          throw Object.assign(new Error('Renewal offer not found for target tax year.'), { code: 'RENEWAL_NOT_FOUND', status: 404 });
        }
        await appendAuditLog(tx, {
          tenantId: input.tenantId,
          category: 'RENEWAL',
          action: 'RENEWAL_CLIENT_CONSENTED',
          actorUid: input.actorUid,
          actorRole: input.actorRole,
          clientId: input.clientId,
          targetId: res.rows[0].renewal_id,
          details: { targetTaxYear: input.targetTaxYear },
        });
        return res.rows[0];
      }

      // Approve & commission renewal
      const check = await tx.query<{ renewal_id: string; status: string }>(
        `SELECT renewal_id, status FROM taxguard_renewals
         WHERE tenant_id = $1 AND client_id = $2 AND target_tax_year = $3 AND prior_tax_year = $4 AND client_consented_by <> $5 FOR UPDATE`,
        [input.tenantId, input.clientId, input.targetTaxYear, input.priorTaxYear, input.actorUid],
      );
      if (check.rows.length === 0 || check.rows[0].status !== 'CLIENT_CONSENTED') {
        throw Object.assign(
          new Error('Taxpayer must provide explicit consent before the firm commissions the new tax year engagement.'),
          { code: 'CLIENT_CONSENT_REQUIRED', status: 409 },
        );
      }
      const newEngId = `eng_${input.targetTaxYear}_${input.clientId}`;
      await tx.query(
        `UPDATE taxguard_renewals
         SET status = 'COMMISSIONED', new_engagement_id = $4, approved_by = $5, approved_at = NOW(), row_version = row_version + 1
         WHERE renewal_id = $1 AND tenant_id = $2 AND client_id = $3`,
        [check.rows[0].renewal_id, input.tenantId, input.clientId, newEngId, input.actorUid],
      );
      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'RENEWAL',
        action: 'RENEWAL_COMMISSIONED',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        targetId: check.rows[0].renewal_id,
        details: { targetTaxYear: input.targetTaxYear, newEngId },
      });
      return { renewalId: check.rows[0].renewal_id, status: 'COMMISSIONED', newEngagementId: newEngId };
    });
  }

  /**
   * Atomic Annual Rollover Service:
   * - Runs entirely inside a single PostgreSQL ACID transaction
   * - Preserves prior-year records as immutable historical archives
   * - Enforces target tax-year uniqueness
   * - Carries over prior tax attributes, checklist expectations, and creates target tax year + engagement + workflow case
   * - Rolls back all changes cleanly if any invariant or injected failure occurs
   */
  async executeAnnualRollover(input: {
    tenantId: string;
    clientId: string;
    fromTaxYear: number;
    toTaxYear: number;
    actorUid: string;
    actorRole: string;
    simulateFailureForTest?: boolean;
  }) {
    if (input.toTaxYear <= input.fromTaxYear) {
      throw Object.assign(new Error('Target rollover year must be greater than source tax year.'), { code: 'INVALID_ROLLOVER_YEAR', status: 400 });
    }

    return this.db.withTransaction(async (tx) => {
      if (!isReviewerRole(input.actorRole)) {
        throw Object.assign(new Error('Rollover approval required.'), { code: 'ROLLOVER_FORBIDDEN', status: 403 });
      }
      const renewal = await tx.query(
        `SELECT renewal_id FROM taxguard_renewals WHERE tenant_id = $1 AND client_id = $2
         AND prior_tax_year = $3 AND target_tax_year = $4 AND status = 'COMMISSIONED'
         AND client_consented_at IS NOT NULL AND approved_at IS NOT NULL AND approved_by <> client_consented_by FOR UPDATE`,
        [input.tenantId, input.clientId, input.fromTaxYear, input.toTaxYear],
      );
      if (!renewal.rows.length) {
        throw Object.assign(new Error('Commissioned renewal required.'), { code: 'RENEWAL_REQUIRED', status: 409 });
      }
      // Check uniqueness
      const dupCheck = await tx.query<{ rollover_id: string }>(
        `SELECT rollover_id FROM taxguard_annual_rollovers
         WHERE tenant_id = $1 AND client_id = $2 AND from_tax_year = $3 AND to_tax_year = $4`,
        [input.tenantId, input.clientId, input.fromTaxYear, input.toTaxYear],
      );
      if (dupCheck.rows.length > 0) {
        throw Object.assign(new Error(`Rollover from ${input.fromTaxYear} to ${input.toTaxYear} already executed.`), { code: 'ROLLOVER_ALREADY_EXISTS', status: 409 });
      }

      // Verify prior-year case exists and preserve it
      const priorCase = await tx.query<{ case_id: string }>(
        `SELECT case_id FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 LIMIT 1`,
        [input.tenantId, input.clientId, input.fromTaxYear],
      );
      if (priorCase.rows.length === 0) {
        throw Object.assign(new Error(`No source tax year ${input.fromTaxYear} case found to roll over.`), { code: 'SOURCE_YEAR_MISSING', status: 404 });
      }

      // Mark prior tax year as ROLLED_OVER (preserving all documents, facts, calculations intact)
      await tx.query(
        `UPDATE taxguard_tax_years SET status = 'ROLLED_OVER', locked_at = COALESCE(locked_at, NOW())
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`,
        [input.tenantId, input.clientId, input.fromTaxYear],
      );

      const tyId = `ty_${input.toTaxYear}_${input.clientId}`;
      const engId = `eng_${input.toTaxYear}_${input.clientId}`;
      const caseId = `case_${input.toTaxYear}_${input.clientId}`;

      await tx.query(
        `INSERT INTO taxguard_tax_years (id, tenant_id, client_id, tax_year, status, rollover_from_year)
         VALUES ($1, $2, $3, $4, 'OPEN', $5)`,
        [tyId, input.tenantId, input.clientId, input.toTaxYear, input.fromTaxYear],
      );

      await tx.query(
        `INSERT INTO taxguard_engagements (engagement_id, tenant_id, client_id, tax_year, title, engagement_type, engagement_status)
         VALUES ($1, $2, $3, $4, $5, 'TAX_PREPARATION', 'active')`,
        [engId, input.tenantId, input.clientId, input.toTaxYear, `${input.toTaxYear} Tax Preparation & Advisory (Rolled Over from ${input.fromTaxYear})`],
      );

      await tx.query(
        `INSERT INTO taxguard_workflow_cases (
           case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, case_status,
           stage_statuses, preparer_uid, reviewer_uid
         )
         VALUES ($1, $2, $3, $4, $5, 1, 'ACTIVE', '{"1":"IN_PROGRESS"}'::jsonb, NULL, NULL)`,
        [caseId, input.tenantId, input.clientId, engId, input.toTaxYear],
      );

      // Carry forward document request checklist expectations into new year
      const priorReqs = await tx.query<{ title: string; category: string; required: boolean; instructions: string | null }>(
        `SELECT title, category, required, instructions FROM taxguard_document_requests
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3`,
        [input.tenantId, input.clientId, input.fromTaxYear],
      );

      for (const reqItem of priorReqs.rows) {
        await tx.query(
          `INSERT INTO taxguard_document_requests (
             request_id, tenant_id, client_id, engagement_id, tax_year, title, category, required, due_date, instructions, status
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'OPEN')`,
          [
            newId('req'),
            input.tenantId,
            input.clientId,
            engId,
            input.toTaxYear,
            reqItem.title.replace(String(input.fromTaxYear), String(input.toTaxYear)),
            reqItem.category,
            reqItem.required,
            `${input.toTaxYear + 1}-03-15`,
            reqItem.instructions || `Carried forward from Tax Year ${input.fromTaxYear}.`,
          ],
        );
      }

      if (input.simulateFailureForTest) {
        throw Object.assign(new Error('Injected transactional failure to verify atomic rollback.'), { code: 'ROLLOVER_SIMULATED_FAILURE', status: 500 });
      }

      // No amounts become current-year authority without separate professional review.
      const carryovers: unknown[] = [];

      const rolloverId = newId('roll');
      const checksum = sha256Hex(`${rolloverId}:${input.clientId}:${input.fromTaxYear}:${input.toTaxYear}`);

      await tx.query(
        `INSERT INTO taxguard_annual_rollovers (
           rollover_id, tenant_id, client_id, from_tax_year, to_tax_year, carryovers_json,
           fixed_assets_json, carryover_checklist_count, status, executed_by, checksum
         )
         VALUES ($1, $2, $3, $4, $5, $6::jsonb, '[]'::jsonb, $7, 'COMPLETED', $8, $9)`,
        [
          rolloverId,
          input.tenantId,
          input.clientId,
          input.fromTaxYear,
          input.toTaxYear,
          JSON.stringify(carryovers),
          priorReqs.rows.length,
          input.actorUid,
          checksum,
        ],
      );

      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'ROLLOVER',
        action: 'ANNUAL_ROLLOVER_COMPLETED',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: input.clientId,
        targetId: rolloverId,
        details: { fromTaxYear: input.fromTaxYear, toTaxYear: input.toTaxYear, checklistCarried: priorReqs.rows.length, checksum },
      });

      return {
        rolloverId,
        fromTaxYear: input.fromTaxYear,
        toTaxYear: input.toTaxYear,
        newEngagementId: engId,
        newCaseId: caseId,
        carryoverChecklistCount: priorReqs.rows.length,
        carryovers,
        checksum,
        status: 'COMPLETED',
      };
    });
  }
}
