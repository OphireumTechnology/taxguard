import express, { type Router } from 'express';
import { createSafeRouter, sendRouteError, taxYearFrom } from '../middleware/routeSafety';
import type { DbClient, DbTransaction } from '../db/postgres';
import { requiredDate, requiredAmount, requiredText } from './professionalInput';
import { LiveWorkflowRepository } from '../taxguard/postgresWorkflow.repository';
import { assertClientAccess, requireAuth, requireStaff } from '../middleware/authMiddleware';
import { appendAuditLog, recordSecurityEvent } from '../audit/auditService';
import { MonitoringAndRolloverService } from '../operations/monitoringAndRolloverService';
import { isReviewerRole, isStaffRole, newId, sanitizeText, sha256Hex } from '../security/authSecurity';
import { assignedClientFilter, canAssignCases, scopeUid } from '../security/clientScope';

const refuse = (status: number, code: string, message: string) => Object.assign(new Error(message), { status, code });
const ALLOWED_THREAD_STATUSES = new Set(['OPEN', 'ACTIVE', 'RESOLVED', 'CLOSED', 'ARCHIVED']);

function safeFileName(raw: string): string {
  const base = sanitizeText(raw, 180).replace(/[\\/]+/g, '_').replace(/\.\.+/g, '.').replace(/["\r\n]/g, '').trim();
  return base && base !== '.' ? base : 'document.pdf';
}

function parsePositiveInt(value: unknown, fallback: number | null, code: string, max = 1_000_000): number | null {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string' && typeof value !== 'number') throw refuse(400, code, 'A positive integer is required.');
  const raw = String(value).trim();
  if (!/^[1-9]\d*$/.test(raw)) throw refuse(400, code, 'A positive integer is required.');
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed > max) throw refuse(400, code, 'A positive integer is required.');
  return parsed;
}

function parseNonNegativeInt(value: unknown, fallback: number, code: string, max = 10_000): number {
  if (value === undefined || value === null || value === '') return fallback;
  if (typeof value !== 'string' && typeof value !== 'number') throw refuse(400, code, 'A non-negative integer is required.');
  const raw = String(value).trim();
  if (!/^(0|[1-9]\d*)$/.test(raw)) throw refuse(400, code, 'A non-negative integer is required.');
  const parsed = Number(raw);
  if (!Number.isSafeInteger(parsed) || parsed > max) throw refuse(400, code, 'A non-negative integer is required.');
  return parsed;
}

function matchesDeclaredType(mimeType: string, buf: Buffer): boolean {
  const starts = (hex: string) => buf.subarray(0, hex.length / 2).toString('hex') === hex;
  switch (mimeType) {
    case 'application/pdf': return starts('255044462d');
    case 'image/jpeg': return starts('ffd8ff');
    case 'image/png': return starts('89504e470d0a1a0a');
    case 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet': return starts('504b0304');
    default: return !buf.includes(0);
  }
}

const ALLOWED_MIME_TYPES = new Set([
  'application/pdf',
  'image/jpeg',
  'image/png',
  'text/csv',
  'text/plain',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
]);

function parseMultipartFormData(raw: Buffer, contentType: string): {
  fields: Record<string, string>;
  file?: { fileName: string; mimeType: string; buffer: Buffer };
} {
  const fields: Record<string, string> = {};
  const match = /boundary=([^\s;]+)/i.exec(contentType);
  if (!match) return { fields };
  const boundary = `--${match[1].replace(/^"|"$/g, '')}`;
  const str = raw.toString('latin1');
  const parts = str.split(boundary).slice(1, -1);

  let file: { fileName: string; mimeType: string; buffer: Buffer } | undefined;
  for (const part of parts) {
    const headerEnd = part.indexOf('\r\n\r\n');
    if (headerEnd === -1) continue;
    const rawHeaders = part.slice(0, headerEnd);
    let bodyLatin1 = part.slice(headerEnd + 4);
    if (bodyLatin1.endsWith('\r\n')) bodyLatin1 = bodyLatin1.slice(0, -2);

    const nameMatch = /name="([^"]+)"/i.exec(rawHeaders);
    const filenameMatch = /filename="([^"]*)"/i.exec(rawHeaders);
    const mimeMatch = /Content-Type:\s*([^\r\n]+)/i.exec(rawHeaders);

    if (filenameMatch) {
      file = {
        fileName: safeFileName(filenameMatch[1] || 'document.pdf'),
        mimeType: sanitizeText(mimeMatch?.[1] || 'application/octet-stream', 120).toLowerCase(),
        buffer: Buffer.from(bodyLatin1, 'latin1'),
      };
    } else if (nameMatch) {
      fields[nameMatch[1]] = Buffer.from(bodyLatin1, 'latin1').toString('utf8').trim();
    }
  }
  return { fields, file };
}

function scanUploadBuffer(fileName: string, mimeType: string, buf: Buffer): { clean: boolean; reason?: string } {
  if (!ALLOWED_MIME_TYPES.has(mimeType)) {
    return { clean: false, reason: `Unsupported file MIME type: ${mimeType}` };
  }
  if (buf.byteLength > 15 * 1024 * 1024) {
    return { clean: false, reason: 'File exceeds 15 MB maximum vault limit.' };
  }
  const head = buf.slice(0, 512).toString('utf8');
  if (head.includes('EICAR-STANDARD-ANTIVIRUS-TEST-FILE') || buf.slice(0, 2).toString('utf8') === 'MZ') {
    return { clean: false, reason: 'Malware or executable signature detected by vault scanner.' };
  }
  if (/\.(exe|bat|cmd|sh|js|vbs|msi)$/i.test(fileName)) {
    return { clean: false, reason: 'Executable filename extension blocked by security policy.' };
  }
  if (!matchesDeclaredType(mimeType, buf)) {
    return { clean: false, reason: 'File content does not match its declared type.' };
  }
  return { clean: true };
}

