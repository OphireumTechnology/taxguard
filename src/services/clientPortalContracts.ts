import { apiRequest } from './api';

export interface PortalEngagement {
  id?: string;
  engagementId?: string;
  title?: string;
  taxYear?: number;
  taxYears?: Array<{ taxYear: number; [key: string]: any }>;
  status: string;
  entityType?: string;
  filingType?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface CaseStages {
  activeStage: number;
  stages: Array<{
    stage: number;
    label: string;
    status: string;
    completedAt?: string | null;
    [key: string]: any;
  }>;
  [key: string]: any;
}

export interface ConsultationHistoryItem {
  id: string;
  reference?: string;
  topic?: string;
  status: string;
  mode?: string;
  scheduledAt?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface SignaturePackageStatus {
  id: string;
  title?: string;
  formName?: string;
  taxYear?: number;
  status: string;
  sentAt?: string;
  signedAt?: string | null;
  expiresAt?: string | null;
  [key: string]: any;
}

export function portalErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to load portal data right now.';
}

export const clientPortalContracts: Record<string, any> = {
  async getCaseStages(clientId: string, taxYear?: number): Promise<CaseStages> {
    const qs = taxYear ? `?taxYear=${taxYear}` : '';
    return apiRequest(`/api/portal/clients/${encodeURIComponent(clientId)}/case-stages${qs}`);
  },
  async caseStages(...args: any[]): Promise<any> {
    return apiRequest(`/api/portal/case-stages${args[0] ? `?engagementId=${encodeURIComponent(String(args[0]))}` : ''}`);
  },
  async getConsultationHistory(clientId?: string): Promise<{ items: ConsultationHistoryItem[] }> {
    const path = clientId
      ? `/api/portal/clients/${encodeURIComponent(clientId)}/consultations`
      : '/api/portal/consultations';
    return apiRequest(path);
  },
  async consultations(..._args: any[]): Promise<any> {
    return apiRequest('/api/portal/consultations');
  },
  async getSignaturePackages(clientId?: string): Promise<{ items: SignaturePackageStatus[] }> {
    const path = clientId
      ? `/api/portal/clients/${encodeURIComponent(clientId)}/signature-packages`
      : '/api/portal/signature-packages';
    return apiRequest(path);
  },
  async signaturePackages(..._args: any[]): Promise<any> {
    return apiRequest('/api/portal/signature-packages');
  },
  async getEngagements(clientId?: string): Promise<{ items: PortalEngagement[] }> {
    const path = clientId
      ? `/api/portal/clients/${encodeURIComponent(clientId)}/engagements`
      : '/api/portal/engagements';
    return apiRequest(path);
  },
  async engagements(..._args: any[]): Promise<any> {
    return apiRequest('/api/portal/engagements');
  },
};
