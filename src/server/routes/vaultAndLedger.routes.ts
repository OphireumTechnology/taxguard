/**
 * TaxGuard AI — Operational Backend: Document Vault (Module 9),
 * Double-Entry Bookkeeping Ledger (Module 10), Book-to-Tax M-1/M-3 (Module 11),
 * and Deterministic Tax Engine (Module 12)
 */

import crypto from 'crypto';
import { Router, type Request, type Response } from 'express';
import type { TaxGuardDatabase } from '../db/database';
import { recordAuditEvent, recordAiSecurityEvent } from '../db/database';
import {
  CLIENT_AND_STAFF_ROLES,
  REVIEWER_ROLES,
  requireRoles,
  STAFF_WORKFORCE_ROLES,
} from '../middleware/auth';

const STANDARD_DEDUCTION_2025_CENTS: Record<string, number> = {
  SINGLE: 1_500_000,
  MARRIED_FILING_JOINTLY: 3_000_000,
  MARRIED_FILING_SEPARATELY: 1_500_000,
  HEAD_OF_HOUSEHOLD: 2_250_000,
};

function computeFederalIndividualTaxCents(taxableCents: number, filingStatus: string): number {
  if (taxableCents <= 0) return 0;
  const isMfj = filingStatus === 'MARRIED_FILING_JOINTLY';
  const brackets: Array<[number, number]> = isMfj
    ? [
        [2_385_000, 0.10],
        [9_695_000, 0.12],
        [20_670_000, 0.22],
        [39_460_000, 0.24],
        [50_105_000, 0.32],
        [75_160_000, 0.35],
        [Number.MAX_SAFE_INTEGER, 0.37],
      ]
    : [
        [1_192_500, 0.10],
        [4_847_500, 0.12],
        [10_335_000, 0.22],
        [19_730_000, 0.24],
        [25_052_500, 0.32],
        [62_635_000, 0.35],
        [Number.MAX_SAFE_INTEGER, 0.37],
      ];

  let tax = 0;
  let prev = 0;
  for (const [cap, rate] of brackets) {
    if (taxableCents <= prev) break;
    const slice = Math.min(taxableCents, cap) - prev;
    tax += Math.round(slice * rate);
    prev = cap;
  }
  return tax;
}

