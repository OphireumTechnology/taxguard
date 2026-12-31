/** Browser client for /api/vault (secure document vault). */
import { clearStoredToken, getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export class VaultRequestError extends Error {
  constructor(public readonly status: number, public readonly code?: string) { super(code || 'VAULT_REQUEST_FAILED'); }
}
export interface VaultDocument { documentId: string; version: number; clientId: string; engagementId: string; taxYear: number; caseId: string | null; category: string;
  fileName: string; mimeType: string; sizeBytes: number; status: string; quarantineStatus: string; uploadedBy: string; uploaderRole: string; reviewedBy: string | null;
  reviewNote: string | null; clientReason?: string | null; createdAt: string; rowVersion: number; clientName?: string; canReview?: boolean; undecidedProposals?: number }
export interface VaultExtraction { fieldId: string; version: number; fieldKey: string; proposedValue: unknown; confidence: number; provider: string; decision: string | null; verifiedValue: unknown }
export interface VaultFact { recordId: string; taxYear: number; category: string; subcategory: string; description: string; sourceDocumentId: string | null; sourceDocumentName: string | null;
  sourceDocumentVersion: number | null; sourceDocumentSha256: string | null; sourceExtractionId: string | null; supersedesRecordId: string | null;
  invalidationReason: string | null; invalidatedAt: string | null; invalidatedBy: string | null; normalizedValue: number; status: 'PROPOSED' | 'RECORDED' | 'DISPUTED' | 'SUPERSEDED';
  certifiedBy: string | null; certifiedAt: string | null; rowVersion: number }
export const DOCUMENT_CATEGORIES = ['income', 'deductions', 'identity', 'prior_return', 'business_records', 'bank_statement', 'correspondence', 'engagement', 'other'] as const;
export const ACCEPTED_TYPES = ['application/pdf', 'image/jpeg', 'image/png', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', 'text/csv'];
export const MAX_UPLOAD_BYTES = 26_214_400;
export const newVaultKey = () => 'vault-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36) + Math.random().toString(36).slice(2));

async function send<T>(method: 'GET' | 'POST', path: string, read: (response: Response) => Promise<T>, body?: BodyInit, headers: Record<string, string> = {}): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new VaultRequestError(401, 'AUTH_REQUIRED');
  const response = await fetch(apiEndpoint('/api/vault' + path), { method, cache: 'no-store', credentials: 'omit', headers: { Authorization: `Bearer ${token}`, ...headers }, ...(body ? { body } : {}) });
  const answer = response.ok ? await read(response) : null, data = response.ok ? null : await response.json().catch(() => null);
  if (getStoredToken() !== token) throw new VaultRequestError(409, 'SESSION_CHANGED');
  if (!response.ok) {
    if (response.status === 401 || response.status === 403 && data?.code === 'STAFF_MFA_REQUIRED') { clearStoredToken(); if (typeof window !== 'undefined') window.dispatchEvent(new Event('taxguard:session-expired')); }
    throw new VaultRequestError(response.status, typeof data?.code === 'string' ? data.code : undefined);
  }
  return answer as T;
}
const request = <T>(method: 'GET' | 'POST', path: string, body?: BodyInit, headers?: Record<string, string>) => send<T>(method, path, async response => {
  const data = await response.json().catch(() => null);
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw new VaultRequestError(502, 'INVALID_VAULT_RESPONSE');
  return data as T;
}, body, headers);
const c = (clientId: string) => '/clients/' + encodeURIComponent(clientId);
const json = (body: unknown) => ({ body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } });
export const vaultService = {
  uploadTargets: (clientId: string) => request<{ items: Array<{ engagementId: string; title: string; taxYear: number }> }>('GET', c(clientId) + '/upload-targets'),
  list: (clientId: string, taxYear?: number) => request<{ items: VaultDocument[] }>('GET', c(clientId) + '/documents' + (taxYear ? `?taxYear=${taxYear}` : '')),
  detail: (clientId: string, documentId: string) => request<{ versions: VaultDocument[]; extractions: VaultExtraction[]; history: Array<{ action: string; actorUid: string; at: string }> }>('GET', c(clientId) + '/documents/' + encodeURIComponent(documentId)),
  reviewQueue: () => request<{ items: VaultDocument[] }>('GET', '/review-queue'),
  /** Client-side checks mirror the server; the server re-validates type, size, content and hash. */
  upload: (clientId: string, file: File, meta: { engagementId: string; taxYear: number; category: string; documentId?: string }, key: string) => {
    if (!ACCEPTED_TYPES.includes(file.type)) return Promise.reject(new VaultRequestError(415, 'DOCUMENT_TYPE_NOT_ALLOWED'));
    if (file.size < 1 || file.size > MAX_UPLOAD_BYTES) return Promise.reject(new VaultRequestError(413, 'DOCUMENT_TOO_LARGE'));
    const q = new URLSearchParams({ engagementId: meta.engagementId, taxYear: String(meta.taxYear), category: meta.category, fileName: file.name, ...(meta.documentId ? { documentId: meta.documentId } : {}) });
    return request<{ documentId: string; version: number; status: string }>('POST', c(clientId) + '/documents?' + q, file, { 'Content-Type': file.type, 'Idempotency-Key': key });
  },
  review: (clientId: string, documentId: string, version: number, decision: 'approve' | 'reject' | 'request_replacement', rowVersion: number, note?: string, clientReason?: string) => {
    const r = json({ decision, rowVersion, note, clientReason });
    return request('POST', `${c(clientId)}/documents/${encodeURIComponent(documentId)}/versions/${version}/review`, r.body, r.headers);
  },
  /** The bytes that the server compared with the checksum of the upload. There is no link that could give other ones later. */
  download: (clientId: string, documentId: string, version: number): Promise<Blob> => !clientId || !documentId || !Number.isInteger(version) ? Promise.reject(new VaultRequestError(400, 'DOCUMENT_INPUT_INVALID'))
    : send('POST', `${c(clientId)}/documents/${encodeURIComponent(documentId)}/versions/${version}/download`, async response => {
      const file = await response.blob();
      if (!file.size || !ACCEPTED_TYPES.includes(file.type.split(';')[0].trim())) throw new VaultRequestError(502, 'INVALID_VAULT_RESPONSE');
      return file;
    }),
  verifyField: (clientId: string, fieldId: string, decision: 'ACCEPTED' | 'CORRECTED' | 'REJECTED', value?: unknown) => {
    const r = json({ decision, value });
    return request('POST', `${c(clientId)}/extractions/${encodeURIComponent(fieldId)}/verify`, r.body, r.headers);
  },
  listFacts: (clientId: string, filter: { taxYear?: number; status?: string } = {}) => {
    const qs = new URLSearchParams();
    if (filter.taxYear !== undefined) qs.set('taxYear', String(filter.taxYear));
    if (filter.status) qs.set('status', filter.status);
    const suffix = qs.toString() ? `?${qs.toString()}` : '';
    return request<{ facts: VaultFact[] }>('GET', `${c(clientId)}/facts${suffix}`);
  },
  recordFactFromExtraction: async (clientId: string, fieldId: string, input: { category: string; subcategory: string; description: string; supersedesRecordId?: string }) => {
    const r = json(input);
    try {
      return await request<{ record: { recordId: string; category: string; subcategory: string; description: string; normalizedValue: number; sourceDocumentVersion?: number; supersedesRecordId?: string } }>(
        'POST',
        `${c(clientId)}/extractions/${encodeURIComponent(fieldId)}/record`,
        r.body,
        r.headers,
      );
    } catch (error) {
      if (error instanceof VaultRequestError && (error.status === 404 || error.status === 501) && (!error.code || error.code === 'NOT_FOUND' || error.code === 'API_ROUTE_NOT_FOUND')) {
        throw new VaultRequestError(error.status, 'FACT_PROMOTION_UNAVAILABLE');
      }
      throw error;
    }
  },
};
const STATUS_TEXT: Record<string, string> = {
  SCAN_PENDING: 'Awaiting security scan', PENDING_REVIEW: 'Awaiting staff review', VERIFIED: 'Accepted', REJECTED: 'Not accepted', REPLACEMENT_REQUESTED: 'Replacement requested',
  REJECTED_MALWARE: 'Blocked by security scan', SUPERSEDED: 'Replaced by a newer version',
};
export const documentStatusText = (status: string) => STATUS_TEXT[status] ?? status.toLowerCase().replace(/_/g, ' ');
const MESSAGES: Record<string, string> = {
  DOCUMENT_TYPE_NOT_ALLOWED: 'Upload a PDF, JPEG, PNG, XLSX or CSV file.', DOCUMENT_TOO_LARGE: 'Files must be 25 MB or smaller.',
  DOCUMENT_CONTENT_MISMATCH: 'The file content does not match its type, or a CSV contains formulas. Export the file again and retry.',
  DOCUMENT_NOT_AVAILABLE: 'This document is not available for download yet (it may still be awaiting its security scan).',
  DOCUMENT_INTEGRITY_MISMATCH: 'The stored file is not the file that was uploaded. It cannot be opened. The practice administrator can see this in the audit log.',
  MAKER_CHECKER_VIOLATION: 'A different staff member must review a document you uploaded.', DOCUMENT_VERSION_CONFLICT: 'The document changed since it was loaded. Refresh and retry.',
  DOCUMENT_VERSION_IN_PROGRESS: 'The previous version is still being processed.', DOCUMENT_VAULT_UNAVAILABLE: 'Secure document storage is not enabled in this environment.',
  ENGAGEMENT_YEAR_NOT_FOUND: 'Select an open engagement and tax year.', DOCUMENT_INPUT_INVALID: 'Check the file name, category and note, then retry.',
  EXTRACTION_NOT_VERIFIED: 'Review and accept or correct this value before recording it as a tax fact.',
  EXTRACTION_ALREADY_RECORDED: 'This extracted value has already been recorded as a certified tax fact.',
  EXTRACTION_NOT_AN_AMOUNT: 'Only numeric monetary amounts can be recorded as certified tax facts.',
  SOURCE_DOCUMENT_NOT_ACCEPTED: 'Accept the clean source document before recording a certified tax fact.',
  FACT_PROMOTION_UNAVAILABLE: 'Promoting extracted values to certified tax facts is not yet enabled on the durable vault backend.',
  FACT_PROMOTION_FORBIDDEN: 'Promoting verified values to certified tax facts requires an assigned accountant, reviewer, or administrator.',
  FACT_NOT_DISPUTED: 'Only disputed facts may be superseded by a corrected certification.',
  SUPERSEDED_FACT_SCOPE_MISMATCH: 'The selected disputed fact does not match this engagement and category.',
  SUPERSEDED_FACT_NOT_FOUND: 'The disputed fact selected for replacement could not be found.',
  RETURN_LOCKED: 'The return is locked past approval. Reopen the case before recording new facts.',
};
export function vaultMessage(error: unknown): string {
  if (error instanceof VaultRequestError && error.code && MESSAGES[error.code]) return MESSAGES[error.code];
  if (error instanceof VaultRequestError && (error.status === 403 || error.status === 404)) return 'You are not authorized for this document.';
  return 'The document service did not confirm this action. Try again.';
}
