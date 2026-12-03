import { getStoredToken } from './api';

export interface ConsultationHistoryItem {
  requestId: string;
  topic: string;
  createdAt: string;
  appointment?: {
    status: string;
    startsAt: string;
    timezone?: string;
    mode: string;
  } | null;
}

export interface SignaturePackageStatus {
  packageId: string;
  taxYear: number;
  releasedAt: string;
  status?: string;
}

export interface PortalEngagement {
  engagementId: string;
  title: string;
  taxYear: number;
  engagementStatus: string;
}

export interface CaseStages {
  caseExists: boolean;
  activeStage: number;
  caseStatus: string;
  stages: Array<{ stage: number; status: string; completedAt?: string }>;
  activeStagePolicy?: {
    evidence: 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | string;
    checklist: string[];
  };
  activeStageChecks?: Record<string, boolean>;
  evidence: {
    verifiedDocuments: number;
    documentsInReview: number;
    documentsNeedingAction: number;
    openDocumentRequests: number;
  };
  team: {
    preparerAssigned: boolean;
    reviewerAssigned: boolean;
    independentReview: boolean;
  };
}

export function portalErrorMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Unable to load portal records.';
}

async function fetchJson<T>(url: string, signal?: AbortSignal): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(url, {
    signal,
    headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body?.error || 'Portal contract request failed.');
  return body as T;
}

export const clientPortalContracts = {
  consultations(clientId: string, after?: string) {
    const qs = new URLSearchParams({ clientId });
    if (after) qs.set('after', after);
    return fetchJson<{ items: ConsultationHistoryItem[]; nextCursor: string | null }>(
      `/api/portal/contracts/consultations?${qs.toString()}`,
    );
  },
  signaturePackages(clientId: string) {
    return fetchJson<SignaturePackageStatus[]>(
      `/api/portal/contracts/signature-packages?clientId=${encodeURIComponent(clientId)}`,
    );
  },
  engagements(clientId: string, signal?: AbortSignal) {
    return fetchJson<{ items: PortalEngagement[] }>(
      `/api/portal/contracts/engagements?clientId=${encodeURIComponent(clientId)}`,
      signal,
    );
  },
  caseStages(clientId: string, engagementId: string, taxYear: number, signal?: AbortSignal) {
    const qs = new URLSearchParams({
      clientId,
      engagementId,
      taxYear: String(taxYear),
    });
    return fetchJson<CaseStages>(`/api/portal/contracts/case-stages?${qs.toString()}`, signal);
  },
};
