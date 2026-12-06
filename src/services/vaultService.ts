import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export const ACCEPTED_TYPES: string[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'text/csv',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
];

export const DOCUMENT_CATEGORIES = [
  'income',
  'deductions',
  'business',
  'identity',
  'prior_return',
  'notice',
  'other',
] as const;

export interface VaultDocument {
  documentId: string;
  clientId: string;
  clientName?: string;
  engagementId?: string;
  fileName: string;
  mimeType?: string;
  category: string;
  taxYear: number;
  version: number;
  rowVersion: number;
  status: string;
  quarantineStatus?: string;
  clientReason?: string;
  uploadedBy: string;
  uploaderRole?: string;
  canReview?: boolean;
  undecidedProposals?: number;
  createdAt: string;
}

export interface VaultExtraction {
  fieldId: string;
  version: number;
  fieldKey: string;
  proposedValue: unknown;
  verifiedValue?: unknown;
  confidence: number;
  provider: string;
  decision?: 'ACCEPTED' | 'CORRECTED' | 'REJECTED' | null;
}

export class VaultRequestError extends Error {
  status?: number;
  code?: string;
  constructor(messageOrStatus: string | number, statusOrCode?: number | string, detail?: string) {
    if (typeof messageOrStatus === 'number') {
      super(detail || String(statusOrCode || `Vault request failed (${messageOrStatus}).`));
      this.status = messageOrStatus;
      this.code = typeof statusOrCode === 'string' ? statusOrCode : undefined;
    } else {
      super(messageOrStatus);
      this.status = typeof statusOrCode === 'number' ? statusOrCode : undefined;
      this.code = typeof statusOrCode === 'string' ? statusOrCode : undefined;
    }
  }
}

export function newVaultKey(): string {
  return 'vault-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36));
}

export function documentStatusText(status: string): string {
  const map: Record<string, string> = {
    SCAN_PENDING: 'Scanning',
    PENDING_REVIEW: 'Pending review',
    VERIFIED: 'Verified',
    REJECTED: 'Rejected',
    REJECTED_MALWARE: 'Blocked (security scan)',
    REPLACEMENT_REQUESTED: 'Replacement requested',
    SUPERSEDED: 'Superseded',
  };
  return map[status] ?? status;
}

export function vaultMessage(error: unknown): string {
  return (error as Error)?.message || 'Document vault operation could not be completed.';
}

async function vaultFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const isFormData = typeof FormData !== 'undefined' && init.body instanceof FormData;
  const res = await fetch(apiEndpoint(path), {
    ...init,
    headers: {
      ...(isFormData ? {} : { 'Content-Type': 'application/json' }),
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const error = new VaultRequestError(
      err?.error || `Vault request failed (${res.status}).`,
      res.status,
    );
    error.code = err?.code;
    throw error;
  }
  return res.json();
}

export const vaultService = {
  list(clientId: string) {
    return vaultFetch<{ items: VaultDocument[] }>(
      `/api/vault/clients/${encodeURIComponent(clientId)}/documents`,
    );
  },
  uploadTargets(clientId: string) {
    return vaultFetch<{ items: Array<{ engagementId: string; title: string; taxYear: number }> }>(
      `/api/vault/clients/${encodeURIComponent(clientId)}/upload-targets`,
    );
  },
  upload(
    clientId: string,
    file: File,
    meta: { engagementId?: string; taxYear: number; category: string; documentId?: string },
    idempotencyKey?: string,
  ) {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('taxYear', String(meta.taxYear));
    fd.append('category', meta.category);
    if (meta.engagementId) fd.append('engagementId', meta.engagementId);
    if (meta.documentId) fd.append('documentId', meta.documentId);
    return vaultFetch<VaultDocument>(
      `/api/vault/clients/${encodeURIComponent(clientId)}/upload`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: fd,
      },
    );
  },
  download(clientId: string, documentId: string, version: number) {
    return vaultFetch<{ url: string }>(
      `/api/vault/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(documentId)}/download?version=${encodeURIComponent(String(version))}`,
    );
  },
  reviewQueue() {
    return vaultFetch<{ items: VaultDocument[] }>('/api/vault/review-queue');
  },
  detail(clientId: string, documentId: string) {
    return vaultFetch<{ document: VaultDocument; extractions: VaultExtraction[] }>(
      `/api/vault/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(documentId)}`,
    );
  },
  verifyField(
    clientId: string,
    fieldId: string,
    decision: 'ACCEPTED' | 'CORRECTED' | 'REJECTED',
    verifiedValue?: string,
  ) {
    return vaultFetch(
      `/api/vault/clients/${encodeURIComponent(clientId)}/extractions/${encodeURIComponent(fieldId)}/verify`,
      { method: 'POST', body: JSON.stringify({ decision, verifiedValue }) },
    );
  },
  review(
    clientId: string,
    documentId: string,
    version: number,
    decision: 'approve' | 'request_replacement' | 'reject',
    rowVersion: number,
    note?: string,
    clientReason?: string,
  ) {
    return vaultFetch(
      `/api/vault/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(documentId)}/review`,
      {
        method: 'POST',
        body: JSON.stringify({ version, decision, rowVersion, note, clientReason }),
      },
    );
  },
};
