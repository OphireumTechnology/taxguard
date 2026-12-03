import { apiRequest } from './api';

export interface OnboardingFields {
  fullName?: string;
  email?: string;
  phone?: string;
  entityType?: string;
  filingStatus?: string;
  stateOfResidence?: string;
  taxYear?: number;
  [key: string]: any;
}

export interface OnboardingRequirements {
  profile: boolean;
  tin: boolean;
  address: boolean;
  representative: boolean;
  identityDocument: boolean;
  consentAvailable: boolean;
}

export interface OnboardingView {
  clientId?: string;
  status: 'DRAFT' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'APPROVED' | string;
  requirements: OnboardingRequirements;
  address: {
    street?: string;
    city?: string;
    state?: string;
    postalCode?: string;
  };
  representative?: {
    fullName?: string;
    title?: string;
  } | null;
  taxpayerType?: string;
  legalName?: string;
  tinType?: string;
  clientReason?: string | null;
  fields?: OnboardingFields;
  submittedAt?: string | null;
  approvedAt?: string | null;
  notes?: string | null;
  [key: string]: any;
}

export interface OnboardingQueueItem {
  id: string;
  clientId: string;
  clientName?: string;
  email?: string;
  status: string;
  submittedAt?: string;
  [key: string]: any;
}

export function onboardingMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to complete onboarding request.';
}

export const onboardingApi: Record<string, any> = new Proxy(
  {
    async getStatus(clientId?: string) {
      const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
      return apiRequest(`/api/onboarding/durable${qs}`);
    },
    async saveDraft(payload: OnboardingFields) {
      return apiRequest('/api/onboarding/durable/draft', { method: 'POST', body: payload });
    },
    async submit(payload: OnboardingFields) {
      return apiRequest('/api/onboarding/durable/submit', { method: 'POST', body: payload });
    },
    async listQueue() {
      return apiRequest('/api/onboarding/durable/queue');
    },
    async decide(id: string, decision: string, notes?: string) {
      return apiRequest(`/api/onboarding/durable/queue/${encodeURIComponent(id)}/decide`, {
        method: 'POST',
        body: { decision, notes },
      });
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return async (..._args: any[]) => apiRequest(`/api/onboarding/durable/${prop}`);
    },
  }
);
