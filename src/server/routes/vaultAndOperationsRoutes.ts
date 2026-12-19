import express, { Router } from 'express';
import type { DbClient } from '../db/postgres';
import { assertClientAccess, requireAuth, requireStaff } from '../middleware/authMiddleware';
import { appendAuditLog, recordSecurityEvent } from '../audit/auditService';
import { MonitoringAndRolloverService } from '../operations/monitoringAndRolloverService';
import { newId, sanitizeText, sha256Hex } from '../security/authSecurity';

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
        fileName: sanitizeText(filenameMatch[1] || 'document.pdf', 180),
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
  return { clean: true };
}

export function createVaultAndOperationsRouter(db: DbClient): Router {
  const router = Router();
  const authGuard = requireAuth(db);
  const staffGuard = requireStaff(db);
  const monitorService = new MonitoringAndRolloverService(db);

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
    const clientId = String(req.query.clientId || req.postgresAuth!.clientId || 'CLIENT-1001');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const taxYear = req.query.taxYear ? Number(req.query.taxYear) : null;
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
      let fileName = sanitizeText(req.body?.fileName || 'tax_document.pdf', 180);
      let mimeType = sanitizeText(req.body?.mimeType || 'application/pdf', 120).toLowerCase();
      let category = sanitizeText(req.body?.category || 'income', 50);
      let taxYear = Number(req.body?.taxYear || 2025);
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
        taxYear = Number(parsed.fields.taxYear || taxYear);
        engagementId = sanitizeText(parsed.fields.engagementId || `eng_${taxYear}_${clientId}`, 80);
        documentId = sanitizeText(parsed.fields.documentId || '', 80);
      } else {
        const contentB64 = String(req.body?.contentBase64 || '');
        fileBuffer = contentB64
          ? Buffer.from(contentB64, 'base64')
          : Buffer.from(String(req.body?.content || 'TaxGuard PDF content'), 'utf8');
      }

      const scan = scanUploadBuffer(fileName, mimeType, fileBuffer);
      const docId = documentId || newId('doc');
      const verRes = await db.query<{ max_ver: number }>(
        `SELECT COALESCE(MAX(version), 0)::integer AS max_ver FROM taxguard_documents WHERE document_id = $1`,
        [docId],
      );
      const nextVersion = Number(verRes.rows[0]?.max_ver || 0) + 1;
      const sha = sha256Hex(fileBuffer);
      const storageKey = `vault/${req.postgresAuth!.tenantId}/${clientId}/${taxYear}/${docId}/v${nextVersion}/${fileName}`;

      if (!scan.clean) {
        await db.query(
          `INSERT INTO taxguard_documents (
             document_id, version, tenant_id, client_id, engagement_id, tax_year, category,
             file_name, mime_type, size_bytes, sha256_hash, storage_key, status,
             quarantine_status, scan_result, client_reason, uploaded_by, uploader_role
           )
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, 'REJECTED_MALWARE', 'QUARANTINED', $13, $13, $14, $15)`,
          [
            docId, nextVersion, req.postgresAuth!.tenantId, clientId, engagementId, taxYear, category,
            fileName, mimeType, fileBuffer.byteLength, sha, storageKey, scan.reason, req.postgresAuth!.identityId, req.postgresAuth!.role,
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

      await db.withTransaction(async (tx) => {
        if (nextVersion > 1) {
          await tx.query(
            `UPDATE taxguard_documents SET status = 'SUPERSEDED', row_version = row_version + 1 WHERE document_id = $1 AND version < $2`,
            [docId, nextVersion],
          );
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
       WHERE d.tenant_id = $1 AND d.status IN ('PENDING_REVIEW','SCAN_PENDING')
       ORDER BY d.created_at ASC`,
      [req.postgresAuth!.tenantId],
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
    const version = Number(req.query.version || 1);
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
      [req.postgresAuth!.tenantId, documentId, req.query.version ?? null, req.query.clientId ?? null],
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
    const { decision, verifiedValue } = req.body || {};
    await db.query(
      `UPDATE taxguard_evidence_extractions
       SET decision = $2, verified_value = $3::jsonb, verified_by = $4, verified_at = NOW()
       WHERE tenant_id = $1 AND client_id = $5 AND field_id = $6`,
      [req.postgresAuth!.tenantId, decision || 'ACCEPTED', JSON.stringify(verifiedValue ?? null), req.postgresAuth!.identityId, clientId, fieldId],
    );
    res.json({ fieldId, decision: decision || 'ACCEPTED' });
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
    const nextStatus = statusMap[String(decision)] || 'VERIFIED';

    const cur = await db.query<{ row_version: number; uploaded_by: string }>(
      `SELECT row_version, uploaded_by FROM taxguard_documents
       WHERE tenant_id = $1 AND client_id = $2 AND document_id = $3 AND version = $4 LIMIT 1`,
      [req.postgresAuth!.tenantId, clientId, documentId, Number(version || 1)],
    );
    if (cur.rows.length === 0) return res.status(404).json({ error: 'Document version not found.' });
    if (rowVersion !== undefined && cur.rows[0].row_version !== Number(rowVersion)) {
      return res.status(409).json({ error: 'Document changed concurrently.', code: 'ROW_VERSION_CONFLICT' });
    }

    await db.query(
      `UPDATE taxguard_documents
       SET status = $5, client_reason = COALESCE($6, client_reason), reviewed_by = $7, reviewed_at = NOW(),
           row_version = row_version + 1, updated_at = NOW()
       WHERE document_id = $1 AND version = $2 AND tenant_id = $3 AND client_id = $4`,
      [documentId, Number(version || 1), req.postgresAuth!.tenantId, clientId, nextStatus, clientReason ? sanitizeText(clientReason, 500) : null, req.postgresAuth!.identityId],
    );

    await appendAuditLog(db, {
      tenantId: req.postgresAuth!.tenantId,
      category: 'DOCUMENT',
      action: `DOCUMENT_${nextStatus}`,
      actorUid: req.postgresAuth!.identityId,
      actorRole: req.postgresAuth!.role,
      clientId,
      targetId: documentId,
    });
    res.json({ documentId, version: Number(version || 1), status: nextStatus });
  });

  // ===========================================================================
  // 2. Document Requests & Client Notifications
  // ===========================================================================
  router.get('/document-requests/missing', authGuard, staffGuard, async (req, res) => {
    const taxYear = req.query.taxYear ? Number(req.query.taxYear) : null;
    const rows = await db.query(
      taxYear
        ? `SELECT r.request_id AS "requestId", r.client_id AS "clientId", c.legal_name AS "clientName",
                  r.engagement_id AS "engagementId", r.tax_year AS "taxYear", r.title, r.category,
                  r.required, r.due_date AS "dueDate", r.instructions, r.status, r.row_version AS "rowVersion"
           FROM taxguard_document_requests r
           JOIN taxguard_clients c ON c.client_id = r.client_id
           WHERE r.tenant_id = $1 AND r.status IN ('OPEN','REQUESTED','SUBMITTED') AND r.tax_year = $2
           ORDER BY r.due_date ASC NULLS LAST`
        : `SELECT r.request_id AS "requestId", r.client_id AS "clientId", c.legal_name AS "clientName",
                  r.engagement_id AS "engagementId", r.tax_year AS "taxYear", r.title, r.category,
                  r.required, r.due_date AS "dueDate", r.instructions, r.status, r.row_version AS "rowVersion"
           FROM taxguard_document_requests r
           JOIN taxguard_clients c ON c.client_id = r.client_id
           WHERE r.tenant_id = $1 AND r.status IN ('OPEN','REQUESTED','SUBMITTED')
           ORDER BY r.due_date ASC NULLS LAST`,
      taxYear ? [req.postgresAuth!.tenantId, taxYear] : [req.postgresAuth!.tenantId],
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
    const templateId = newId('tpl');
    await db.query(
      `INSERT INTO taxguard_checklist_templates (template_id, tenant_id, name, status, version, items_json)
       VALUES ($1, $2, $3, 'ACTIVE', 1, $4::jsonb)`,
      [templateId, req.postgresAuth!.tenantId, sanitizeText(req.body?.name || 'Custom Checklist', 160), JSON.stringify(req.body?.items || [])],
    );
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
    const requestId = newId('req');
    await db.query(
      `INSERT INTO taxguard_document_requests (
         request_id, tenant_id, client_id, engagement_id, tax_year, title, category, required, due_date, instructions, status
       )
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'OPEN')`,
      [
        requestId,
        req.postgresAuth!.tenantId,
        clientId,
        req.body?.engagementId || `eng_${req.body?.taxYear || 2025}_${clientId}`,
        Number(req.body?.taxYear || 2025),
        sanitizeText(req.body?.title || 'Tax Document Request', 200),
        sanitizeText(req.body?.category || 'income', 50),
        req.body?.required !== false,
        req.body?.dueDate || null,
        sanitizeText(req.body?.instructions || '', 1000),
      ],
    );
    res.status(201).json({ requestId, status: 'OPEN' });
  });

  router.post('/document-requests/clients/:clientId/:requestId/link', authGuard, async (req, res) => {
    const { clientId, requestId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    await db.query(
      `UPDATE taxguard_document_requests
       SET linked_document_id = $2, linked_version = $3, status = 'SUBMITTED', row_version = row_version + 1, updated_at = NOW()
       WHERE request_id = $1 AND client_id = $4`,
      [requestId, req.body?.documentId, Number(req.body?.version || 1), clientId],
    );
    res.json({ linked: true, status: 'SUBMITTED' });
  });

  router.post('/document-requests/clients/:clientId/:requestId/remind', authGuard, staffGuard, async (req, res) => {
    const { clientId, requestId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    await db.query(
      `INSERT INTO taxguard_notifications (notification_id, tenant_id, client_id, category, kind, title, message, request_id)
       VALUES ($1, $2, $3, 'DOCUMENTS', 'REMINDER', 'Document Upload Reminder', 'Please upload the requested tax document at your earliest convenience.', $4)`,
      [newId('ntf'), req.postgresAuth!.tenantId, clientId, requestId],
    );
    res.json({ reminded: true });
  });

  router.post('/document-requests/clients/:clientId/:requestId/resolve', authGuard, staffGuard, async (req, res) => {
    const { clientId, requestId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const action = String(req.body?.action || 'FULFILLED').toUpperCase();
    const status = action === 'WAIVE' || action === 'WAIVED' ? 'WAIVED' : action === 'CANCEL' ? 'CANCELLED' : 'FULFILLED';
    await db.query(
      `UPDATE taxguard_document_requests
       SET status = $2, resolution_reason = $3, row_version = row_version + 1, updated_at = NOW()
       WHERE request_id = $1 AND client_id = $4`,
      [requestId, status, sanitizeText(req.body?.reason || 'Verified complete', 500), clientId],
    );
    res.json({ requestId, status });
  });

  router.post('/document-requests/clients/:clientId/apply-template', authGuard, staffGuard, async (req, res) => {
    const { clientId } = req.params;
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const tpl = await db.query<{ items_json: Array<{ title: string; category: string; required: boolean }> }>(
      `SELECT items_json FROM taxguard_checklist_templates WHERE template_id = $1 LIMIT 1`,
      [req.body?.templateId || 'tpl_std_1040'],
    );
    const items = tpl.rows[0]?.items_json || [];
    for (const item of items) {
      await db.query(
        `INSERT INTO taxguard_document_requests (request_id, tenant_id, client_id, engagement_id, tax_year, title, category, required, due_date, status)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'OPEN')`,
        [newId('req'), req.postgresAuth!.tenantId, clientId, req.body?.engagementId || `eng_${req.body?.taxYear || 2025}_${clientId}`, Number(req.body?.taxYear || 2025), item.title, item.category, item.required, req.body?.dueDate || null],
      );
    }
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
    await db.query(
      `INSERT INTO taxguard_notification_preferences (client_id, category, in_app, mandatory, version)
       VALUES ($1, $2, $3, FALSE, 1)
       ON CONFLICT (client_id, category) DO UPDATE SET in_app = $3, version = taxguard_notification_preferences.version + 1`,
      [req.params.clientId, sanitizeText(req.body?.category || 'BILLING', 40), Boolean(req.body?.enabled)],
    );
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
       FROM taxguard_comm_threads WHERE tenant_id = $1 ORDER BY last_message_at DESC`,
      [req.postgresAuth!.tenantId],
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
    await db.query(
      `INSERT INTO taxguard_comm_messages (message_id, thread_id, tenant_id, client_id, body, sender_uid, sender_role, sender_name, visibility)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
      [messageId, threadId, req.postgresAuth!.tenantId, clientId, sanitizeText(req.body?.body, 4000), req.postgresAuth!.identityId, req.postgresAuth!.role, req.postgresAuth!.name, visibility],
    );
    await db.query(`UPDATE taxguard_comm_threads SET last_message_at = NOW(), awaiting_staff_reply = $2 WHERE thread_id = $1`, [threadId, req.postgresAuth!.role === 'client']);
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
    await db.query(`UPDATE taxguard_comm_threads SET unread = 0 WHERE thread_id = $1`, [req.params.threadId]);
    res.json({ read: true });
  });

  router.post('/communications/clients/:clientId/threads/:threadId/status', authGuard, staffGuard, async (req, res) => {
    if (!(await assertClientAccess(db, req, res, req.params.clientId))) return;
    await db.query(`UPDATE taxguard_comm_threads SET status = $2 WHERE thread_id = $1`, [req.params.threadId, sanitizeText(req.body?.status || 'CLOSED', 32)]);
    res.json({ updated: true });
  });

  // ===========================================================================
  // 4. Calendar, Scheduling, Legal Matters, Reassignment, Monitoring, Jobs, Search
  // ===========================================================================
  router.get('/calendar/available-slots', (req, res) => {
    const date = sanitizeText(req.query.date || new Date().toISOString().slice(0, 10), 10);
    res.json({
      date,
      timezone: 'America/New_York',
      slots: ['09:30', '11:00', '13:30', '15:00', '16:30'].map((t) => ({
        startsAt: `${date}T${t}:00-05:00`,
        endsAt: `${date}T${t}:00-05:00`,
        label: `${t} EST`,
        available: true,
      })),
    });
  });

  router.get('/calendar/next-available', (req, res) => {
    const date = sanitizeText(req.query.date || new Date().toISOString().slice(0, 10), 10);
    res.json({ date, nextSlot: `${date}T11:00:00-05:00` });
  });

  router.post('/calendar/hold-slot', authGuard, async (req, res) => {
    res.json({ held: true, holdId: newId('hold'), expiresAt: new Date(Date.now() + 10 * 60_000).toISOString() });
  });

  router.post('/calendar/book', authGuard, async (req, res) => {
    const appointmentId = newId('appt');
    const clientId = req.body?.clientId || req.postgresAuth!.clientId || null;
    await db.query(
      `INSERT INTO taxguard_appointments (appointment_id, tenant_id, client_id, client_name, client_email, service_type_code, title, starts_at, ends_at, mode, status)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, 'CONFIRMED')`,
      [
        appointmentId,
        req.postgresAuth!.tenantId,
        clientId,
        sanitizeText(req.body?.clientName || req.postgresAuth!.name, 160),
        sanitizeText(req.body?.clientEmail || req.postgresAuth!.email, 254),
        sanitizeText(req.body?.serviceTypeCode || 'tax_consultation', 60),
        sanitizeText(req.body?.title || 'CPA Advisory Consultation', 200),
        sanitizeText(req.body?.startsAt || new Date(Date.now() + 86_400_000).toISOString(), 64),
        sanitizeText(req.body?.endsAt || new Date(Date.now() + 90_000_000).toISOString(), 64),
        sanitizeText(req.body?.mode || 'VIDEO', 20),
      ],
    );
    res.status(201).json({ booked: true, appointmentId, status: 'CONFIRMED' });
  });

  router.get('/calendar/appointments', authGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT appointment_id AS id, client_id AS "clientId", client_name AS "clientName", title,
              starts_at AS "startsAt", ends_at AS "endsAt", timezone, mode, status
       FROM taxguard_appointments WHERE tenant_id = $1 ORDER BY created_at DESC`,
      [req.postgresAuth!.tenantId],
    );
    res.json({ appointments: rows.rows });
  });

  router.get('/scheduling/appointments', authGuard, staffGuard, async (req, res) => {
    const rows = await db.query(
      `SELECT appointment_id AS "appointmentId", client_id AS "clientId", client_name AS "clientName",
              title, starts_at AS "startsAt", timezone, mode, status
       FROM taxguard_appointments WHERE tenant_id = $1 ORDER BY starts_at ASC`,
      [req.postgresAuth!.tenantId],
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
    const matterId = newId('lgm');
    await db.query(
      `INSERT INTO taxguard_legal_matters (matter_id, tenant_id, client_id, category, title, summary)
       VALUES ($1, $2, $3, $4, $5, $6)`,
      [matterId, req.postgresAuth!.tenantId, clientId, sanitizeText(req.body?.category || 'estate_trust', 40), sanitizeText(req.body?.title, 200), sanitizeText(req.body?.summary, 1000) || null],
    );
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
    const requestId = newId('reas');
    await db.query(
      `INSERT INTO taxguard_reassignment_requests (request_id, tenant_id, client_id, reason, preferred_specialization)
       VALUES ($1, $2, $3, $4, $5)`,
      [requestId, req.postgresAuth!.tenantId, req.params.clientId, sanitizeText(req.body?.reason, 500), sanitizeText(req.body?.preferredSpecialization, 100) || null],
    );
    res.status(201).json({ requestId, status: 'PENDING' });
  });

  // Monitoring & Jobs & Search & Practice Workload
  router.get('/monitoring/items', authGuard, async (req, res) => {
    const clientId = req.postgresAuth!.role === 'client' ? (req.postgresAuth!.clientId || undefined) : (req.query.clientId as string | undefined);
    const items = await monitorService.listMonitoringItems(req.postgresAuth!.tenantId, clientId, req.query.taxYear ? Number(req.query.taxYear) : undefined);
    res.json({ items });
  });

  router.post('/monitoring/notices', authGuard, staffGuard, async (req, res) => {
    const clientId = String(req.body?.clientId || '');
    if (!(await assertClientAccess(db, req, res, clientId))) return;
    const created = await monitorService.recordTaxNotice({
      tenantId: req.postgresAuth!.tenantId,
      clientId,
      taxYear: Number(req.body?.taxYear || 2025),
      jurisdiction: sanitizeText(req.body?.jurisdiction || 'IRS', 40),
      noticeCode: sanitizeText(req.body?.noticeCode || 'CP2000', 40),
      title: sanitizeText(req.body?.title || 'Notice Review Required', 200),
      dueDate: sanitizeText(req.body?.dueDate || new Date(Date.now() + 25 * 86_400_000).toISOString().slice(0, 10), 10),
      statutoryDays: Number(req.body?.statutoryDays || 30),
      amountDue: Number(req.body?.amountDue || 0),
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
        resolutionNotes: sanitizeText(req.body?.resolutionNotes, 1000),
        actorUid: req.postgresAuth!.identityId,
        actorRole: req.postgresAuth!.role,
      });
      res.json(updated);
    } catch (err: any) {
      res.status(err.status || 400).json({ error: err.message, code: err.code });
    }
  });

  router.get('/jobs', authGuard, staffGuard, async (req, res) => {
    const status = req.query.status ? String(req.query.status) : null;
    const limit = Math.min(100, Number(req.query.limit || 25));
    const offset = Math.max(0, Number(req.query.offset || 0));
    const countRes = await db.query<{ cnt: string }>(
      status
        ? `SELECT COUNT(*)::text AS cnt FROM taxguard_durable_jobs WHERE tenant_id = $1 AND status = $2`
        : `SELECT COUNT(*)::text AS cnt FROM taxguard_durable_jobs WHERE tenant_id = $1`,
      status ? [req.postgresAuth!.tenantId, status] : [req.postgresAuth!.tenantId],
    );
    const rows = await db.query(
      status
        ? `SELECT job_id AS id, job_type AS "jobType", client_id AS "clientId", case_id AS "caseId",
                  status, attempt_count AS "attemptCount", max_attempts AS "maxAttempts",
                  last_error_code AS "lastErrorCode", last_error_message AS "lastErrorMessage", created_at::text AS "createdAt"
           FROM taxguard_durable_jobs WHERE tenant_id = $1 AND status = $2 ORDER BY created_at DESC LIMIT $3 OFFSET $4`
        : `SELECT job_id AS id, job_type AS "jobType", client_id AS "clientId", case_id AS "caseId",
                  status, attempt_count AS "attemptCount", max_attempts AS "maxAttempts",
                  last_error_code AS "lastErrorCode", last_error_message AS "lastErrorMessage", created_at::text AS "createdAt"
           FROM taxguard_durable_jobs WHERE tenant_id = $1 ORDER BY created_at DESC LIMIT $2 OFFSET $3`,
      status ? [req.postgresAuth!.tenantId, status, limit, offset] : [req.postgresAuth!.tenantId, limit, offset],
    );
    res.json({ total: Number(countRes.rows[0]?.cnt || 0), jobs: rows.rows });
  });

  router.post('/jobs/:jobId/retry', authGuard, staffGuard, async (req, res) => {
    const upd = await db.query(
      `UPDATE taxguard_durable_jobs SET status = 'pending', max_attempts = max_attempts + 1, updated_at = NOW()
       WHERE tenant_id = $1 AND job_id = $2 AND status IN ('failed','dead_letter')
       RETURNING job_id AS id, job_type AS "jobType", status, attempt_count AS "attemptCount", max_attempts AS "maxAttempts", created_at::text AS "createdAt"`,
      [req.postgresAuth!.tenantId, req.params.jobId],
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'Retryable job not found.' });
    res.json(upd.rows[0]);
  });

  router.post('/jobs/:jobId/cancel', authGuard, staffGuard, async (req, res) => {
    const upd = await db.query(
      `UPDATE taxguard_durable_jobs SET status = 'cancelled', updated_at = NOW()
       WHERE tenant_id = $1 AND job_id = $2 AND status IN ('pending','leased')
       RETURNING job_id AS id, job_type AS "jobType", status, attempt_count AS "attemptCount", max_attempts AS "maxAttempts", created_at::text AS "createdAt"`,
      [req.postgresAuth!.tenantId, req.params.jobId],
    );
    if (upd.rows.length === 0) return res.status(404).json({ error: 'Cancellable job not found.' });
    res.json(upd.rows[0]);
  });

  router.get('/practice/search', authGuard, staffGuard, async (req, res) => {
    const q = sanitizeText(req.query.q || '', 100);
    if (q.length < 2) return res.status(400).json({ error: 'Query must be at least 2 characters.' });
    const pattern = `%${q.toLowerCase()}%`;
    const [clients, cases, reqs] = await Promise.all([
      db.query<{ id: string; label: string; client_id: string; status: string }>(
        `SELECT client_id AS id, legal_name AS label, client_id, onboarding_status AS status
         FROM taxguard_clients WHERE tenant_id = $1 AND (LOWER(legal_name) LIKE $2 OR LOWER(client_id) LIKE $2 OR LOWER(email) LIKE $2) LIMIT 20`,
        [req.postgresAuth!.tenantId, pattern],
      ),
      db.query<{ id: string; label: string; client_id: string; tax_year: number; status: string }>(
        `SELECT case_id AS id, ('Stage ' || active_stage::text || ' Case') AS label, client_id, tax_year, case_status AS status
         FROM taxguard_workflow_cases WHERE tenant_id = $1 AND (LOWER(case_id) LIKE $2 OR LOWER(client_id) LIKE $2) LIMIT 20`,
        [req.postgresAuth!.tenantId, pattern],
      ),
      db.query<{ id: string; label: string; client_id: string; tax_year: number; status: string }>(
        `SELECT request_id AS id, title AS label, client_id, tax_year, status
         FROM taxguard_document_requests WHERE tenant_id = $1 AND (LOWER(title) LIKE $2 OR LOWER(client_id) LIKE $2) LIMIT 20`,
        [req.postgresAuth!.tenantId, pattern],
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
       WHERE w.tenant_id = $1
       ORDER BY w.updated_at DESC`,
      [req.postgresAuth!.tenantId],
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
    const escalations = await monitorService.listMonitoringItems(req.postgresAuth!.tenantId);
    res.json({ staff: staff.rows.map((s) => ({ ...s, assignedCases: Number(s.assigned_cases) })), escalations });
  });

  router.post('/practice/cases/:caseId/reassign', authGuard, staffGuard, async (req, res) => {
    const { preparerUid, reviewerUid } = req.body || {};
    if (preparerUid && reviewerUid && preparerUid === reviewerUid) {
      return res.status(400).json({ error: 'Preparer and Independent Reviewer must be distinct professionals.', code: 'MAKER_CHECKER_CONFLICT' });
    }
    await db.query(
      `UPDATE taxguard_workflow_cases
       SET preparer_uid = COALESCE($2, preparer_uid),
           reviewer_uid = COALESCE($3, reviewer_uid),
           row_version = row_version + 1, updated_at = NOW()
       WHERE tenant_id = $1 AND case_id = $4`,
      [req.postgresAuth!.tenantId, preparerUid || null, reviewerUid || null, req.params.caseId],
    );
    res.json({ updated: true });
  });

  return router;
}
