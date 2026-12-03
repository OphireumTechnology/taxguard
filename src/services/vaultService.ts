import { apiRequest } from './api';

export const ACCEPTED_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'application/vnd.ms-excel',
] as const;

export const DOCUMENT_CATEGORIES = [
  'w2',
  '1099',
  '1098',
  'k1',
  'business_records',
  'bank_statements',
  'deductions',
  'prior_return',
  'identity',
  'notices',
  'other',
] as const;

export interface VaultDocument {
  id: string;
  clientId?: string;
  fileName?: string;
  originalName?: string;
  category?: string;
  taxYear?: number;
  mimeType?: string;
  sizeBytes?: number;
  status: string;
  scanStatus?: string;
  uploadedAt?: string;
  sha256?: string;
  notes?: string;
  [key: string]: any;
}

export interface VaultExtraction {
  id: string;
  documentId: string;
  status: string;
  confidence?: number;
  fields?: Record<string, any>;
  extractedAt?: string;
  [key: string]: any;
}

export class VaultRequestError extends Error {
  status: number;
  code: string;
  constructor(statusOrMessage: number | string, codeOrStatus?: string | number, code = 'VAULT_ERROR') {
    const isStatusFirst = typeof statusOrMessage === 'number';
    const message = isStatusFirst
      ? typeof codeOrStatus === 'string'
        ? codeOrStatus
        : `Vault request failed (${statusOrMessage})`
      : statusOrMessage;
    super(message);
    this.name = 'VaultRequestError';
    this.status = isStatusFirst ? statusOrMessage : typeof codeOrStatus === 'number' ? codeOrStatus : 500;
    this.code = isStatusFirst ? (typeof codeOrStatus === 'string' ? codeOrStatus : code) : code;
  }
}

export function newVaultKey(): string {
  return 'vlt-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function vaultMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to access the encrypted document vault.';
}

export function documentStatusText(status?: string): string {
  const map: Record<string, string> = {
    UPLOADED: 'Uploaded',
    SCANNING: 'Security Scanning',
    CLEAN: 'Verified Clean',
    QUARANTINED: 'Quarantined',
    UNDER_REVIEW: 'Under Review',
    APPROVED: 'Approved',
    REJECTED: 'Replacement Requested',
  };
  return map[(status || '').toUpperCase()] || status || 'Pending';
}

export const vaultService = {
  async listDocuments(...args: any[]) {
    const params = typeof args[0] === 'string' ? { clientId: args[0] } : args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/vault/documents${qs}`);
  },
  async list(...args: any[]) {
    return vaultService.listDocuments(...args);
  },
  async detail(documentId: string, ..._args: any[]) {
    return apiRequest(`/api/vault/documents/${encodeURIComponent(documentId)}`);
  },
  async uploadTargets(...args: any[]) {
    const params = typeof args[0] === 'string' ? { clientId: args[0] } : args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/vault/upload-targets${qs}`);
  },
  async uploadDocument(body: any, ...args: any[]) {
    const idempotencyKey = typeof args[0] === 'string' ? args[0] : undefined;
    return apiRequest('/api/vault/documents', { method: 'POST', body, idempotencyKey });
  },
  async upload(...args: any[]) {
    return vaultService.uploadDocument(args[0], ...args.slice(1));
  },
  async getDownloadUrl(documentId: string, ..._args: any[]) {
    return apiRequest(`/api/vault/documents/${encodeURIComponent(documentId)}/download`);
  },
  async download(documentId: string, ..._args: any[]) {
    return vaultService.getDownloadUrl(documentId);
  },
  async reviewQueue(...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/vault/review-queue${qs}`);
  },
  async review(documentId: string, ...args: any[]) {
    return apiRequest(`/api/vault/documents/${encodeURIComponent(documentId)}/review`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async verifyField(documentId: string, ...args: any[]) {
    return apiRequest(`/api/vault/documents/${encodeURIComponent(documentId)}/verify-field`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
};