export function createVaultAndOperationsRouter(db: DbClient): Router {
  /** Saves a change and its audit entry together or not at all. With `missing`, a change that met no row is that error. */
  const audited = <R extends { rows: unknown[] } | void>(req: express.Request, entry: { category: string; action: string; clientId: string | null; targetId: string; details?: Record<string, unknown> },
    change: (tx: DbTransaction) => Promise<R>, missing?: Error): Promise<R> => db.withTransaction(async (tx) => {
    const result = await change(tx);
    if (missing && !(result && result.rows.length)) throw missing;
    await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, ...entry });
    return result;
  });
  const router = createSafeRouter();
  const authGuard = requireAuth(db);
  const staffGuard = requireStaff(db);
  const monitorService = new MonitoringAndRolloverService(db);
  const workflowRepo = new LiveWorkflowRepository(db);

  // ===========================================================================
  // 1. Document Vault & Legacy /api/documents Compatibility
  // ===========================================================================
  router.get('/vault/clients/:clientId/documents', authGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const rows = await db.query(
      `SELECT d.document_id AS "documentId", d.client_id AS "clientId", c.legal_name AS "clientName",
              d.engagement_id AS "engagementId", d.file_name AS "fileName", d.mime_type AS "mimeType",
              d.category, d.tax_year AS "taxYear", d.version, d.row_version AS "rowVersion",
              d.status, d.quarantine_status AS "quarantineStatus", d.client_reason AS "clientReason",
              d.uploaded_by AS "uploadedBy", d.uploader_role AS "uploaderRole", d.created_at::text AS "createdAt"
       FROM taxguard_documents d
       JOIN taxguard_clients c ON c.client_id = d.client_id
       WHERE d.tenant_id = $1 AND d.client_id = $2
       ORDER BY d.created_at DESC, d.version DESC`,
      [req.postgresAuth!.tenantId, clientId],
    );
    res.json({ items: rows.rows });
  });

  router.get('/documents', authGuard, async (req, res) => {
    const clientId = String(req.query.clientId || req.postgresAuth!.clientId || '');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const taxYear = req.query.taxYear !== undefined && req.query.taxYear !== '' ? taxYearFrom(req.query.taxYear) : null;
    const rows = await db.query(
      taxYear
        ? `SELECT document_id AS "documentId", file_name AS "fileName", category, tax_year AS "taxYear", status, version, created_at::text AS "createdAt"
           FROM taxguard_documents WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 ORDER BY created_at DESC`
        : `SELECT document_id AS "documentId", file_name AS "fileName", category, tax_year AS "taxYear", status, version, created_at::text AS "createdAt"
           FROM taxguard_documents WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC`,
      taxYear ? [req.postgresAuth!.tenantId, clientId, taxYear] : [req.postgresAuth!.tenantId, clientId],
    );
    res.json({ items: rows.rows });
  });

  router.get('/vault/clients/:clientId/upload-targets', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const rows = await db.query(
      `SELECT engagement_id AS "engagementId", title, tax_year AS "taxYear"
       FROM taxguard_engagements
       WHERE tenant_id = $1 AND client_id = $2 AND engagement_status IN ('active','pending')
       ORDER BY tax_year DESC`,
      [req.postgresAuth!.tenantId, req.params.clientId],
    );
    res.json({ items: rows.rows });
  });

  router.post(
    '/vault/clients/:clientId/upload',
    authGuard,
    express.raw({ type: 'multipart/form-data', limit: '16mb' }),
    async (req, res) => {
      const { clientId } = req.params;
      if (!(await assertClientAccess(db, req, res, clientId))) return;

      const contentType = String(req.headers['content-type'] || '');
      let fileName = safeFileName(req.body?.fileName || 'tax_document.pdf');
      let mimeType = sanitizeText(req.body?.mimeType || 'application/pdf', 120).toLowerCase();
      let category = sanitizeText(req.body?.category || 'income', 50);
      // Checked below: a multipart upload carries its year in the form fields.
      let taxYear = Number(Buffer.isBuffer(req.body) ? NaN : req.body?.taxYear);
      let engagementId = sanitizeText(req.body?.engagementId || `eng_${taxYear}_${clientId}`, 80);
      let documentId = sanitizeText(req.body?.documentId || '', 80);
      let fileBuffer: Buffer;

      if (contentType.includes('multipart/form-data') && Buffer.isBuffer(req.body)) {
        const parsed = parseMultipartFormData(req.body, contentType);
        if (!parsed.file) {
          return res.status(400).json({ error: 'Multipart file field is required.' });
        }
        fileName = parsed.file.fileName;
        mimeType = parsed.file.mimeType;
        fileBuffer = parsed.file.buffer;
        category = sanitizeText(parsed.fields.category || category, 50);
        taxYear = Number(parsed.fields.taxYear);
        engagementId = sanitizeText(parsed.fields.engagementId || `eng_${taxYear}_${clientId}`, 80);
        documentId = sanitizeText(parsed.fields.documentId || '', 80);
      } else {
        const contentB64 = String(req.body?.contentBase64 || '');
        fileBuffer = contentB64 ? Buffer.from(contentB64, 'base64') : Buffer.from(String(req.body?.content || ''), 'utf8');
      }
      if (fileBuffer.byteLength === 0) return res.status(400).json({ error: 'The file is empty.', code: 'FILE_REQUIRED' });
      if (!Number.isInteger(taxYear) || taxYear < 2015 || taxYear > 2040) return res.status(400).json({ error: 'Invalid tax year.', code: 'INVALID_TAX_YEAR' });

      const scan = scanUploadBuffer(fileName, mimeType, fileBuffer);
      const docId = documentId || newId('doc');
      const sha = sha256Hex(fileBuffer);

      if (!scan.clean) {
        const verRes = await db.query<{ max_ver: number }>(
          `SELECT COALESCE(MAX(version), 0)::integer AS max_ver FROM taxguard_documents WHERE document_id = $1 AND tenant_id = $2 AND client_id = $3`,
          [docId, req.postgresAuth!.tenantId, clientId],
        );
        const quarantineVersion = Number(verRes.rows[0]?.max_ver || 0) + 1;
        if (documentId && quarantineVersion === 1) return res.status(404).json({ error: 'Document not found.', code: 'DOCUMENT_NOT_FOUND' });
        const quarantineKey = `vault/${req.postgresAuth!.tenantId}/${clientId}/${taxYear}/${docId}/v${quarantineVersion}/${fileName}`;
        await db.query(
          `INSERT INTO taxguard_documents (
             document_id, version, tenant_id, client_id, engagement_id, tax_year, category,
             file_name, mime_type, size_bytes, sha256_hash, storage_key, status,
             quarantine_status, scan_result, client_reason, uploaded_by, uploader_role
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'REJECTED_MALWARE', 'QUARANTINED', $13, $13, $14, $15)`,
          [
            docId, quarantineVersion, req.postgresAuth!.tenantId, clientId, engagementId, taxYear, category,
            fileName, mimeType, fileBuffer.byteLength, sha, quarantineKey, scan.reason, req.postgresAuth!.identityId, req.postgresAuth!.role,
          ],
        );
        await recordSecurityEvent(db, {
          tenantId: req.postgresAuth!.tenantId,
          eventType: 'MALWARE_OR_POLICY_UPLOAD_BLOCKED',
          severity: 'HIGH',
          actorUid: req.postgresAuth!.identityId,
          details: { clientId, fileName, mimeType, reason: scan.reason },
        });
        return res.status(400).json({ error: scan.reason, code: 'UPLOAD_QUARANTINED', status: 'REJECTED_MALWARE' });
      }

      let nextVersion = 1;
      await db.withTransaction(async (tx) => {
        // Canonical lock order (MR55 Section 5):
        // taxguard_workflow_cases -> taxguard_documents -> taxguard_reviewed_facts -> taxguard_tax_calculations.
        await tx.query(
          `SELECT case_id FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 FOR UPDATE`,
          [req.postgresAuth!.tenantId, clientId, taxYear],
        );
        const existingVersions = await tx.query<{ version: number }>(
          `SELECT version FROM taxguard_documents WHERE document_id = $1 AND tenant_id = $2 AND client_id = $3 ORDER BY version ASC FOR UPDATE`,
          [docId, req.postgresAuth!.tenantId, clientId],
        );
        const maxVer = existingVersions.rows.reduce((m, r) => Math.max(m, Number(r.version)), 0);
        nextVersion = maxVer + 1;
        if (documentId && nextVersion === 1) throw refuse(404, 'DOCUMENT_NOT_FOUND', 'Document not found.');
        const storageKey = `vault/${req.postgresAuth!.tenantId}/${clientId}/${taxYear}/${docId}/v${nextVersion}/${fileName}`;

        if (nextVersion > 1) {
          await tx.query(
            `UPDATE taxguard_documents SET status = 'SUPERSEDED', row_version = row_version + 1 WHERE document_id = $1 AND version < $2 AND tenant_id = $3 AND client_id = $4`,
            [docId, nextVersion, req.postgresAuth!.tenantId, clientId],
          );
          const invalidated = await tx.query<{ record_id: string }>(
            `UPDATE taxguard_reviewed_facts
             SET status = 'DISPUTED', invalidation_reason = 'SUPERSEDED_BY_NEW_VERSION',
                 invalidated_at = NOW(), invalidated_by = $5, row_version = row_version + 1
             WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND source_document_id = $4
               AND (source_document_version IS NULL OR source_document_version < $6) AND status = 'RECORDED'
             RETURNING record_id`,
            [req.postgresAuth!.tenantId, clientId, taxYear, docId, req.postgresAuth!.identityId, nextVersion],
          );
          if (invalidated.rows.length > 0) {
            const approvedCheck = await tx.query<{ cnt: string }>(
              `SELECT COUNT(*)::text AS cnt FROM taxguard_tax_calculations
               WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND calculation_status = 'APPROVED'`,
              [req.postgresAuth!.tenantId, clientId, taxYear],
            );
            await tx.query(
              `UPDATE taxguard_tax_calculations
               SET calculation_status = 'PROVISIONAL', row_version = row_version + 1
               WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND calculation_status IN ('CALCULATED','LOCKED')`,
              [req.postgresAuth!.tenantId, clientId, taxYear],
            );
            await appendAuditLog(tx, {
              tenantId: req.postgresAuth!.tenantId,
              category: 'EVIDENCE',
              action: Number(approvedCheck.rows[0]?.cnt || 0) > 0 ? 'DOCUMENT_CHANGED_AFTER_APPROVAL' : 'DOCUMENT_INVALIDATED_FACTS',
              actorUid: req.postgresAuth!.identityId,
              actorRole: req.postgresAuth!.role,
              clientId,
              targetId: docId,
              details: { reason: 'SUPERSEDED_BY_NEW_VERSION', taxYear, newVersion: nextVersion, invalidatedFactCount: invalidated.rows.length },
            });
          }
        }
        await tx.query(
          `INSERT INTO taxguard_documents (
             document_id, version, tenant_id, client_id, engagement_id, tax_year, category,
             file_name, mime_type, size_bytes, sha256_hash, storage_key, content_base64,
             status, quarantine_status, scan_result, uploaded_by, uploader_role
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'PENDING_REVIEW', 'CLEAN', 'CLEAN_VERIFIED', $14, $15)`,
          [
            docId, nextVersion, req.postgresAuth!.tenantId, clientId, engagementId, taxYear, category,
            fileName, mimeType, fileBuffer.byteLength, sha, storageKey, fileBuffer.toString('base64'), req.postgresAuth!.identityId, req.postgresAuth!.role,
          ],
        );

        // Seed extracted evidence field proposal for reviewer verification
        await tx.query(
          `INSERT INTO taxguard_evidence_extractions (field_id, tenant_id, client_id, document_id, doc_version, field_key, proposed_value, confidence, provider)
           VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, 0.9600, 'TAXGUARD_VAULT_PARSER')`,
          [newId('ext'), req.postgresAuth!.tenantId, clientId, docId, nextVersion, `${category}.sourceFileChecksum`, JSON.stringify(sha.slice(0, 16))],
        );

        await appendAuditLog(tx, {
          tenantId: req.postgresAuth!.tenantId,
          category: 'DOCUMENT',
          action: 'VAULT_DOCUMENT_UPLOADED',
          actorUid: req.postgresAuth!.identityId,
          actorRole: req.postgresAuth!.role,
          clientId,
          targetId: docId,
          details: { version: nextVersion, fileName, sha256: sha.slice(0, 16), sizeBytes: fileBuffer.byteLength },
        });
      });

      res.status(201).json({
        documentId: docId,
        clientId,
        engagementId,
        fileName,
        mimeType,
        category,
        taxYear,
        version: nextVersion,
        rowVersion: 1,
        status: 'PENDING_REVIEW',
        quarantineStatus: 'CLEAN',
        uploadedBy: req.postgresAuth!.identityId,
        createdAt: new Date().toISOString(),
      });
    },
  );

  router.get('/vault/review-queue', authGuard, staffGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT d.document_id AS "documentId", d.client_id AS "clientId", c.legal_name AS "clientName",
              d.engagement_id AS "engagementId", d.file_name AS "fileName", d.mime_type AS "mimeType",
              d.category, d.tax_year AS "taxYear", d.version, d.row_version AS "rowVersion",
              d.status, d.quarantine_status AS "quarantineStatus", d.uploaded_by AS "uploadedBy",
              d.uploader_role AS "uploaderRole", d.created_at::text AS "createdAt"
       FROM taxguard_documents d
       JOIN taxguard_clients c ON c.client_id = d.client_id
       WHERE d.tenant_id = $1 AND d.status IN ('PENDING_REVIEW','SCAN_PENDING') AND ${assignedClientFilter('d.client_id', 2)}
       ORDER BY d.created_at ASC`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
    );
    res.json({ items: rows.rows });
  });

  router.get('/vault/clients/:clientId/documents/:documentId', authGuard, async (req, res) => {
    const { clientId, documentId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const docRes = await db.query(
      `SELECT document_id AS "documentId", client_id AS "clientId", engagement_id AS "engagementId",
              file_name AS "fileName", mime_type AS "mimeType", category, tax_year AS "taxYear",
              version, row_version AS "rowVersion", status, quarantine_status AS "quarantineStatus",
              client_reason AS "clientReason", uploaded_by AS "uploadedBy", created_at::text AS "createdAt"
       FROM taxguard_documents
       WHERE tenant_id = $1 AND client_id = $2 AND document_id = $3
       ORDER BY version DESC LIMIT 1`,
      [req.postgresAuth!.tenantId, clientId, documentId],
    );
    if (docRes.rows.length === 0) return res.status(404).json({ error: 'Document not found.' });
    const exts = await db.query(
      `SELECT field_id AS "fieldId", doc_version AS version, field_key AS "fieldKey",
              proposed_value AS "proposedValue", verified_value AS "verifiedValue",
              confidence::float8 AS confidence, provider, decision
       FROM taxguard_evidence_extractions
       WHERE tenant_id = $1 AND client_id = $2 AND document_id = $3`,
      [req.postgresAuth!.tenantId, clientId, documentId],
    );
    res.json({ document: docRes.rows[0], extractions: exts.rows });
  });

  router.get('/vault/clients/:clientId/documents/:documentId/download', authGuard, async (req, res) => {
    const { clientId, documentId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const version = parsePositiveInt(req.query.version, 1, 'INVALID_VERSION')!;
    const docRes = await db.query<{ status: string; quarantine_status: string; file_name: string }>(
      `SELECT status, quarantine_status, file_name FROM taxguard_documents
       WHERE tenant_id = $1 AND client_id = $2 AND document_id = $3 AND version = $4 LIMIT 1`,
      [req.postgresAuth!.tenantId, clientId, documentId, version],
    );
    if (docRes.rows.length === 0) return res.status(404).json({ error: 'Document not found.' });
    if (docRes.rows[0].quarantine_status !== 'CLEAN' || docRes.rows[0].status === 'REJECTED_MALWARE') {
      return res.status(403).json({ error: 'Quarantined files cannot be downloaded.', code: 'DOCUMENT_QUARANTINED' });
    }
    res.json({ url: `/api/documents/${encodeURIComponent(documentId)}?clientId=${encodeURIComponent(clientId)}&version=${version}` });
  });

  router.get('/documents/:documentId', authGuard, async (req, res) => {
    const { documentId } = req.params;
    const version = parsePositiveInt(req.query.version, null, 'INVALID_VERSION');
    const docRes = await db.query<{
      client_id: string;
      file_name: string;
      mime_type: string;
      content_base64: string | null;
      sha256_hash: string;
      status: string;
      quarantine_status: string;
    }>(
      `SELECT client_id, file_name, mime_type, content_base64, quarantine_status, sha256_hash, status
       FROM taxguard_documents WHERE tenant_id = $1 AND document_id = $2
         AND ($3::integer IS NULL OR version = $3) AND ($4::text IS NULL OR client_id = $4)
       ORDER BY version DESC LIMIT 1`,
      [req.postgresAuth!.tenantId, documentId, version, req.query.clientId ?? null],
    );
    if (docRes.rows.length === 0) return res.status(404).json({ error: 'Document not found.' });
    const d = docRes.rows[0];
    if (!(await assertClientAccess(db, req, res, d.client_id))) return;
    if (d.quarantine_status !== 'CLEAN' || d.status === 'REJECTED_MALWARE') return res.status(403).json({ error: 'File quarantined.' });
    if (!d.content_base64) return res.status(404).json({ code: 'DOCUMENT_CONTENT_UNAVAILABLE' });
    const bytes = Buffer.from(d.content_base64, 'base64');
    if (sha256Hex(bytes) !== d.sha256_hash) return res.status(409).json({ code: 'DOCUMENT_INTEGRITY_FAILED' });
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('Content-Type', d.mime_type);
    res.attachment(d.file_name);
    res.send(bytes);
  });

  router.post('/vault/clients/:clientId/extractions/:fieldId/verify', authGuard, staffGuard, async (req, res) => {
    const { clientId, fieldId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const { decision } = req.body || {};
    const verifiedValue = req.body?.value ?? req.body?.verifiedValue;
    if (!['ACCEPTED', 'CORRECTED', 'REJECTED'].includes(decision) || (decision === 'CORRECTED' && (verifiedValue === undefined || verifiedValue === null))) {
      return res.status(400).json({ error: 'An explicit extraction decision is required.', code: 'INVALID_EXTRACTION_DECISION' });
    }
    await db.withTransaction(async (tx) => {
      const updated = await tx.query(
        `UPDATE taxguard_evidence_extractions
         SET decision = $2, verified_by = $4, verified_at = NOW(),
             verified_value = CASE $2 WHEN 'ACCEPTED' THEN proposed_value WHEN 'CORRECTED' THEN $3::jsonb END
         WHERE tenant_id = $1 AND client_id = $5 AND field_id = $6 AND decision IS NULL RETURNING field_id`,
        [req.postgresAuth!.tenantId, decision, JSON.stringify(verifiedValue ?? null), req.postgresAuth!.identityId, clientId, fieldId],
      );
      if (!updated.rows.length) {
        const known = await tx.query(`SELECT 1 FROM taxguard_evidence_extractions WHERE tenant_id = $1 AND client_id = $2 AND field_id = $3`, [req.postgresAuth!.tenantId, clientId, fieldId]);
        throw known.rows.length ? refuse(409, 'EXTRACTION_ALREADY_VERIFIED', 'This value was already reviewed.') : refuse(404, 'EXTRACTION_NOT_FOUND', 'Extraction not found.');
      }
      await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'EVIDENCE', action: `EXTRACTION_${decision}`,
        actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, clientId, targetId: fieldId });
    });
    res.json({ fieldId, decision });
  });

  // Stage 03 to Stage 04: a value a person has reviewed becomes a certified tax fact, with exact version lineage.
  router.get('/vault/clients/:clientId/facts', authGuard, staffGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    // A filter that cannot be read is refused: ignoring it would show every year or every status as the answer.
    const taxYear = parsePositiveInt(req.query.taxYear, null, 'INVALID_FACT_FILTER', 9999);
    const statusFilter = req.query.status === undefined ? null : req.query.status;
    if (statusFilter !== null && !['PROPOSED', 'RECORDED', 'DISPUTED', 'SUPERSEDED'].includes(statusFilter as string)) {
      throw refuse(400, 'INVALID_FACT_FILTER', 'The fact status is unknown.');
    }
    const params: unknown[] = [req.postgresAuth!.tenantId, clientId];
    const clauses = ['tenant_id = $1', 'client_id = $2'];
    if (taxYear !== null) { params.push(taxYear); clauses.push(`tax_year = $${params.length}`); }
    if (statusFilter) { params.push(statusFilter); clauses.push(`status = $${params.length}`); }
    const rows = await db.query(
      `SELECT record_id AS "recordId", tax_year AS "taxYear", category, subcategory, description,
              source_document_id AS "sourceDocumentId", source_document_name AS "sourceDocumentName",
              source_document_version AS "sourceDocumentVersion", source_document_sha256 AS "sourceDocumentSha256",
              source_extraction_id AS "sourceExtractionId", supersedes_record_id AS "supersedesRecordId",
              invalidation_reason AS "invalidationReason", invalidated_at::text AS "invalidatedAt",
              invalidated_by AS "invalidatedBy", normalized_value::float8 AS "normalizedValue",
              status, certified_by AS "certifiedBy", certified_at::text AS "certifiedAt", row_version AS "rowVersion"
       FROM taxguard_reviewed_facts
       WHERE ${clauses.join(' AND ')}
       ORDER BY created_at DESC, record_id DESC`,
      params,
    );
    res.json({ facts: rows.rows });
  });

  router.post('/vault/clients/:clientId/extractions/:fieldId/record', authGuard, staffGuard, async (req, res) => {
    const { clientId, fieldId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const supersedesRecordId = typeof req.body?.supersedesRecordId === 'string' && req.body.supersedesRecordId.trim()
      ? req.body.supersedesRecordId.trim()
      : undefined;
    const record = await workflowRepo.recordFactFromExtraction({
      tenantId: req.postgresAuth!.tenantId, clientId, extractionId: fieldId,
      category: requiredText(req.body?.category, 'category', 50),
      subcategory: requiredText(req.body?.subcategory, 'subcategory', 80),
      description: requiredText(req.body?.description, 'description', 240),
      supersedesRecordId,
      actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role,
    });
    res.status(201).json({ record });
  });

  router.post('/vault/clients/:clientId/documents/:documentId/review', authGuard, staffGuard, async (req, res) => {
    const { clientId, documentId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const { version, decision, rowVersion, clientReason } = req.body || {};
    const statusMap: Record<string, string> = {
      approve: 'VERIFIED',
      request_replacement: 'REPLACEMENT_REQUESTED',
      reject: 'REJECTED',
    };
    const nextStatus = Object.hasOwn(statusMap, String(decision)) ? statusMap[String(decision)] : undefined;
    if (!nextStatus || !Number.isInteger(Number(version))) {
      return res.status(400).json({ error: 'An explicit review decision and version are required.', code: 'INVALID_DOCUMENT_DECISION' });
    }
    await db.withTransaction(async (tx) => {
      // Read tax_year first (non-locking) so we always acquire locks in canonical order:
      // taxguard_workflow_cases -> taxguard_documents -> taxguard_reviewed_facts -> taxguard_tax_calculations.
      const meta = (await tx.query<{ tax_year: number }>(
        `SELECT tax_year FROM taxguard_documents
         WHERE tenant_id = $1 AND client_id = $2 AND document_id = $3 AND version = $4`,
        [req.postgresAuth!.tenantId, clientId, documentId, Number(version)],
      )).rows[0];
      if (!meta) throw refuse(404, 'DOCUMENT_NOT_FOUND', 'Document version not found.');
      await tx.query(
        `SELECT case_id FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 FOR UPDATE`,
        [req.postgresAuth!.tenantId, clientId, meta.tax_year],
      );
      const cur = await tx.query<{ row_version: number; uploaded_by: string; status: string; quarantine_status: string; tax_year: number }>(
        `SELECT row_version, uploaded_by, status, quarantine_status, tax_year FROM taxguard_documents
         WHERE tenant_id = $1 AND client_id = $2 AND document_id = $3 AND version = $4 FOR UPDATE`,
        [req.postgresAuth!.tenantId, clientId, documentId, Number(version)],
      );
      const doc = cur.rows[0];
      if (!doc) throw refuse(404, 'DOCUMENT_NOT_FOUND', 'Document version not found.');
      if (rowVersion !== undefined && doc.row_version !== Number(rowVersion)) throw refuse(409, 'ROW_VERSION_CONFLICT', 'Document changed concurrently.');
      if (doc.quarantine_status !== 'CLEAN' || ['SUPERSEDED', 'REJECTED_MALWARE'].includes(doc.status)) {
        throw refuse(409, 'DOCUMENT_NOT_REVIEWABLE', 'This document version cannot be reviewed.');
      }
      if (nextStatus === 'VERIFIED' && doc.uploaded_by === req.postgresAuth!.identityId) {
        throw refuse(403, 'MAKER_CHECKER_SELF_REVIEW_FORBIDDEN', 'The uploader cannot verify their own document.');
      }
      await tx.query(
        `UPDATE taxguard_documents
         SET status = $5, client_reason = COALESCE($6, client_reason), reviewed_by = $7, reviewed_at = NOW(),
             row_version = row_version + 1, updated_at = NOW()
         WHERE document_id = $1 AND version = $2 AND tenant_id = $3 AND client_id = $4`,
        [documentId, Number(version), req.postgresAuth!.tenantId, clientId, nextStatus, clientReason ? sanitizeText(clientReason, 500) : null, req.postgresAuth!.identityId],
      );
      if (nextStatus === 'REJECTED' || nextStatus === 'REPLACEMENT_REQUESTED') {
        const invalidated = await tx.query<{ record_id: string }>(
          `UPDATE taxguard_reviewed_facts
           SET status = 'DISPUTED', invalidation_reason = $5, invalidated_at = NOW(), invalidated_by = $6,
               row_version = row_version + 1
           WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND source_document_id = $4
             AND (source_document_version IS NULL OR source_document_version = $7) AND status = 'RECORDED'
           RETURNING record_id`,
          [req.postgresAuth!.tenantId, clientId, doc.tax_year, documentId, `DOCUMENT_${nextStatus}`, req.postgresAuth!.identityId, Number(version)],
        );
        if (invalidated.rows.length > 0) {
          const approvedCheck = await tx.query<{ cnt: string }>(
            `SELECT COUNT(*)::text AS cnt FROM taxguard_tax_calculations
             WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND calculation_status = 'APPROVED'`,
            [req.postgresAuth!.tenantId, clientId, doc.tax_year],
          );
          await tx.query(
            `UPDATE taxguard_tax_calculations
             SET calculation_status = 'PROVISIONAL', row_version = row_version + 1
             WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND calculation_status IN ('CALCULATED','LOCKED')`,
            [req.postgresAuth!.tenantId, clientId, doc.tax_year],
          );
          await appendAuditLog(tx, {
            tenantId: req.postgresAuth!.tenantId,
            category: 'EVIDENCE',
            action: Number(approvedCheck.rows[0]?.cnt || 0) > 0 ? 'DOCUMENT_CHANGED_AFTER_APPROVAL' : 'DOCUMENT_INVALIDATED_FACTS',
            actorUid: req.postgresAuth!.identityId,
            actorRole: req.postgresAuth!.role,
            clientId,
            targetId: documentId,
            details: { reason: `DOCUMENT_${nextStatus}`, taxYear: doc.tax_year, version: Number(version), invalidatedFactCount: invalidated.rows.length },
          });
        }
      }
      await appendAuditLog(tx, {
        tenantId: req.postgresAuth!.tenantId,
        category: 'DOCUMENT',
        action: `DOCUMENT_${nextStatus}`,
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
        clientId,
        targetId: documentId,
        details: { version: Number(version) },
      });
    });
    res.json({ documentId, version: Number(version), status: nextStatus });
  });

  // ===========================================================================
  // 2. Document Requests & Client Notifications
  // ===========================================================================
  router.get('/document-requests/missing', authGuard, staffGuard, async (req, res) => {
    const taxYear = req.query.taxYear !== undefined && req.query.taxYear !== '' ? taxYearFrom(req.query.taxYear) : null;
    const rows = await db.query(
      taxYear
        ? `SELECT r.request_id AS "requestId", r.client_id AS "clientId", c.legal_name AS "clientName",
                  r.engagement_id AS "engagementId", r.tax_year AS "taxYear", r.title, r.category,
                  r.required, r.due_date AS "dueDate", r.instructions, r.status, r.row_version AS "rowVersion"
           FROM taxguard_document_requests r
           JOIN taxguard_clients c ON c.client_id = r.client_id
           WHERE r.tenant_id = $1 AND r.status IN ('OPEN','REQUESTED','SUBMITTED') AND ${assignedClientFilter('r.client_id', 2)} AND r.tax_year = $3
           ORDER BY r.due_date ASC NULLS LAST`
        : `SELECT r.request_id AS "requestId", r.client_id AS "clientId", c.legal_name AS "clientName",
                  r.engagement_id AS "engagementId", r.tax_year AS "taxYear", r.title, r.category,
                  r.required, r.due_date AS "dueDate", r.instructions, r.status, r.row_version AS "rowVersion"
           FROM taxguard_document_requests r
           JOIN taxguard_clients c ON c.client_id = r.client_id
           WHERE r.tenant_id = $1 AND r.status IN ('OPEN','REQUESTED','SUBMITTED') AND ${assignedClientFilter('r.client_id', 2)}
           ORDER BY r.due_date ASC NULLS LAST`,
      taxYear ? [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!), taxYear] : [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
    );
    res.json({ items: rows.rows.map((r) => ({ ...r, documents: [], acceptedTypes: ['application/pdf'] })) });
  });

  router.get('/document-requests/templates', authGuard, staffGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT template_id AS "templateId", name, status, version, items_json AS items
       FROM taxguard_checklist_templates WHERE tenant_id = $1`,
      [req.postgresAuth!.tenantId],
    );
    res.json({ items: rows.rows });
  });

  router.post('/document-requests/templates', authGuard, staffGuard, async (req, res) => {
    const templateId = newId('tpl'), name = requiredText(req.body?.name, 'checklist name', 160), items = Array.isArray(req.body?.items) ? req.body.items : [];
    if (!items.length || items.length > 100) throw refuse(400, 'PROFESSIONAL_INPUT_REQUIRED', 'A checklist needs between 1 and 100 documents.');
    const wanted = items.map((i: Record<string, unknown>) => ({ title: requiredText(i?.title, 'document title', 200), category: requiredText(i?.category, 'document category', 50), required: i?.required !== false }));
    await audited(req, { category: 'COLLECTION', action: 'CHECKLIST_CREATED', clientId: null, targetId: templateId }, tx => tx.query(
      `INSERT INTO taxguard_checklist_templates (template_id, tenant_id, name, status, version, items_json)
       VALUES ($1, $2, $3, 'ACTIVE', 1, $4::jsonb)`,
      [templateId, req.postgresAuth!.tenantId, name, JSON.stringify(wanted)],
    ));
    res.status(201).json({ templateId });
  });

  router.get('/document-requests/clients/:clientId', authGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const rows = await db.query(
      `SELECT request_id AS "requestId", client_id AS "clientId", engagement_id AS "engagementId",
              tax_year AS "taxYear", title, category, required, due_date AS "dueDate",
              instructions, status, resolution_reason AS "resolutionReason", row_version AS "rowVersion"
       FROM taxguard_document_requests
       WHERE tenant_id = $1 AND client_id = $2
       ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, clientId],
    );
    res.json({ items: rows.rows.map((r) => ({ ...r, documents: [], acceptedTypes: ['application/pdf', 'image/jpeg', 'image/png'] })) });
  });

  router.post('/document-requests/clients/:clientId', authGuard, staffGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const requestId = newId('req'), title = requiredText(req.body?.title, 'request title', 200);
    await audited(req, { category: 'COLLECTION', action: 'REQUEST_CREATED', clientId, targetId: requestId }, tx => tx.query(
      `INSERT INTO taxguard_document_requests (
         request_id, tenant_id, client_id, engagement_id, tax_year, title, category, required, due_date, instructions, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'OPEN')`,
      [
        requestId,
        req.postgresAuth!.tenantId,
        clientId,
        req.body?.engagementId || `eng_${taxYearFrom(req.body?.taxYear)}_${clientId}`,
        taxYearFrom(req.body?.taxYear),
        title,
        sanitizeText(req.body?.category || 'income', 50),
        req.body?.required !== false,
        req.body?.dueDate || null,
        sanitizeText(req.body?.instructions || '', 1000),
      ],
    ));
    res.status(201).json({ requestId, status: 'OPEN' });
  });

  router.post('/document-requests/clients/:clientId/:requestId/link', authGuard, async (req, res) => {
    const { clientId, requestId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    await audited(req, { category: 'COLLECTION', action: 'REQUEST_SUBMITTED', clientId, targetId: requestId, details: { documentId: req.body?.documentId ?? null } }, tx => tx.query(
      `UPDATE taxguard_document_requests r
       SET linked_document_id = $2, linked_version = $3, status = 'SUBMITTED', row_version = row_version + 1, updated_at = NOW()
       WHERE r.request_id = $1 AND r.client_id = $4 AND r.tenant_id = $5 AND r.status IN ('OPEN','REQUESTED','SUBMITTED')
         AND EXISTS (SELECT 1 FROM taxguard_documents d WHERE d.document_id = $2 AND d.version = $3 AND d.client_id = $4
           AND d.tenant_id = $5 AND d.tax_year = r.tax_year AND d.quarantine_status = 'CLEAN')
       RETURNING r.request_id`,
      [requestId, req.body?.documentId ?? null, Number(req.body?.version || 1), clientId, req.postgresAuth!.tenantId],
    ), refuse(404, 'LINK_TARGET_NOT_FOUND', 'Open request or matching document not found.'));
    res.json({ linked: true, status: 'SUBMITTED' });
  });

  router.post('/document-requests/clients/:clientId/:requestId/remind', authGuard, staffGuard, async (req, res) => {
    const { clientId, requestId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    await audited(req, { category: 'COLLECTION', action: 'REQUEST_REMINDED', clientId, targetId: requestId }, tx => tx.query(
      `INSERT INTO taxguard_notifications (notification_id, tenant_id, client_id, category, kind, title, message, request_id)
       SELECT $1, $2, $3, 'DOCUMENTS', 'REMINDER', 'Document Upload Reminder', 'Please upload the requested tax document at your earliest convenience.', r.request_id
       FROM taxguard_document_requests r WHERE r.request_id = $4 AND r.tenant_id = $2 AND r.client_id = $3 AND r.status IN ('OPEN','REQUESTED','SUBMITTED') RETURNING notification_id`,
      [newId('ntf'), req.postgresAuth!.tenantId, clientId, requestId],
    ), refuse(404, 'REQUEST_NOT_OPEN', 'The request is missing or no longer open.'));
    res.json({ reminded: true });
  });

  router.post('/document-requests/clients/:clientId/:requestId/resolve', authGuard, staffGuard, async (req, res) => {
    const { clientId, requestId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const outcomes: Record<string, string> = { FULFILL: 'FULFILLED', FULFILLED: 'FULFILLED', WAIVE: 'WAIVED', WAIVED: 'WAIVED', CANCEL: 'CANCELLED' };
    const action = String(req.body?.action || '').toUpperCase();
    const status = Object.hasOwn(outcomes, action) ? outcomes[action] : undefined;
    const reason = sanitizeText(req.body?.reason, 500);
    if (!status || (status !== 'FULFILLED' && reason.length < 5)) {
      return res.status(400).json({ error: 'An explicit action is required, with a reason to waive or cancel.', code: 'INVALID_REQUEST_RESOLUTION' });
    }
    await db.withTransaction(async (tx) => {
      const resolved = await tx.query(
        `UPDATE taxguard_document_requests SET status = $2, resolution_reason = $3, row_version = row_version + 1, updated_at = NOW()
         WHERE request_id = $1 AND client_id = $4 AND tenant_id = $5 AND status IN ('OPEN','REQUESTED','SUBMITTED')
           AND ($6::integer IS NULL OR row_version = $6) RETURNING request_id`,
        [requestId, status, reason || null, clientId, req.postgresAuth!.tenantId, req.body?.rowVersion ?? null]);
      if (!resolved.rows.length) throw refuse(409, 'REQUEST_NOT_RESOLVABLE', 'The request is missing, already resolved or was changed.');
      await appendAuditLog(tx, { tenantId: req.postgresAuth!.tenantId, category: 'COLLECTION', action: `REQUEST_${status}`,
        actorUid: req.postgresAuth!.identityId, actorRole: req.postgresAuth!.role, clientId, targetId: requestId, details: { reason } });
    });
    res.json({ requestId, status });
  });

  router.post('/document-requests/clients/:clientId/apply-template', authGuard, staffGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const tpl = await db.query<{ items_json: Array<{ title: string; category: string; required: boolean }> }>(
      `SELECT items_json FROM taxguard_checklist_templates WHERE template_id = $1 AND tenant_id = $2 LIMIT 1`,
      [req.body?.templateId || 'tpl_std_1040', req.postgresAuth!.tenantId],
    );
    if (!tpl.rows.length) return res.status(404).json({ error: 'Template not found.', code: 'TEMPLATE_NOT_FOUND' });
    const items = tpl.rows[0].items_json || [];
    await audited(req, { category: 'COLLECTION', action: 'CHECKLIST_APPLIED', clientId, targetId: String(req.body?.templateId || 'tpl_std_1040'), details: { requests: items.length } }, async tx => {
      for (const item of items) {
        await tx.query(
          `INSERT INTO taxguard_document_requests (request_id, tenant_id, client_id, engagement_id, tax_year, title, category, required, due_date, status)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'OPEN')`,
          [newId('req'), req.postgresAuth!.tenantId, clientId, req.body?.engagementId || `eng_${taxYearFrom(req.body?.taxYear)}_${clientId}`, taxYearFrom(req.body?.taxYear), item.title, item.category, item.required, req.body?.dueDate || null],
        );
      }
    });
    res.status(201).json({ applied: items.length });
  });

  router.get('/document-requests/clients/:clientId/notifications', authGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const rows = await db.query(
      `SELECT notification_id AS "notificationId", kind, category, title, message, request_id AS "requestId",
              read_at::text AS "readAt", created_at::text AS "createdAt"
       FROM taxguard_notifications
       WHERE tenant_id = $1 AND client_id = $2
       ORDER BY created_at DESC LIMIT 50`,
      [req.postgresAuth!.tenantId, clientId],
    );
    const unread = rows.rows.filter((r) => !r.readAt).length;
    res.json({ unread, items: rows.rows });
  });

  router.post('/document-requests/clients/:clientId/notifications/:notificationId/read', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    await db.query(`UPDATE taxguard_notifications SET read_at = NOW() WHERE notification_id = $1 AND client_id = $2`, [req.params.notificationId, req.params.clientId]);
    res.json({ read: true });
  });

  router.get('/document-requests/clients/:clientId/preferences', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    res.json({
      version: 1,
      categories: [
        { category: 'DOCUMENTS', inApp: true, mandatory: true, version: 1 },
        { category: 'IRS_NOTICE', inApp: true, mandatory: true, version: 1 },
        { category: 'BILLING', inApp: true, mandatory: false, version: 1 },
      ],
      channels: { inApp: 'ENABLED' },
    });
  });

  router.put('/document-requests/clients/:clientId/preferences', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    await audited(req, { category: 'NOTIFICATIONS', action: 'PREFERENCE_CHANGED', clientId: req.params.clientId, targetId: sanitizeText(req.body?.category || 'BILLING', 40), details: { inApp: Boolean(req.body?.enabled) } }, tx => tx.query(
      `INSERT INTO taxguard_notification_preferences (client_id, category, in_app, mandatory, version)
       VALUES ($1, $2, $3, FALSE, 1)
       ON CONFLICT (client_id, category) DO UPDATE SET in_app = $3, version = taxguard_notification_preferences.version + 1`,
      [req.params.clientId, sanitizeText(req.body?.category || 'BILLING', 40), Boolean(req.body?.enabled)],
    ));
    res.json({ version: 2, categories: [] });
  });

  router.get('/document-requests/clients/:clientId/notifications/hidden-count', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    res.json({ count: 0 });
  });

  // ===========================================================================
  // 3. Communications (/api/communications/*)
  // ===========================================================================
  router.get('/communications/inbox', authGuard, staffGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT thread_id AS "threadId", client_id AS "clientId", subject, category, status,
              unread, awaiting_staff_reply AS "awaitingStaffReply", last_message_at::text AS "lastMessageAt"
       FROM taxguard_comm_threads WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 2)} ORDER BY last_message_at DESC`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
    );
    res.json(rows.rows);
  });

  router.get('/communications/clients/:clientId/threads', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const rows = await db.query(
      `SELECT thread_id AS "threadId", client_id AS "clientId", subject, category, status,
              unread, awaiting_staff_reply AS "awaitingStaffReply", last_message_at::text AS "lastMessageAt"
       FROM taxguard_comm_threads WHERE tenant_id = $1 AND client_id = $2 ORDER BY last_message_at DESC`,
      [req.postgresAuth!.tenantId, req.params.clientId],
    );
    res.json(rows.rows);
  });

  router.get('/communications/clients/:clientId/threads/:threadId', authGuard, async (req, res) => {
    const { clientId, threadId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const thRes = await db.query(
      `SELECT thread_id AS "threadId", client_id AS "clientId", subject, category, status, unread, last_message_at::text AS "lastMessageAt"
       FROM taxguard_comm_threads WHERE tenant_id = $1 AND client_id = $2 AND thread_id = $3 LIMIT 1`,
      [req.postgresAuth!.tenantId, clientId, threadId],
    );
    if (thRes.rows.length === 0) return res.status(404).json({ error: 'Thread not found.' });
    const isClient = req.postgresAuth!.role === 'client';
    const msgRes = await db.query(
      `SELECT message_id AS "messageId", thread_id AS "threadId", body, sender_role AS "senderRole",
              sender_name AS "senderName", (sender_uid = $2) AS own, visibility, created_at::text AS "createdAt"
       FROM taxguard_comm_messages
       WHERE thread_id = $1 ${isClient ? "AND visibility = 'CLIENT_VISIBLE'" : ''}
       ORDER BY created_at ASC`,
      [threadId, req.postgresAuth!.identityId],
    );
    res.json({ thread: thRes.rows[0], messages: msgRes.rows });
  });

  router.post('/communications/clients/:clientId/threads', authGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const threadId = newId('thr');
    const subject = sanitizeText(req.body?.subject, 200);
    const body = sanitizeText(req.body?.body, 4000);
    if (!subject || !body) return res.status(400).json({ error: 'Subject and body required.' });

    await db.withTransaction(async (tx) => {
      await tx.query(
        `INSERT INTO taxguard_comm_threads (thread_id, tenant_id, client_id, engagement_id, subject, category, awaiting_staff_reply)
         VALUES ($1, $2, $3, $4, $5, $6, $7)`,
        [threadId, req.postgresAuth!.tenantId, clientId, req.body?.engagementId || null, subject, sanitizeText(req.body?.category || 'GENERAL', 40), req.postgresAuth!.role === 'client'],
      );
      await tx.query(
        `INSERT INTO taxguard_comm_messages (message_id, thread_id, tenant_id, client_id, body, sender_uid, sender_role, sender_name, visibility)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'CLIENT_VISIBLE')`,
        [newId('msg'), threadId, req.postgresAuth!.tenantId, clientId, body, req.postgresAuth!.identityId, req.postgresAuth!.role, req.postgresAuth!.name],
      );
    });

    res.status(201).json({ thread: { threadId, clientId, subject, category: req.body?.category || 'GENERAL', status: 'OPEN', unread: 0 } });
  });

  router.post('/communications/clients/:clientId/threads/:threadId/messages', authGuard, async (req, res) => {
    const { clientId, threadId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const visibility = req.postgresAuth!.role === 'client' ? 'CLIENT_VISIBLE' : (req.body?.visibility === 'INTERNAL_ONLY' ? 'INTERNAL_ONLY' : 'CLIENT_VISIBLE');
    const messageId = newId('msg');
    const body = sanitizeText(req.body?.body, 4000);
    if (!body) return res.status(400).json({ error: 'Message body required.', code: 'MESSAGE_REQUIRED' });
    await db.withTransaction(async (tx) => {
      const thread = await tx.query(
        `UPDATE taxguard_comm_threads SET last_message_at = CASE WHEN $5::boolean THEN last_message_at ELSE NOW() END,
           awaiting_staff_reply = CASE WHEN $5::boolean THEN awaiting_staff_reply ELSE $2::boolean END
         WHERE thread_id = $1 AND tenant_id = $3 AND client_id = $4 RETURNING thread_id`,
        [threadId, req.postgresAuth!.role === 'client', req.postgresAuth!.tenantId, clientId, visibility === 'INTERNAL_ONLY']);
      if (!thread.rows.length) throw refuse(404, 'THREAD_NOT_FOUND', 'Thread not found.');
      await tx.query(
        `INSERT INTO taxguard_comm_messages (message_id, thread_id, tenant_id, client_id, body, sender_uid, sender_role, sender_name, visibility)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
        [messageId, threadId, req.postgresAuth!.tenantId, clientId, body, req.postgresAuth!.identityId, req.postgresAuth!.role, req.postgresAuth!.name, visibility]);
    });
    res.status(201).json({
      messageId,
      threadId,
      body: sanitizeText(req.body?.body, 4000),
      senderRole: req.postgresAuth!.role,
      senderName: req.postgresAuth!.name,
      own: true,
      visibility,
      createdAt: new Date().toISOString(),
    });
  });

  router.post('/communications/clients/:clientId/threads/:threadId/read', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const seen = await db.query(`UPDATE taxguard_comm_threads SET unread = 0 WHERE thread_id = $1 AND tenant_id = $2 AND client_id = $3 RETURNING thread_id`,
      [req.params.threadId, req.postgresAuth!.tenantId, req.params.clientId]);
    if (!seen.rows.length) return res.status(404).json({ error: 'Thread not found.', code: 'THREAD_NOT_FOUND' });
    res.json({ read: true });
  });

  router.post('/communications/clients/:clientId/threads/:threadId/status', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const nextStatus = sanitizeText(req.body?.status || 'CLOSED', 32).toUpperCase();
    if (!ALLOWED_THREAD_STATUSES.has(nextStatus)) {
      return res.status(400).json({ error: 'Conversation status must be ACTIVE, RESOLVED or ARCHIVED.', code: 'INVALID_THREAD_STATUS' });
    }
    await audited(req, { category: 'COMMUNICATIONS', action: 'THREAD_STATUS_CHANGED', clientId: req.params.clientId, targetId: req.params.threadId, details: { status: nextStatus } }, tx => tx.query(`UPDATE taxguard_comm_threads SET status = $2 WHERE thread_id = $1 AND tenant_id = $3 AND client_id = $4 RETURNING thread_id`,
      [req.params.threadId, nextStatus, req.postgresAuth!.tenantId, req.params.clientId]), refuse(404, 'THREAD_NOT_FOUND', 'Thread not found.'));
    res.json({ updated: true });
  });

  // ===========================================================================
  // 4. Calendar, Scheduling, Legal Matters, Reassignment, Monitoring, Jobs, Search
  // ===========================================================================
  // No staff calendar is connected, so no free time is claimed and nothing can be held.
  router.get('/calendar/available-slots', (req, res) => {
    const date = sanitizeText(req.query.date || new Date().toISOString().slice(0, 10), 10);
    res.json({ date, timezone: 'America/New_York', slots: [], availableSlots: [], availability: 'NOT_CONFIGURED' });
  });

  router.get('/calendar/next-available', (_req, res) => {
    res.json({ found: false, date: null, availability: 'NOT_CONFIGURED' });
  });

  router.post('/calendar/hold-slot', authGuard, (_req, res) => {
    res.status(503).json({ error: 'Online time selection is not available. The practice will confirm a time with you.', code: 'CALENDAR_NOT_CONFIGURED' });
  });

  router.post('/calendar/book', authGuard, async (req, res) => {
    const appointmentId = newId('appt');
    const auth = req.postgresAuth!;
    const clientId: string | null = req.body?.clientId ? String(req.body.clientId) : auth.clientId;
    if (auth.role === 'client' && !clientId) return res.status(409).json({ error: 'Client profile required.', code: 'CLIENT_PROFILE_REQUIRED' });
    if (clientId && !(await assertClientAccess(db, req, res, clientId))) return;
    const startsAt = String(req.body?.startsAt ?? '');
    if (!Number.isFinite(Date.parse(startsAt)) || Date.parse(startsAt) <= Date.now()) {
      return res.status(400).json({ error: 'Choose a valid future time.', code: 'INVALID_APPOINTMENT_TIME' });
    }
    const title = requiredText(req.body?.title, 'title', 200);
    await audited(req, { category: 'SCHEDULING', action: 'APPOINTMENT_BOOKED', clientId, targetId: appointmentId }, tx => tx.query(
      `INSERT INTO taxguard_appointments (appointment_id, tenant_id, client_id, client_name, client_email, service_type_code, title, starts_at, ends_at, mode, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'CONFIRMED')`,
      [
        appointmentId,
        req.postgresAuth!.tenantId,
        clientId,
        auth.role === 'client' ? auth.name : sanitizeText(req.body?.clientName || auth.name, 160),
        auth.role === 'client' ? auth.email : sanitizeText(req.body?.clientEmail || auth.email, 254),
        sanitizeText(req.body?.serviceTypeCode || 'tax_consultation', 60),
        title,
        startsAt,
        sanitizeText(req.body?.endsAt || new Date(Date.parse(startsAt) + 3_600_000).toISOString(), 64),
        sanitizeText(req.body?.mode || 'VIDEO', 20),
      ],
    ));
    res.status(201).json({ booked: true, appointmentId, status: 'CONFIRMED' });
  });

  router.get('/calendar/appointments', authGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT appointment_id AS id, client_id AS "clientId", client_name AS "clientName", title,
              starts_at AS "startsAt", ends_at AS "endsAt", timezone, mode, status
       FROM taxguard_appointments WHERE tenant_id = $1
         AND (($3::boolean AND (client_id IS NULL OR ${assignedClientFilter('client_id', 2)})) OR (NOT $3::boolean AND client_id = $4))
       ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!), isStaffRole(req.postgresAuth!.role), req.postgresAuth!.clientId],
    );
    res.json({ appointments: rows.rows });
  });

  router.get('/scheduling/appointments', authGuard, staffGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT appointment_id AS "appointmentId", client_id AS "clientId", client_name AS "clientName",
              title, starts_at AS "startsAt", timezone, mode, status
       FROM taxguard_appointments WHERE tenant_id = $1 AND (client_id IS NULL OR ${assignedClientFilter('client_id', 2)}) ORDER BY starts_at ASC`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
    );
    res.json(rows.rows);
  });

  router.get('/scheduling/clients/:clientId/appointments', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const rows = await db.query(
      `SELECT appointment_id AS "appointmentId", client_id AS "clientId", title,
              starts_at AS "startsAt", timezone, mode, status
       FROM taxguard_appointments WHERE tenant_id = $1 AND client_id = $2 ORDER BY starts_at ASC`,
      [req.postgresAuth!.tenantId, req.params.clientId],
    );
    res.json(rows.rows);
  });

  // Legal matters & reassignment
  router.get('/legal-matters/disclaimer', (_req, res) => {
    res.json({
      version: '2026-01',
      text: 'Destria Tax Services, LLC provides tax and accounting services and coordinates with independent licensed legal counsel when requested.',
    });
  });

  router.get('/legal-matters/clients/:clientId/matters', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const rows = await db.query(
      `SELECT matter_id AS "matterId", category, title, summary, status, external_attorney AS "externalAttorney",
              law_firm AS "lawFirm", attorney_bar_number AS "attorneyBarNumber", filing_deadline AS "filingDeadline",
              version, updated_at::text AS "updatedAt", cancel_reason AS "cancelReason", documents_json AS documents
       FROM taxguard_legal_matters WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, req.params.clientId],
    );
    res.json(rows.rows);
  });

  router.post('/legal-matters/clients/:clientId/matters', authGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    if (!req.body?.disclaimerAcknowledged) return res.status(400).json({ error: 'Disclaimer required.', code: 'LEGAL_DISCLAIMER_REQUIRED' });
    const matterId = newId('lgm'), title = requiredText(req.body?.title, 'title', 200);
    await audited(req, { category: 'LEGAL', action: 'MATTER_OPENED', clientId, targetId: matterId, details: { disclaimerVersion: sanitizeText(req.body?.disclaimerVersion, 40) || null } }, tx => tx.query(
      `INSERT INTO taxguard_legal_matters (matter_id, tenant_id, client_id, category, title, summary)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [matterId, req.postgresAuth!.tenantId, clientId, requiredText(req.body?.category, 'category', 40), title, sanitizeText(req.body?.summary, 1000) || null],
    ));
    res.status(201).json({ matterId, status: 'INTAKE' });
  });

  router.get('/reassignment/clients/:clientId/requests', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const rows = await db.query(
      `SELECT request_id AS "requestId", client_id AS "clientId", reason, preferred_specialization AS "preferredSpecialization",
              status, created_at::text AS "createdAt"
       FROM taxguard_reassignment_requests WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId, req.params.clientId],
    );
    res.json(rows.rows);
  });

  router.post('/reassignment/clients/:clientId/requests', authGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    const requestId = newId('reas'), reason = requiredText(req.body?.reason, 'reason', 500);
    await audited(req, { category: 'ASSIGNMENT', action: 'REASSIGNMENT_REQUESTED', clientId: req.params.clientId, targetId: requestId }, tx => tx.query(
      `INSERT INTO taxguard_reassignment_requests (request_id, tenant_id, client_id, reason, preferred_specialization)
       VALUES ($1, $2, $3, $4, $5)`,
      [requestId, req.postgresAuth!.tenantId, req.params.clientId, reason, sanitizeText(req.body?.preferredSpecialization, 100) || null],
    ));
    res.status(201).json({ requestId, status: 'PENDING' });
  });

  // Monitoring & Jobs & Search & Practice Workload
  router.get('/monitoring/items', authGuard, async (req, res) => {
    const clientId = req.postgresAuth!.role === 'client' ? (req.postgresAuth!.clientId || undefined) : (req.query.clientId as string | undefined);
    if (req.postgresAuth!.role === 'client' && !clientId) return res.json({ items: [] });
    const items = await monitorService.listMonitoringItems(req.postgresAuth!.tenantId, clientId, req.query.taxYear !== undefined && req.query.taxYear !== '' ? taxYearFrom(req.query.taxYear) : undefined,
      isStaffRole(req.postgresAuth!.role) ? scopeUid(req.postgresAuth!) : null);
    res.json({ items });
  });

  router.post('/monitoring/notices', authGuard, staffGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || '');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const created = await monitorService.recordTaxNotice({
      tenantId: req.postgresAuth!.tenantId,
      clientId,
      taxYear: taxYearFrom(req.body?.taxYear),
      jurisdiction: requiredText(req.body?.jurisdiction, 'jurisdiction', 40),
      noticeCode: requiredText(req.body?.noticeCode, 'notice code', 40),
      title: requiredText(req.body?.title, 'title', 200),
      dueDate: requiredDate(req.body?.dueDate, 'due date'),
      statutoryDays: Number(req.body?.statutoryDays || 30),
      amountDue: req.body?.amountDue === undefined ? 0 : requiredAmount(req.body.amountDue, 'amount due'),
      actorUid: req.postgresAuth!.identityId,
      actorRole: req.postgresAuth!.role,
    });
    res.status(201).json(created);
  });

  router.post('/monitoring/items/:itemId/resolve', authGuard, staffGuard, async (req, res) => {
    try {
      const updated = await monitorService.resolveMonitoringItem({
        tenantId: req.postgresAuth!.tenantId,
        itemId: req.params.itemId,
        professionalUid: scopeUid(req.postgresAuth!),
        resolutionNotes: sanitizeText(req.body?.resolutionNotes, 1000),
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.json(updated);
    } catch (err: any) {
      sendRouteError(res, err);
    }
  });

  router.get('/jobs', authGuard, staffGuard, async (req, res) => {
    const status = req.query.status ? String(req.query.status) : null;
    const limit = Math.min(100, parsePositiveInt(req.query.limit, 25, 'INVALID_LIMIT')!);
    const offset = parseNonNegativeInt(req.query.offset, 0, 'INVALID_OFFSET', 10_000);
    const countRes = await db.query<{ cnt: string }>(
      status
        ? `SELECT COUNT(*)::text AS cnt FROM taxguard_durable_jobs WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 2)} AND status = $3`
        : `SELECT COUNT(*)::text AS cnt FROM taxguard_durable_jobs WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 2)}`,
      status ? [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!), status] : [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
    );
    const rows = await db.query(
      status
        ? `SELECT job_id AS id, job_type AS "jobType", client_id AS "clientId", case_id AS "caseId",
                  status, attempt_count AS "attemptCount", max_attempts AS "maxAttempts",
                  last_error_code AS "lastErrorCode", last_error_message AS "lastErrorMessage", created_at::text AS "createdAt"
           FROM taxguard_durable_jobs WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 2)} AND status = $3 ORDER BY created_at DESC LIMIT $4 OFFSET $5`
        : `SELECT job_id AS id, job_type AS "jobType", client_id AS "clientId", case_id AS "caseId",
                  status, attempt_count AS "attemptCount", max_attempts AS "maxAttempts",
                  last_error_code AS "lastErrorCode", last_error_message AS "lastErrorMessage", created_at::text AS "createdAt"
           FROM taxguard_durable_jobs WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 2)} ORDER BY created_at DESC LIMIT $3 OFFSET $4`,
      status ? [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!), status, limit, offset] : [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!), limit, offset],
    );
    res.json({ total: Number(countRes.rows[0]?.cnt || 0), jobs: rows.rows });
  });

  router.post('/jobs/:jobId/retry', authGuard, staffGuard, async (req, res) => {
    const upd = await audited(req, { category: 'OPERATIONS', action: 'JOB_RETRIED', clientId: null, targetId: req.params.jobId }, tx => tx.query(
      `UPDATE taxguard_durable_jobs SET status = 'pending', max_attempts = max_attempts + 1, updated_at = NOW()
       WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 2)} AND job_id = $3 AND status IN ('failed','dead_letter')
       RETURNING job_id AS id, job_type AS "jobType", status, attempt_count AS "attemptCount", max_attempts AS "maxAttempts", created_at::text AS "createdAt"`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!), req.params.jobId],
    ), refuse(404, 'JOB_NOT_FOUND', 'Retryable job not found.'));
    res.json(upd.rows[0]);
  });

  router.post('/jobs/:jobId/cancel', authGuard, staffGuard, async (req, res) => {
    const upd = await audited(req, { category: 'OPERATIONS', action: 'JOB_CANCELLED', clientId: null, targetId: req.params.jobId }, tx => tx.query(
      `UPDATE taxguard_durable_jobs SET status = 'cancelled', updated_at = NOW()
       WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 2)} AND job_id = $3 AND status IN ('pending','leased')
       RETURNING job_id AS id, job_type AS "jobType", status, attempt_count AS "attemptCount", max_attempts AS "maxAttempts", created_at::text AS "createdAt"`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!), req.params.jobId],
    ), refuse(404, 'JOB_NOT_FOUND', 'Cancellable job not found.'));
    res.json(upd.rows[0]);
  });

  router.get('/practice/search', authGuard, staffGuard, async (req, res) => {
    const q = sanitizeText(req.query.q || '', 100);
    if (q.length < 2) return res.status(400).json({ error: 'Query must be at least 2 characters.' });
    const pattern = `%${q.toLowerCase()}%`;
    const [clients, cases, reqs] = await Promise.all([
      db.query<{ id: string; label: string; client_id: string; status: string }>(
        `SELECT client_id AS id, legal_name AS label, client_id, onboarding_status AS status
         FROM taxguard_clients WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 3)} AND (LOWER(legal_name) LIKE $2 OR LOWER(client_id) LIKE $2 OR LOWER(email) LIKE $2) LIMIT 20`,
        [req.postgresAuth!.tenantId, pattern, scopeUid(req.postgresAuth!)],
      ),
      db.query<{ id: string; label: string; client_id: string; tax_year: number; status: string }>(
        `SELECT case_id AS id, ('Stage ' || active_stage::text || ' Case') AS label, client_id, tax_year, case_status AS status
         FROM taxguard_workflow_cases WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 3)} AND (LOWER(case_id) LIKE $2 OR LOWER(client_id) LIKE $2) LIMIT 20`,
        [req.postgresAuth!.tenantId, pattern, scopeUid(req.postgresAuth!)],
      ),
      db.query<{ id: string; label: string; client_id: string; tax_year: number; status: string }>(
        `SELECT request_id AS id, title AS label, client_id, tax_year, status
         FROM taxguard_document_requests WHERE tenant_id = $1 AND ${assignedClientFilter('client_id', 3)} AND (LOWER(title) LIKE $2 OR LOWER(client_id) LIKE $2) LIMIT 20`,
        [req.postgresAuth!.tenantId, pattern, scopeUid(req.postgresAuth!)],
      ),
    ]);
    const matches = [
      ...clients.rows.map((r) => ({ entityType: 'client', id: r.id, label: r.label, clientId: r.client_id, taxYear: null, status: r.status })),
      ...cases.rows.map((r) => ({ entityType: 'case', id: r.id, label: r.label, clientId: r.client_id, taxYear: r.tax_year, status: r.status })),
      ...reqs.rows.map((r) => ({ entityType: 'document_request', id: r.id, label: r.label, clientId: r.client_id, taxYear: r.tax_year, status: r.status })),
    ];
    res.json({ query: q, totalMatches: matches.length, matches });
  });

  router.get('/practice/operations-queue', authGuard, staffGuard, async (req, res) => {
    const cases = await db.query(
      `SELECT w.case_id AS "caseId", w.client_id AS "clientId", c.legal_name AS "clientName",
              w.engagement_id AS "engagementId", w.tax_year AS "taxYear", w.active_stage AS "activeStage",
              w.case_status AS "caseStatus", w.preparer_uid AS "preparerUid", w.reviewer_uid AS "reviewerUid",
              w.row_version AS "rowVersion", w.updated_at::text AS "updatedAt"
       FROM taxguard_workflow_cases w
       JOIN taxguard_clients c ON c.client_id = w.client_id
       WHERE w.tenant_id = $1 AND ${assignedClientFilter('w.client_id', 2)}
       ORDER BY w.updated_at DESC`,
      [req.postgresAuth!.tenantId, scopeUid(req.postgresAuth!)],
    );
    res.json({ items: cases.rows });
  });

  router.get('/practice/team-workload', authGuard, staffGuard, async (req, res) => {
    const staff = await db.query<{
      id: string;
      name: string;
      email: string;
      role: string;
      assigned_cases: string;
    }>(
      `SELECT i.id, i.name, i.email, i.role,
              COUNT(w.case_id)::text AS assigned_cases
       FROM taxguard_identities i
       LEFT JOIN taxguard_workflow_cases w ON (w.preparer_uid = i.id OR w.reviewer_uid = i.id) AND w.case_status = 'ACTIVE'
       WHERE i.tenant_id = $1 AND i.role <> 'client'
       GROUP BY i.id, i.name, i.email, i.role
       ORDER BY i.role ASC`,
      [req.postgresAuth!.tenantId],
    );
    const escalations = await monitorService.listMonitoringItems(req.postgresAuth!.tenantId, undefined, undefined, scopeUid(req.postgresAuth!));
    res.json({ staff: staff.rows.map((s) => ({ ...s, assignedCases: Number(s.assigned_cases) })), escalations });
  });

  router.post('/practice/cases/:caseId/reassign', authGuard, staffGuard, async (req, res) => {
    const auth = req.postgresAuth!;
    if (!canAssignCases(auth.role)) return res.status(403).json({ error: 'Only a manager assigns cases.', code: 'ASSIGNMENT_FORBIDDEN' });
    const requested = { preparer: req.body?.preparerUid as unknown, reviewer: req.body?.reviewerUid as unknown };
    if (!requested.preparer && !requested.reviewer) return res.status(400).json({ error: 'Name a preparer or a reviewer.', code: 'ASSIGNMENT_REQUIRED' });
    await db.withTransaction(async (tx) => {
      const current = (await tx.query<{ preparer_uid: string | null; reviewer_uid: string | null; client_id: string; row_version: number }>(
        `SELECT preparer_uid, reviewer_uid, client_id, row_version FROM taxguard_workflow_cases WHERE tenant_id = $1 AND case_id = $2 FOR UPDATE`,
        [auth.tenantId, req.params.caseId])).rows[0];
      if (!current) throw refuse(404, 'CASE_NOT_FOUND', 'Case not found.');
      if (req.body?.rowVersion !== undefined && current.row_version !== Number(req.body.rowVersion)) throw refuse(409, 'ROW_VERSION_CONFLICT', 'Case changed concurrently.');
      const next = { preparer: String(requested.preparer || current.preparer_uid || ''), reviewer: String(requested.reviewer || current.reviewer_uid || '') };
      if (next.preparer && next.preparer === next.reviewer) {
        throw refuse(400, 'MAKER_CHECKER_CONFLICT', 'Preparer and Independent Reviewer must be distinct professionals.');
      }
      const people = await tx.query<{ id: string; role: string }>(
        `SELECT id, role FROM taxguard_identities WHERE tenant_id = $1 AND id = ANY($2::text[]) AND status = 'active'`, [auth.tenantId, [next.preparer, next.reviewer]]);
      const roleOf = new Map(people.rows.map((r) => [r.id, r.role]));
      if ((requested.preparer && !isStaffRole(roleOf.get(next.preparer))) || (requested.reviewer && !isReviewerRole(roleOf.get(next.reviewer)))) {
        throw refuse(400, 'INVALID_ASSIGNEE', 'The assignee must be an active professional of this firm with a suitable role.');
      }
      await tx.query(
        `UPDATE taxguard_workflow_cases SET preparer_uid = NULLIF($3, ''), reviewer_uid = NULLIF($4, ''), row_version = row_version + 1, updated_at = NOW()
         WHERE tenant_id = $1 AND case_id = $2`, [auth.tenantId, req.params.caseId, next.preparer, next.reviewer]);
      await appendAuditLog(tx, { tenantId: auth.tenantId, category: 'WORKFLOW', action: 'CASE_REASSIGNED', actorUid: auth.identityId, actorRole: auth.role,
        clientId: current.client_id, caseId: req.params.caseId, details: { from: { preparer: current.preparer_uid, reviewer: current.reviewer_uid }, to: next } });
    });
    res.json({ updated: true });
  });

  return router;
}
