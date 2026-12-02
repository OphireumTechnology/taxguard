import { apiRequest } from './api';

export interface ConsultationHistoryItem {
  requestId: string;
  status: string;
  topic: string;
  requestedTopic?: string;
  preferredTimeframe?: string;
  submittedAt: string;
  reviewedAt?: string | null;
  scheduledAt?: string | null;
  appointmentId?: string | null;
  appointmentStatus?: string;
  startsAt?: string;
  timezone?: string;
  [key: string]: any;
}

export interface SignaturePackageStatus {
  packageId: string;
  engagementId: string;
  taxYear: number;
  status: string;
  title?: string;
  releasedAt: string;
  issuedAt?: string;
  signedAt?: string | null;
  expiresAt?: string | null;
  [key: string]: any;
}

export interface PortalEngagement {
  engagementId: string;
  title: string;
  taxYear: number;
  engagementStatus: string;
}

export interface CaseStages {
  caseExists: boolean;
  caseStatus: string;
  activeStage: number;
  activeStagePolicy?: {
    evidence: 'SYSTEM_VERIFIED' | 'HUMAN_ATTESTED' | 'BLOCKED';
    checklist: string[];
  };
  activeStageChecks?: Record<string, boolean>;
  stages: Array<{
    stage: number;
    status: string;
    completedAt?: string | null;
  }>;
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
  if (error instanceof Error) return error.message;
  return 'The client portal service could not confirm this request.';
}

export const clientPortalContracts = {
  async engagements(clientId: string, signal?: AbortSignal): Promise<{ items: PortalEngagement[] }> {
    return apiRequest(`/client-portal/${encodeURIComponent(clientId)}/engagements`, { signal });
  },
  async caseStages(clientId: string, engagementId: string, taxYear: number, signal?: AbortSignal): Promise<CaseStages> {
    return apiRequest(
      `/client-portal/${encodeURIComponent(clientId)}/engagements/${encodeURIComponent(engagementId)}/stages?taxYear=${taxYear}`,
      { signal }
    );
  },
  async consultationHistory(clientId: string, signal?: AbortSignal): Promise<{ items: ConsultationHistoryItem[]; nextCursor: string | null }> {
    return apiRequest(`/client-portal/${encodeURIComponent(clientId)}/consultations`, { signal });
  },
  async consultations(clientId: string, after?: string, signal?: AbortSignal): Promise<{ items: ConsultationHistoryItem[]; nextCursor: string | null }> {
    const qs = after ? `?after=${encodeURIComponent(after)}` : '';
    return apiRequest(`/client-portal/${encodeURIComponent(clientId)}/consultations${qs}`, { signal });
  },
  async signaturePackages(clientId: string, taxYear?: number, signal?: AbortSignal): Promise<SignaturePackageStatus[]> {
    const qs = taxYear !== undefined ? `?taxYear=${taxYear}` : '';
    const res = await apiRequest<{ items?: SignaturePackageStatus[] } | SignaturePackageStatus[]>(
      `/client-portal/${encodeURIComponent(clientId)}/signatures${qs}`,
      { signal }
    );
    return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
  },
  async signPackage(clientId: string, packageId: string, payload: Record<string, unknown>): Promise<SignaturePackageStatus> {
    return apiRequest(`/client-portal/${encodeURIComponent(clientId)}/signatures/${encodeURIComponent(packageId)}/sign`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
};
