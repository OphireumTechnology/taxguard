import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export const ACCEPTED_TYPES = ['.pdf', '.jpg', '.jpeg', '.png', '.xlsx', '.csv'];

export const DOCUMENT_CATEGORIES = [
  'income',
  'w2',
  '1099',
  'bank_statement',
  'business_records',
  'property',
  'deductions',
  'prior_return',
  'identity',
  'other',
] as const;

export interface VaultDocument {
  documentId: string;
  clientId: string;
  clientName?: string;
  engagementId: string;
  taxYear: number;
  category: string;
  fileName: string;
  mimeType?: string;
  version: number;
  status: string;
  quarantineStatus: string;
  clientReason?: string | null;
  createdAt: string;
  uploadedBy: string;
  uploaderRole?: string;
  canReview: boolean;
  rowVersion: number;
  undecidedProposals?: number;
  reviewedAt?: string;
}

export interface VaultExtraction {
  fieldId: string;
  version: number;
  fieldKey: string;
  proposedValue: unknown;
  confidence: number;
  provider: string;
  decision?: 'ACCEPTED' | 'CORRECTED' | 'REJECTED' | null;
  verifiedValue?: unknown;
}

export class VaultRequestError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.name = 'VaultRequestError';
    this.status = status;
    this.code = code;
  }
}

export function newVaultKey(): string {
  return 'vault-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function documentStatusText(status: string): string {
  switch (status) {
    case 'SCAN_PENDING':
      return 'Security scan pending';
    case 'REJECTED_MALWARE':
      return 'Blocked by security scan';
    case 'PENDING_REVIEW':
      return 'Pending staff review';
    case 'VERIFIED':
      return 'Accepted';
    case 'REJECTED':
      return 'Rejected';
    case 'REPLACEMENT_REQUESTED':
      return 'Replacement requested';
    case 'SUPERSEDED':
      return 'Superseded';
    default:
      return status.replace(/_/g, ' ').toLowerCase();
  }
}

export function vaultMessage(err: unknown): string {
  if (err instanceof VaultRequestError) {
    switch (err.code) {
      case 'DOCUMENT_VAULT_UNAVAILABLE':
        return 'Document vault is not enabled in this workspace.';
      case 'DOCUMENT_VERSION_CONFLICT':
        return 'Document was updated by another user. Refresh and try again.';
      case 'MAKER_CHECKER_REQUIRED':
        return 'You cannot review a document you uploaded.';
      default:
        return err.message || 'Document vault request failed.';
    }
  }
  return err instanceof Error ? err.message : 'Document vault request failed.';
}

async function call<T>(
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; key?: string } = {}
): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new VaultRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/vault${path}`), {
    method,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-session-token': token,
      'Content-Type': 'application/json',
      ...(options.key ? { 'Idempotency-Key': options.key } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new VaultRequestError(res.status, data?.code || 'VAULT_REQUEST_FAILED', data?.error || data?.message);
  }
  return data as T;
}

export const vaultService = {
  list(clientId: string): Promise<{ items: VaultDocument[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/documents`);
  },

  uploadTargets(
    clientId: string
  ): Promise<{ items: Array<{ engagementId: string; title: string; taxYear: number }> }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/upload-targets`);
  },

  async upload(
    clientId: string,
    file: File,
    meta: { engagementId: string; taxYear: number; category: string; documentId?: string },
    key: string
  ): Promise<VaultDocument> {
    const token = getStoredToken();
    if (!token) throw new VaultRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
    const form = new FormData();
    form.append('file', file);
    form.append('fileName', file.name);
    form.append('mimeType', file.type || 'application/octet-stream');
    form.append('engagementId', meta.engagementId);
    form.append('taxYear', String(meta.taxYear));
    form.append('category', meta.category);
    if (meta.documentId) form.append('documentId', meta.documentId);

    const res = await fetch(apiEndpoint(`/api/vault/clients/${encodeURIComponent(clientId)}/documents`), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'x-session-token': token,
        'Idempotency-Key': key,
      },
      body: form,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok) {
      throw new VaultRequestError(res.status, data?.code || 'VAULT_UPLOAD_FAILED', data?.error || data?.message);
    }
    return data as VaultDocument;
  },

  download(clientId: string, documentId: string, version: number): Promise<{ url: string }> {
    return call(
      'GET',
      `/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(documentId)}/download?version=${version}`
    );
  },

  reviewQueue(): Promise<{ items: VaultDocument[] }> {
    return call('GET', '/review-queue');
  },

  detail(
    clientId: string,
    documentId: string
  ): Promise<{ document: VaultDocument; extractions: VaultExtraction[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(documentId)}`);
  },

  verifyField(
    clientId: string,
    fieldId: string,
    decision: 'ACCEPTED' | 'CORRECTED' | 'REJECTED',
    verifiedValue?: unknown
  ): Promise<VaultExtraction> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/extractions/${encodeURIComponent(fieldId)}/verify`, {
      body: { decision, ...(verifiedValue !== undefined ? { verifiedValue } : {}) },
    });
  },

  review(
    clientId: string,
    documentId: string,
    version: number,
    action: 'approve' | 'reject' | 'request_replacement',
    rowVersion: number,
    note?: string,
    clientReason?: string
  ): Promise<VaultDocument> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(documentId)}/review`, {
      body: {
        version,
        action,
        rowVersion,
        ...(note ? { note } : {}),
        ...(clientReason ? { clientReason } : {}),
      },
    });
  },
};