export function createVaultAndLedgerRouter(db: TaxGuardDatabase): Router {
  const router = Router();

  // ======================== MODULE 9: DOCUMENT VAULT ========================
  router.get(
    '/vault/documents',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'VAULT_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = req.query.clientId ? String(req.query.clientId) : null;
      const isClient = actor.role === 'client' || actor.role === 'taxpayer';
      const rows = isClient
        ? await db.query(
            `SELECT * FROM taxguard_documents
             WHERE tenant_id = $1 AND uploaded_by = $2 AND confidentiality <> 'STAFF_WORKPAPER'
             ORDER BY created_at DESC LIMIT 100`,
            [actor.tenantId, actor.userId]
          )
        : clientId
          ? await db.query(
              `SELECT * FROM taxguard_documents WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC LIMIT 100`,
              [actor.tenantId, clientId]
            )
          : await db.query(
              `SELECT * FROM taxguard_documents WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
              [actor.tenantId]
            );
      res.json({ documents: rows.rows });
    }
  );

  router.post(
    '/vault/documents',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'VAULT_UPLOAD_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || actor.userId).trim();
      const fileName = String(body.fileName || '').trim();
      const category = String(body.category || 'GENERAL').trim();
      const taxYear = Number(body.taxYear || 2025);
      const sizeBytes = Number(body.sizeBytes || 0);
      const sha256 = String(
        body.sha256 ||
          crypto
            .createHash('sha256')
            .update(`${clientId}:${taxYear}:${fileName}:${sizeBytes}:${JSON.stringify(body.extractedFields || {})}`)
            .digest('hex')
      ).toLowerCase();

      if (!fileName || !/^[a-f0-9]{64}$/.test(sha256)) {
        res.status(400).json({ code: 'INVALID_DOCUMENT_PAYLOAD', error: 'fileName and valid 64-char sha256 are required.' });
        return;
      }

      const scanStatus =
        body.scanStatus === 'CLEAN' && STAFF_WORKFORCE_ROLES.has(actor.role)
          ? 'CLEAN'
          : body.scanStatus === 'QUARANTINED'
            ? 'QUARANTINED'
            : 'PENDING_SCAN';
      const documentId = `doc_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_documents (
            document_id, tenant_id, client_id, case_id, requirement_id, tax_year, file_name, category,
            mime_type, size_bytes, sha256, confidentiality, scan_status, extracted_fields, uploaded_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14::jsonb,$15)`,
          [
            documentId,
            actor.tenantId,
            clientId,
            body.caseId || null,
            body.requirementId || null,
            taxYear,
            fileName,
            category,
            String(body.mimeType || 'application/pdf'),
            Math.max(0, sizeBytes),
            sha256,
            String(body.confidentiality || 'CLIENT_CONFIDENTIAL'),
            scanStatus,
            JSON.stringify(body.extractedFields || {}),
            actor.userId,
          ]
        );
        if (body.requirementId) {
          await tx.query(
            `UPDATE taxguard_document_requirements SET status = 'UPLOADED', updated_at = NOW()
             WHERE requirement_id = $1 AND tenant_id = $2`,
            [String(body.requirementId), actor.tenantId]
          );
        }
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'VAULT_DOCUMENT_REGISTERED',
          resourceType: 'document',
          resourceId: documentId,
          outcome: 'SUCCESS',
          details: { fileName, category, sha256, scanStatus },
        });
      });

      res.status(201).json({ documentId, fileName, category, sha256, scanStatus, reviewStatus: 'UPLOADED' });
    }
  );

  router.post(
    '/vault/documents/:documentId/review',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'VAULT_REVIEW_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const reviewStatus = String(req.body?.reviewStatus || 'VERIFIED').toUpperCase();
      const scanStatus = req.body?.scanStatus ? String(req.body.scanStatus).toUpperCase() : null;
      const notes = req.body?.notes ? String(req.body.notes) : null;

      const updated = await db.query(
        `UPDATE taxguard_documents
         SET review_status = $1,
             scan_status = COALESCE($2, scan_status),
             reviewed_by = $3,
             review_notes = COALESCE($4, review_notes),
             updated_at = NOW()
         WHERE tenant_id = $5 AND document_id = $6
         RETURNING *`,
        [reviewStatus, scanStatus, actor.userId, notes, actor.tenantId, req.params.documentId]
      );
      if (!updated.rows[0]) {
        res.status(404).json({ code: 'DOCUMENT_NOT_FOUND', error: 'Document not found.' });
        return;
      }
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'VAULT_DOCUMENT_REVIEWED',
        resourceType: 'document',
        resourceId: String(req.params.documentId),
        outcome: 'SUCCESS',
        details: { reviewStatus, scanStatus },
      });
      res.json({ document: updated.rows[0] });
    }
  );

  router.get(
    '/vault/documents/:documentId/signed-url',
    requireRoles(db, CLIENT_AND_STAFF_ROLES, 'VAULT_SIGNED_URL_DENIED'),
    (_req: Request, res: Response) => {
      if (!process.env.SUPABASE_URL || !process.env.SUPABASE_SERVICE_ROLE_KEY) {
        res.status(503).json({
          code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
          error: 'Private object-storage signed URLs require configured Supabase Storage credentials.',
        });
        return;
      }
      res.status(503).json({
        code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
        error: 'Object storage bucket commissioning is required before emitting signed download URLs.',
      });
    }
  );

  // ======================== MODULE 10: BOOKKEEPING LEDGER ========================
  router.get(
    '/ledger/accounts',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'LEDGER_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = String(req.query.clientId || '');
      const rows = clientId
        ? await db.query(
            `SELECT * FROM taxguard_ledger_accounts WHERE tenant_id = $1 AND client_id = $2 ORDER BY account_number ASC`,
            [actor.tenantId, clientId]
          )
        : await db.query(
            `SELECT * FROM taxguard_ledger_accounts WHERE tenant_id = $1 ORDER BY account_number ASC LIMIT 200`,
            [actor.tenantId]
          );
      res.json({ accounts: rows.rows });
    }
  );

  router.post(
    '/ledger/accounts',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'LEDGER_ACCOUNT_CREATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || '').trim();
      const accountNumber = String(body.accountNumber || '').trim();
      const accountName = String(body.accountName || '').trim();
      const accountType = String(body.accountType || 'EXPENSE').toUpperCase();
      if (!clientId || !accountNumber || !accountName) {
        res.status(400).json({ code: 'INVALID_ACCOUNT', error: 'clientId, accountNumber, and accountName are required.' });
        return;
      }
      const accountId = `acc_${crypto.randomUUID()}`;
      await db.query(
        `INSERT INTO taxguard_ledger_accounts (account_id, tenant_id, client_id, account_number, account_name, account_type, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [accountId, actor.tenantId, clientId, accountNumber, accountName, accountType, actor.userId]
      );
      res.status(201).json({ accountId, clientId, accountNumber, accountName, accountType });
    }
  );

  router.post(
    '/ledger/periods',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'LEDGER_PERIOD_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const periodId = `per_${crypto.randomUUID()}`;
      await db.query(
        `INSERT INTO taxguard_ledger_periods (period_id, tenant_id, client_id, tax_year, period_name, start_date, end_date, created_by)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)`,
        [
          periodId,
          actor.tenantId,
          String(body.clientId || ''),
          Number(body.taxYear || 2025),
          String(body.periodName || 'FY2025'),
          String(body.startDate || '2025-01-01'),
          String(body.endDate || '2025-12-31'),
          actor.userId,
        ]
      );
      res.status(201).json({ periodId, status: 'OPEN' });
    }
  );

  router.post(
    '/ledger/periods/:periodId/close',
    requireRoles(db, REVIEWER_ROLES, 'LEDGER_PERIOD_CLOSE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const closeType =
        req.body?.hardClose === true || String(req.body?.status || '').toUpperCase() === 'HARD_CLOSED'
          ? 'HARD_CLOSED'
          : 'SOFT_CLOSED';
      const pending = await db.query(
        `SELECT COUNT(*)::int AS cnt FROM taxguard_ledger_entries
         WHERE tenant_id = $1 AND period_id = $2 AND status = 'PREPARED'`,
        [actor.tenantId, req.params.periodId]
      );
      if (Number(pending.rows[0]?.cnt ?? 0) > 0) {
        res.status(409).json({
          code: 'UNPOSTED_ENTRIES_EXIST',
          error: 'Cannot close ledger period while PREPARED journal entries remain unreviewed.',
        });
        return;
      }
      await db.query(
        `UPDATE taxguard_ledger_periods SET status = $1, closed_by = $2, closed_at = NOW()
         WHERE tenant_id = $3 AND period_id = $4`,
        [closeType, actor.userId, actor.tenantId, req.params.periodId]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'LEDGER_PERIOD_CLOSED',
        resourceType: 'ledger_period',
        resourceId: String(req.params.periodId),
        outcome: 'SUCCESS',
        details: { closeType },
      });
      res.json({ periodId: req.params.periodId, status: closeType });
    }
  );

  // Create double-entry journal entry (strict integer-cent balance + period lock check + idempotency)
  router.post(
    '/ledger/entries',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'LEDGER_ENTRY_CREATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const clientId = String(body.clientId || '').trim();
      const taxYear = Number(body.taxYear || 2025);
      const postingDate = String(body.postingDate || `${taxYear}-12-31`);
      const description = String(body.description || '').trim();
      const periodId = body.periodId ? String(body.periodId) : null;
      const idempotencyKey = String(req.header('Idempotency-Key') || body.idempotencyKey || `je_${crypto.randomUUID()}`);
      const lines = Array.isArray(body.lines) ? body.lines : [];

      if (!clientId || !description || lines.length < 2) {
        res.status(400).json({ code: 'INVALID_JOURNAL_ENTRY', error: 'clientId, description, and at least 2 lines are required.' });
        return;
      }

      let totalDebit = 0;
      let totalCredit = 0;
      for (const l of lines) {
        const d = Math.trunc(Number(l.debitCents || 0));
        const c = Math.trunc(Number(l.creditCents || 0));
        if (d < 0 || c < 0 || (d > 0 && c > 0) || (d === 0 && c === 0)) {
          res.status(400).json({ code: 'INVALID_JOURNAL_LINE', error: 'Each journal line must have either positive debitCents or creditCents.' });
          return;
        }
        totalDebit += d;
        totalCredit += c;
      }
      if (totalDebit !== totalCredit || totalDebit <= 0) {
        res.status(400).json({
          code: 'UNBALANCED_JOURNAL_ENTRY',
          error: `Journal entry is unbalanced: debits (${totalDebit}) != credits (${totalCredit}).`,
        });
        return;
      }

      // Check idempotency replay
      const existing = await db.query(
        `SELECT entry_id, status, total_cents FROM taxguard_ledger_entries
         WHERE tenant_id = $1 AND client_id = $2 AND idempotency_key = $3`,
        [actor.tenantId, clientId, idempotencyKey]
      );
      if (existing.rows[0]) {
        res.status(200).json({ entryId: existing.rows[0].entry_id, status: existing.rows[0].status, totalCents: Number(existing.rows[0].total_cents), replayed: true });
        return;
      }

      // Check period lock
      if (periodId) {
        const pRes = await db.query(
          `SELECT status FROM taxguard_ledger_periods WHERE tenant_id = $1 AND client_id = $2 AND period_id = $3`,
          [actor.tenantId, clientId, periodId]
        );
        if (pRes.rows[0]?.status === 'HARD_CLOSED') {
          res.status(409).json({ code: 'LEDGER_PERIOD_HARD_CLOSED', error: 'Cannot record entries in a HARD_CLOSED period.' });
          return;
        }
      }

      const entryId = `je_${crypto.randomUUID()}`;
      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_ledger_entries (
            entry_id, tenant_id, client_id, tax_year, period_id, posting_date, description, source, status, total_cents, creator_uid, idempotency_key
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'PREPARED',$9,$10,$11)`,
          [entryId, actor.tenantId, clientId, taxYear, periodId, postingDate, description, String(body.source || 'MANUAL'), totalDebit, actor.userId, idempotencyKey]
        );
        for (const l of lines) {
          await tx.query(
            `INSERT INTO taxguard_ledger_lines (line_id, entry_id, tenant_id, client_id, account_id, debit_cents, credit_cents, memo)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [`jel_${crypto.randomUUID()}`, entryId, actor.tenantId, clientId, String(l.accountId), Math.trunc(Number(l.debitCents || 0)), Math.trunc(Number(l.creditCents || 0)), l.memo ? String(l.memo) : null]
          );
        }
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'LEDGER_ENTRY_PREPARED',
          resourceType: 'ledger_entry',
          resourceId: entryId,
          outcome: 'SUCCESS',
          details: { clientId, totalCents: totalDebit, lineCount: lines.length },
        });
      });

      res.status(201).json({ entryId, status: 'PREPARED', totalCents: totalDebit });
    }
  );

  // Post journal entry (independent reviewer required!)
  router.post(
    '/ledger/entries/:entryId/post',
    requireRoles(db, REVIEWER_ROLES, 'LEDGER_POST_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rowRes = await db.query(
        `SELECT entry_id, creator_uid, status, total_cents FROM taxguard_ledger_entries
         WHERE tenant_id = $1 AND entry_id = $2`,
        [actor.tenantId, req.params.entryId]
      );
      const entry = rowRes.rows[0];
      if (!entry) {
        res.status(404).json({ code: 'LEDGER_ENTRY_NOT_FOUND', error: 'Journal entry not found.' });
        return;
      }
      if (entry.creator_uid === actor.userId) {
        await recordAiSecurityEvent(db, {
          tenantId: actor.tenantId,
          eventType: 'HUMAN_APPROVAL_VIOLATION',
          severity: 'HIGH',
          actorUid: actor.userId,
          details: { entryId: entry.entry_id, reason: 'LEDGER_SELF_POST_BLOCKED' },
        });
        res.status(403).json({
          code: 'MAKER_CHECKER_VIOLATION',
          error: 'Journal entries must be posted by an independent reviewer distinct from the creator.',
        });
        return;
      }

      await db.withTransaction(async (tx) => {
        await tx.query(
          `UPDATE taxguard_ledger_entries SET status = 'POSTED', reviewer_uid = $1, posted_at = NOW()
           WHERE tenant_id = $2 AND entry_id = $3`,
          [actor.userId, actor.tenantId, entry.entry_id]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'LEDGER_ENTRY_POSTED',
          resourceType: 'ledger_entry',
          resourceId: String(entry.entry_id),
          outcome: 'SUCCESS',
        });
      });

      res.json({ entryId: entry.entry_id, status: 'POSTED', postedBy: actor.userId });
    }
  );

  router.get(
    '/ledger/trial-balance',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'LEDGER_TB_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const clientId = String(req.query.clientId || '');
      const taxYear = Number(req.query.taxYear || 2025);
      const rows = await db.query(
        `SELECT a.account_id, a.account_number, a.account_name, a.account_type,
                COALESCE(SUM(l.debit_cents), 0)::bigint AS debit_cents,
                COALESCE(SUM(l.credit_cents), 0)::bigint AS credit_cents
         FROM taxguard_ledger_accounts a
         LEFT JOIN taxguard_ledger_lines l ON l.account_id = a.account_id AND l.tenant_id = a.tenant_id
         LEFT JOIN taxguard_ledger_entries e ON e.entry_id = l.entry_id AND e.status = 'POSTED' AND e.tax_year = $3
         WHERE a.tenant_id = $1 AND a.client_id = $2
         GROUP BY a.account_id, a.account_number, a.account_name, a.account_type
         ORDER BY a.account_number ASC`,
        [actor.tenantId, clientId, taxYear]
      );
      const totalDebitCents = rows.rows.reduce((s, r) => s + Number(r.debit_cents || 0), 0);
      const totalCreditCents = rows.rows.reduce((s, r) => s + Number(r.credit_cents || 0), 0);
      res.json({
        clientId,
        taxYear,
        balanced: totalDebitCents === totalCreditCents,
        totalDebitCents,
        totalCreditCents,
        accounts: rows.rows,
      });
    }
  );

  // Reverse a POSTED immutable journal entry via a new balanced reversing entry
  router.post(
    '/ledger/entries/:entryId/reverse',
    requireRoles(db, REVIEWER_ROLES, 'LEDGER_REVERSE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const reason = String(req.body?.reason || '').trim();
      if (!reason) {
        res.status(400).json({ code: 'REVERSAL_REASON_REQUIRED', error: 'A reversal rationale is required.' });
        return;
      }
      const entryRes = await db.query(
        `SELECT * FROM taxguard_ledger_entries WHERE tenant_id = $1 AND entry_id = $2`,
        [actor.tenantId, req.params.entryId]
      );
      const original = entryRes.rows[0];
      if (!original) {
        res.status(404).json({ code: 'LEDGER_ENTRY_NOT_FOUND', error: 'Journal entry not found.' });
        return;
      }
      if (original.status !== 'POSTED') {
        res.status(409).json({ code: 'ENTRY_NOT_POSTED', error: 'Only POSTED entries require a reversing entry.' });
        return;
      }
      const linesRes = await db.query(
        `SELECT account_id, debit_cents, credit_cents, memo FROM taxguard_ledger_lines WHERE tenant_id = $1 AND entry_id = $2`,
        [actor.tenantId, original.entry_id]
      );
      const reversalEntryId = `je_rev_${crypto.randomUUID()}`;
      const defaultPostingDate =
        original.posting_date instanceof Date
          ? original.posting_date.toISOString().slice(0, 10)
          : String(original.posting_date).slice(0, 10);
      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_ledger_entries (
            entry_id, tenant_id, client_id, tax_year, period_id, posting_date, description, source, status, total_cents, creator_uid, idempotency_key
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,'ADJUSTING','PREPARED',$8,$9,$10)`,
          [
            reversalEntryId,
            actor.tenantId,
            original.client_id,
            original.tax_year,
            original.period_id,
            String(req.body?.postingDate || defaultPostingDate),
            `REVERSAL of ${original.entry_id}: ${reason}`,
            Number(original.total_cents),
            actor.userId,
            `rev_${original.entry_id}_${crypto.randomUUID()}`,
          ]
        );
        for (const l of linesRes.rows) {
          await tx.query(
            `INSERT INTO taxguard_ledger_lines (line_id, entry_id, tenant_id, client_id, account_id, debit_cents, credit_cents, memo)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8)`,
            [
              `jel_${crypto.randomUUID()}`,
              reversalEntryId,
              actor.tenantId,
              original.client_id,
              l.account_id,
              Number(l.credit_cents),
              Number(l.debit_cents),
              `Reversal: ${l.memo || original.description}`,
            ]
          );
        }
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'LEDGER_REVERSAL_PREPARED',
          resourceType: 'ledger_entry',
          resourceId: reversalEntryId,
          outcome: 'SUCCESS',
          details: { reversedEntryId: original.entry_id, reason },
        });
      });
      res.status(201).json({
        reversalEntryId,
        reversedEntryId: original.entry_id,
        status: 'PREPARED',
        totalCents: Number(original.total_cents),
      });
    }
  );

  // ======================== PHASE 07: EXTERNAL ACCOUNTING WRITE AUTHORIZATION & RECEIPTS ========================
  router.post(
    '/ledger/external-sync/authorize',
    requireRoles(db, REVIEWER_ROLES, 'EXTERNAL_SYNC_AUTH_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const entryId = String(body.entryId || '').trim();
      const provider = String(body.provider || 'QUICKBOOKS').toUpperCase();
      const idempotencyKey = String(req.header('Idempotency-Key') || body.idempotencyKey || '').trim();
      const expectedEvidenceSha256 = String(body.evidenceSha256 || '').trim().toLowerCase();

      if (!entryId || !idempotencyKey || !['QUICKBOOKS', 'XERO', 'GENERIC_ERP'].includes(provider)) {
        res.status(400).json({
          code: 'INVALID_SYNC_AUTHORIZATION',
          error: 'entryId, valid provider (QUICKBOOKS|XERO|GENERIC_ERP), and Idempotency-Key are required.',
        });
        return;
      }

      // Tenant-scoped idempotency replay check
      const existing = await db.query(
        `SELECT * FROM taxguard_accounting_sync_receipts WHERE tenant_id = $1 AND idempotency_key = $2 LIMIT 1`,
        [actor.tenantId, idempotencyKey]
      );
      if (existing.rows[0]) {
        res.status(200).json({ receipt: existing.rows[0], replayed: true });
        return;
      }

      const entryRes = await db.query(
        `SELECT * FROM taxguard_ledger_entries WHERE tenant_id = $1 AND entry_id = $2 LIMIT 1`,
        [actor.tenantId, entryId]
      );
      const entry = entryRes.rows[0];
      if (!entry) {
        res.status(404).json({ code: 'LEDGER_ENTRY_NOT_FOUND', error: 'Ledger entry not found in tenant scope.' });
        return;
      }
      if (entry.status !== 'POSTED') {
        res.status(409).json({
          code: 'ENTRY_MUST_BE_POSTED',
          error: 'Only POSTED ledger entries may be authorized for external accounting synchronization.',
        });
        return;
      }
      if (entry.creator_uid === actor.userId) {
        await recordAiSecurityEvent(db, {
          tenantId: actor.tenantId,
          eventType: 'HUMAN_APPROVAL_VIOLATION',
          severity: 'HIGH',
          actorUid: actor.userId,
          details: { entryId, reason: 'EXTERNAL_SYNC_SELF_APPROVAL_BLOCKED' },
        });
        res.status(403).json({
          code: 'MAKER_CHECKER_VIOLATION',
          error: 'External accounting write authorization must be granted by an independent reviewer distinct from the journal creator.',
        });
        return;
      }

      const linesRes = await db.query(
        `SELECT account_id, debit_cents, credit_cents FROM taxguard_ledger_lines
         WHERE tenant_id = $1 AND entry_id = $2 ORDER BY line_id ASC`,
        [actor.tenantId, entryId]
      );
      const computedEvidenceSha256 = crypto
        .createHash('sha256')
        .update(
          JSON.stringify({
            tenantId: actor.tenantId,
            clientId: entry.client_id,
            entryId: entry.entry_id,
            totalCents: Number(entry.total_cents),
            lines: linesRes.rows,
          })
        )
        .digest('hex');

      if (expectedEvidenceSha256 && expectedEvidenceSha256 !== computedEvidenceSha256) {
        res.status(409).json({
          code: 'EVIDENCE_FINGERPRINT_MISMATCH',
          error: 'Provided evidenceSha256 does not match the immutable posted journal payload.',
        });
        return;
      }

      const receiptId = `sync_${crypto.randomUUID()}`;
      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_accounting_sync_receipts (
            receipt_id, tenant_id, client_id, entry_id, provider, idempotency_key,
            evidence_sha256, prepared_by, authorized_by, authorized_role, status
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,'AUTHORIZED')`,
          [
            receiptId,
            actor.tenantId,
            entry.client_id,
            entry.entry_id,
            provider,
            idempotencyKey,
            computedEvidenceSha256,
            entry.creator_uid,
            actor.userId,
            actor.role,
          ]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'EXTERNAL_ACCOUNTING_SYNC_AUTHORIZED',
          resourceType: 'accounting_sync_receipt',
          resourceId: receiptId,
          outcome: 'SUCCESS',
          details: { entryId, provider, idempotencyKey, evidenceSha256: computedEvidenceSha256 },
        });
      });

      res.status(201).json({
        receiptId,
        entryId,
        provider,
        idempotencyKey,
        evidenceSha256: computedEvidenceSha256,
        status: 'AUTHORIZED',
      });
    }
  );

  // Dispatch external accounting write — blocks ambiguous/confirmed retries & keeps live external writes disabled (503)
  router.post(
    '/ledger/external-sync/:receiptId/dispatch',
    requireRoles(db, REVIEWER_ROLES, 'EXTERNAL_SYNC_DISPATCH_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const recRes = await db.query(
        `SELECT * FROM taxguard_accounting_sync_receipts WHERE tenant_id = $1 AND receipt_id = $2 LIMIT 1`,
        [actor.tenantId, req.params.receiptId]
      );
      const receipt = recRes.rows[0];
      if (!receipt) {
        res.status(404).json({ code: 'SYNC_RECEIPT_NOT_FOUND', error: 'Accounting sync authorization receipt not found.' });
        return;
      }

      if (receipt.status === 'CONFIRMED') {
        res.status(409).json({
          code: 'DUPLICATE_EXTERNAL_WRITE_BLOCKED',
          error: 'This external accounting write is already confirmed with a durable provider receipt.',
          providerReceiptId: receipt.provider_receipt_id,
        });
        return;
      }

      if (receipt.status === 'PENDING_UNKNOWN' || receipt.ambiguous_outcome_locked) {
        res.status(409).json({
          code: 'AMBIGUOUS_OUTCOME_RECONCILIATION_REQUIRED',
          error: 'Previous provider outcome is ambiguous. Blind retry is locked until manual provider receipt reconciliation completes.',
        });
        return;
      }

      // Simulate safe ambiguous-outcome locking when explicitly exercised in non-prod tests
      if (process.env.NODE_ENV !== 'production' && req.body?.simulateAmbiguousTimeout === true) {
        await db.query(
          `UPDATE taxguard_accounting_sync_receipts
           SET status = 'PENDING_UNKNOWN', ambiguous_outcome_locked = TRUE, attempt_count = attempt_count + 1,
               last_error = 'PROVIDER_TIMEOUT_OUTCOME_UNKNOWN', updated_at = NOW()
           WHERE receipt_id = $1`,
          [receipt.receipt_id]
        );
        await recordAuditEvent(db, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'EXTERNAL_ACCOUNTING_SYNC_AMBIGUOUS_LOCKED',
          resourceType: 'accounting_sync_receipt',
          resourceId: String(receipt.receipt_id),
          outcome: 'FAILED',
          details: { provider: receipt.provider, idempotencyKey: receipt.idempotency_key },
        });
        res.status(504).json({
          code: 'PROVIDER_OUTCOME_AMBIGUOUS',
          status: 'PENDING_UNKNOWN',
          ambiguousOutcomeLocked: true,
          error: 'Provider timeout left outcome ambiguous; blind retries are now locked pending reconciliation.',
        });
        return;
      }

      // Live external accounting writes remain permanently disabled until separate provider commissioning
      await db.query(
        `UPDATE taxguard_accounting_sync_receipts
         SET status = 'DISPATCH_BLOCKED_PROVIDER_UNCONFIGURED', attempt_count = attempt_count + 1,
             last_error = 'EXTERNAL_PROVIDER_UNCONFIGURED', updated_at = NOW()
         WHERE receipt_id = $1`,
        [receipt.receipt_id]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'EXTERNAL_ACCOUNTING_SYNC_BLOCKED',
        resourceType: 'accounting_sync_receipt',
        resourceId: String(receipt.receipt_id),
        outcome: 'DENIED',
        details: { provider: receipt.provider, reason: 'EXTERNAL_PROVIDER_UNCONFIGURED' },
      });

      res.status(503).json({
        code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
        receiptId: receipt.receipt_id,
        status: 'DISPATCH_BLOCKED_PROVIDER_UNCONFIGURED',
        error: 'Live external accounting provider writes are disabled pending separate OAuth commissioning and owner sign-off.',
      });
    }
  );

  // Reconcile an ambiguous PENDING_UNKNOWN external sync outcome with verified provider status
  router.post(
    '/ledger/external-sync/:receiptId/reconcile-ambiguous',
    requireRoles(db, REVIEWER_ROLES, 'EXTERNAL_SYNC_RECONCILE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const resolution = String(req.body?.resolution || '').toUpperCase();
      const providerReceiptId = req.body?.providerReceiptId ? String(req.body.providerReceiptId).trim() : null;
      const notes = String(req.body?.notes || '').trim();

      if (!['CONFIRMED', 'RECONCILED_FAILED'].includes(resolution) || !notes) {
        res.status(400).json({
          code: 'INVALID_RECONCILIATION',
          error: 'resolution (CONFIRMED|RECONCILED_FAILED) and reconciliation notes are required.',
        });
        return;
      }
      if (resolution === 'CONFIRMED' && !providerReceiptId) {
        res.status(400).json({
          code: 'PROVIDER_RECEIPT_REQUIRED',
          error: 'providerReceiptId is required to mark an ambiguous write as CONFIRMED.',
        });
        return;
      }

      const updated = await db.query(
        `UPDATE taxguard_accounting_sync_receipts
         SET status = $1,
             provider_receipt_id = COALESCE($2, provider_receipt_id),
             ambiguous_outcome_locked = FALSE,
             reconciled_by = $3,
             reconciliation_notes = $4,
             updated_at = NOW()
         WHERE tenant_id = $5 AND receipt_id = $6 AND status = 'PENDING_UNKNOWN'
         RETURNING *`,
        [resolution, providerReceiptId, actor.userId, notes, actor.tenantId, req.params.receiptId]
      );
      if (!updated.rows[0]) {
        res.status(404).json({ code: 'AMBIGUOUS_RECEIPT_NOT_FOUND', error: 'No PENDING_UNKNOWN receipt matched.' });
        return;
      }

      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'EXTERNAL_ACCOUNTING_SYNC_RECONCILED',
        resourceType: 'accounting_sync_receipt',
        resourceId: String(req.params.receiptId),
        outcome: 'SUCCESS',
        details: { resolution, providerReceiptId, notes },
      });

      res.json({ receipt: updated.rows[0] });
    }
  );

  router.get(
    '/ledger/external-sync/receipts',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'EXTERNAL_SYNC_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_accounting_sync_receipts WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT 100`,
        [actor.tenantId]
      );
      res.json({ receipts: rows.rows });
    }
  );

  // ======================== MODULE 11: BOOK-TO-TAX (M-1 / M-3) ========================
  router.get(
    '/book-to-tax',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'BTT_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const caseId = String(req.query.caseId || '');
      const rows = await db.query(
        `SELECT * FROM taxguard_book_to_tax_items WHERE tenant_id = $1 AND ($2 = '' OR case_id = $2) ORDER BY created_at DESC`,
        [actor.tenantId, caseId]
      );
      const totalAdjustmentCents = rows.rows.reduce((s, r) => s + Number(r.adjustment_cents || 0), 0);
      res.json({ items: rows.rows, totalAdjustmentCents });
    }
  );

  router.post(
    '/book-to-tax',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'BTT_CREATE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const itemId = `btt_${crypto.randomUUID()}`;
      const bookCents = Math.trunc(Number(body.bookCents || 0));
      const taxCents = Math.trunc(Number(body.taxCents || 0));
      const adjustmentCents = taxCents - bookCents;
      await db.query(
        `INSERT INTO taxguard_book_to_tax_items (
          item_id, tenant_id, case_id, client_id, tax_year, schedule, difference_type, description,
          book_cents, tax_cents, adjustment_cents, created_by
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)`,
        [
          itemId,
          actor.tenantId,
          String(body.caseId || ''),
          String(body.clientId || ''),
          Number(body.taxYear || 2025),
          body.schedule === 'M-3' ? 'M-3' : 'M-1',
          body.differenceType === 'TEMPORARY' ? 'TEMPORARY' : 'PERMANENT',
          String(body.description || 'Schedule M-1 Adjustment'),
          bookCents,
          taxCents,
          adjustmentCents,
          actor.userId,
        ]
      );
      res.status(201).json({ itemId, bookCents, taxCents, adjustmentCents, status: 'PROPOSED' });
    }
  );

  router.post(
    '/book-to-tax/:itemId/approve',
    requireRoles(db, REVIEWER_ROLES, 'BTT_APPROVE_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const resRow = await db.query(
        `SELECT item_id, created_by FROM taxguard_book_to_tax_items WHERE tenant_id = $1 AND item_id = $2`,
        [actor.tenantId, req.params.itemId]
      );
      if (!resRow.rows[0]) {
        res.status(404).json({ code: 'BTT_NOT_FOUND', error: 'Book-to-tax item not found.' });
        return;
      }
      if (resRow.rows[0].created_by === actor.userId) {
        res.status(403).json({ code: 'MAKER_CHECKER_VIOLATION', error: 'Independent reviewer required to approve M-1/M-3 adjustments.' });
        return;
      }
      await db.query(
        `UPDATE taxguard_book_to_tax_items SET status = 'APPROVED', approved_by = $1 WHERE item_id = $2`,
        [actor.userId, req.params.itemId]
      );
      res.json({ itemId: req.params.itemId, status: 'APPROVED' });
    }
  );

  // ======================== MODULE 12: DETERMINISTIC TAX ENGINE ========================
  router.post(
    '/tax-engine/calculate',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'TAX_CALC_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const body = req.body && typeof req.body === 'object' ? req.body : {};
      const caseId = String(body.caseId || '').trim();
      const clientId = String(body.clientId || '').trim();
      const taxYear = Number(body.taxYear || 2025);
      const returnFamily = String(body.returnFamily || '1040');
      const filingStatus = String(body.filingStatus || 'SINGLE').toUpperCase();
      if (!caseId || !clientId) {
        res.status(400).json({ code: 'INVALID_CALC_INPUT', error: 'caseId and clientId are required.' });
        return;
      }

      const grossIncomeCents = Math.trunc(Number(body.grossIncomeCents || 0));
      const adjustmentsCents = Math.trunc(Number(body.adjustmentsCents || 0));
      const itemizedCents = Math.trunc(Number(body.itemizedDeductionCents || 0));
      const standardCents = STANDARD_DEDUCTION_2025_CENTS[filingStatus] ?? STANDARD_DEDUCTION_2025_CENTS.SINGLE;
      const deductionCents = Math.max(standardCents, itemizedCents);
      const agiCents = Math.max(0, grossIncomeCents - adjustmentsCents);
      const taxableIncomeCents = Math.max(0, agiCents - deductionCents);
      const computedTaxCents = computeFederalIndividualTaxCents(taxableIncomeCents, filingStatus);
      const creditsAndPaymentsCents = Math.trunc(Number(body.creditsAndPaymentsCents || 0));
      const netDelta = computedTaxCents - creditsAndPaymentsCents;
      const balanceDueCents = netDelta > 0 ? netDelta : 0;
      const refundCents = netDelta < 0 ? Math.abs(netDelta) : 0;

      const formLines = {
        form1040_line9_totalIncomeCents: grossIncomeCents,
        form1040_line11_agiCents: agiCents,
        form1040_line12_deductionCents: deductionCents,
        form1040_line15_taxableIncomeCents: taxableIncomeCents,
        form1040_line24_totalTaxCents: computedTaxCents,
        form1040_line33_totalPaymentsCents: creditsAndPaymentsCents,
        form1040_line34_refundCents: refundCents,
        form1040_line37_amountOwedCents: balanceDueCents,
      };
      const evidenceSha256 = crypto
        .createHash('sha256')
        .update(JSON.stringify({ caseId, taxYear, filingStatus, formLines }))
        .digest('hex');
      const calcId = `calc_${crypto.randomUUID()}`;

      await db.withTransaction(async (tx) => {
        await tx.query(
          `INSERT INTO taxguard_tax_calculations (
            calc_id, tenant_id, case_id, client_id, tax_year, return_family, filing_status,
            gross_income_cents, adjustments_cents, agi_cents, deduction_cents, taxable_income_cents,
            computed_tax_cents, credits_and_payments_cents, balance_due_cents, refund_cents,
            form_lines, evidence_sha256, status, prepared_by
          ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17::jsonb,$18,'DRAFT',$19)`,
          [
            calcId,
            actor.tenantId,
            caseId,
            clientId,
            taxYear,
            returnFamily,
            filingStatus,
            grossIncomeCents,
            adjustmentsCents,
            agiCents,
            deductionCents,
            taxableIncomeCents,
            computedTaxCents,
            creditsAndPaymentsCents,
            balanceDueCents,
            refundCents,
            JSON.stringify(formLines),
            evidenceSha256,
            actor.userId,
          ]
        );
        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'TAX_CALCULATION_EXECUTED',
          resourceType: 'tax_calculation',
          resourceId: calcId,
          outcome: 'SUCCESS',
          details: { caseId, taxYear, computedTaxCents, balanceDueCents, refundCents },
        });
      });

      res.status(201).json({
        calcId,
        caseId,
        taxYear,
        status: 'DRAFT',
        agiCents,
        deductionCents,
        taxableIncomeCents,
        computedTaxCents,
        balanceDueCents,
        refundCents,
        formLines,
        evidenceSha256,
      });
    }
  );

  router.get(
    '/tax-engine/cases/:caseId/calculations',
    requireRoles(db, STAFF_WORKFORCE_ROLES, 'TAX_CALC_READ_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const rows = await db.query(
        `SELECT * FROM taxguard_tax_calculations WHERE tenant_id = $1 AND case_id = $2 ORDER BY created_at DESC`,
        [actor.tenantId, req.params.caseId]
      );
      res.json({ calculations: rows.rows });
    }
  );

  router.post(
    '/tax-engine/calculations/:calcId/final-authorize',
    requireRoles(db, REVIEWER_ROLES, 'TAX_FINAL_AUTH_DENIED'),
    async (req: Request, res: Response) => {
      const actor = req.auth!;
      const calcRes = await db.query(
        `SELECT calc_id, prepared_by, status FROM taxguard_tax_calculations WHERE tenant_id = $1 AND calc_id = $2`,
        [actor.tenantId, req.params.calcId]
      );
      const calc = calcRes.rows[0];
      if (!calc) {
        res.status(404).json({ code: 'CALC_NOT_FOUND', error: 'Tax calculation not found.' });
        return;
      }
      if (calc.prepared_by === actor.userId) {
        res.status(403).json({ code: 'MAKER_CHECKER_VIOLATION', error: 'Preparer cannot final-authorize their own return.' });
        return;
      }
      await db.query(
        `UPDATE taxguard_tax_calculations SET status = 'FINAL_AUTHORIZED', final_authorized_by = $1, updated_at = NOW()
         WHERE calc_id = $2`,
        [actor.userId, calc.calc_id]
      );
      await recordAuditEvent(db, {
        tenantId: actor.tenantId,
        actorUid: actor.userId,
        actorRole: actor.role,
        action: 'TAX_RETURN_FINAL_AUTHORIZED',
        resourceType: 'tax_calculation',
        resourceId: String(calc.calc_id),
        outcome: 'SUCCESS',
      });
      res.json({ calcId: calc.calc_id, status: 'FINAL_AUTHORIZED', authorizedBy: actor.userId });
    }
  );

  // Live IRS MeF e-file transmission permanently fail-closed
  router.post(
    '/tax-engine/calculations/:calcId/transmit-efile',
    requireRoles(db, REVIEWER_ROLES, 'EFILE_DENIED'),
    (_req: Request, res: Response) => {
      res.status(503).json({
        code: 'EXTERNAL_PROVIDER_UNCONFIGURED',
        error: 'Live IRS MeF / State e-file transmission is disabled pending separate owner commissioning and IRS EFIN authorization.',
      });
    }
  );

  return router;
}
