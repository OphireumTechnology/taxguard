import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export interface PortalEngagement {
  engagementId: string;
  taxYear: number;
  title: string;
  type?: string;
  engagementStatus: 'active' | 'on_hold' | 'completed' | 'cancelled' | string;
  updatedAt?: string;
}

export interface ConsultationHistoryItem {
  requestId: string;
  topic: string;
  createdAt: string;
  appointment?: {
    status: string;
    startsAt: string;
    timezone: string;
    mode: string;
  } | null;
}

export interface SignaturePackageStatus {
  packageId: string;
  taxYear: number;
  releasedAt: string;
  status: string;
}

export interface CaseStages {
  caseExists: boolean;
  caseStatus: string;
  activeStage: number;
  stages: Array<{
    stage: number;
    status: string;
    completedAt?: string;
  }>;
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
  const status = (error as { status?: number })?.status;
  if (status === 503) return 'This portal service is not available in this environment.';
  return (error as Error)?.message || 'Unable to load portal data. Please retry.';
}

async function portalFetch<T>(path: string, signal?: AbortSignal): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(apiEndpoint(path), {
    headers: {
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    signal,
  });
  if (!res.ok) {
    const err = new Error(`Portal request failed (${res.status}).`) as Error & { status?: number };
    err.status = res.status;
    throw err;
  }
  return res.json();
}

export const clientPortalContracts = {
  engagements(clientId: string, signal?: AbortSignal) {
    return portalFetch<{ items: PortalEngagement[] }>(
      `/api/client-portal/clients/${encodeURIComponent(clientId)}/engagements`,
      signal,
    );
  },
  caseStages(clientId: string, engagementId: string, taxYear: number, signal?: AbortSignal) {
    return portalFetch<CaseStages>(
      `/api/client-portal/clients/${encodeURIComponent(clientId)}/cases/${encodeURIComponent(engagementId)}/stages?taxYear=${encodeURIComponent(String(taxYear))}`,
      signal,
    );
  },
  consultations(clientId: string, after?: string) {
    const qs = after ? `?after=${encodeURIComponent(after)}` : '';
    return portalFetch<{ items: ConsultationHistoryItem[]; nextCursor: string | null }>(
      `/api/client-portal/clients/${encodeURIComponent(clientId)}/consultations${qs}`,
    );
  },
  signaturePackages(clientId: string) {
    return portalFetch<SignaturePackageStatus[]>(
      `/api/client-portal/clients/${encodeURIComponent(clientId)}/signature-packages`,
    );
  },
};
