import { apiRequest } from './api';

export const ACCEPTED_TYPES: readonly string[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  'text/csv',
];

export const DOCUMENT_CATEGORIES = [
  'income',
  'identity',
  'entity',
  'bank_statement',
  'deduction',
  'prior_return',
  'correspondence',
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
  version: number;
  rowVersion: number;
  status: string;
  quarantineStatus?: string;
  clientReason?: string | null;
  uploadedBy?: string;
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
  decision?: 'ACCEPTED' | 'CORRECTED' | 'REJECTED' | string | null;
}

export class VaultRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'VaultRequestError';
  }
}

export function newVaultKey(): string {
  return `vault_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function documentStatusText(status: string): string {
  const map: Record<string, string> = {
    SCAN_PENDING: 'Security scan pending',
    REJECTED_MALWARE: 'Blocked by security scan',
    PENDING_REVIEW: 'Pending staff review',
    APPROVED: 'Accepted',
    REJECTED: 'Rejected',
    REPLACEMENT_REQUESTED: 'Replacement requested',
  };
  return map[status] || status.replace(/_/g, ' ');
}

export function vaultMessage(error: unknown): string {
  if (error instanceof VaultRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'The document vault could not confirm this request.';
}

export const vaultService = {
  async list(clientId: string): Promise<{ items: VaultDocument[] }> {
    return apiRequest(`/vault/clients/${encodeURIComponent(clientId)}/documents`);
  },
  async uploadTargets(
    clientId: string
  ): Promise<{ items: Array<{ engagementId: string; title: string; taxYear: number }> }> {
    return apiRequest(`/vault/clients/${encodeURIComponent(clientId)}/upload-targets`);
  },
  async upload(
    clientId: string,
    file: File,
    meta: { engagementId: string; taxYear: number; category: string; documentId?: string },
    idempotencyKey: string
  ): Promise<{ documentId: string; version: number; status: string }> {
    const fd = new FormData();
    fd.append('file', file);
    fd.append('engagementId', meta.engagementId);
    fd.append('taxYear', String(meta.taxYear));
    fd.append('category', meta.category);
    if (meta.documentId) fd.append('documentId', meta.documentId);
    fd.append('idempotencyKey', idempotencyKey);
    const res = await fetch(`/api/vault/clients/${encodeURIComponent(clientId)}/documents`, {
      method: 'POST',
      body: fd,
    });
    if (!res.ok) throw new VaultRequestError(res.status, 'UPLOAD_FAILED', 'Upload failed.');
    return res.json();
  },
  async download(clientId: string, documentId: string, version: number): Promise<{ url: string }> {
    return apiRequest(
      `/vault/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(documentId)}/download?version=${version}`
    );
  },
  async reviewQueue(): Promise<{ items: VaultDocument[] }> {
    return apiRequest('/vault/review-queue');
  },
  async detail(
    clientId: string,
    documentId: string
  ): Promise<{ document: VaultDocument; extractions: VaultExtraction[] }> {
    return apiRequest(`/vault/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(documentId)}`);
  },
  async verifyField(
    clientId: string,
    fieldId: string,
    decision: 'ACCEPTED' | 'CORRECTED' | 'REJECTED',
    verifiedValue?: unknown
  ): Promise<unknown> {
    return apiRequest(`/vault/clients/${encodeURIComponent(clientId)}/fields/${encodeURIComponent(fieldId)}/verify`, {
      method: 'POST',
      body: JSON.stringify({ decision, verifiedValue }),
    });
  },
  async review(
    clientId: string,
    documentId: string,
    version: number,
    decision: 'approve' | 'reject' | 'request_replacement',
    rowVersion: number,
    internalNote?: string,
    clientReason?: string
  ): Promise<unknown> {
    return apiRequest(`/vault/clients/${encodeURIComponent(clientId)}/documents/${encodeURIComponent(documentId)}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({ version, rowVersion, internalNote, clientReason }),
    });
  },
};
