import { apiRequest } from './api';

export interface OnboardingFields {
  taxpayerType?: string;
  legalName?: string;
  street?: string;
  city?: string;
  state?: string;
  postalCode?: string;
  repName?: string;
  repTitle?: string;
  tinType?: string;
  tinLast4?: string;
}

export interface OnboardingView {
  clientId: string;
  status: 'DRAFT' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'APPROVED';
  revision: number;
  taxpayerType?: string;
  legalName?: string;
  tinType?: string;
  tinMasked?: string;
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
  requirements: {
    profile: boolean;
    tin: boolean;
    address: boolean;
    representative: boolean;
    identityDocument: boolean;
    consentAvailable: boolean;
  };
  consent?: {
    version: string;
    title?: string;
    body?: string;
    text?: string;
  } | null;
  consentVersion?: string | null;
  consentSigner?: string | null;
  consentAt?: string | null;
  possibleDuplicates?: string[];
  clientReason?: string | null;
}

export interface OnboardingQueueItem {
  clientId: string;
  legalName?: string;
  submittedAt?: string;
  identityDocument: boolean;
  possibleDuplicates: number;
}

export function onboardingMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'The onboarding service could not confirm this request.';
}

export const onboardingApi = {
  async mine(): Promise<OnboardingView> {
    return apiRequest('/onboarding/mine');
  },
  async save(revision: number, fields: OnboardingFields): Promise<OnboardingView> {
    return apiRequest('/onboarding/mine', {
      method: 'PUT',
      body: JSON.stringify({ revision, fields }),
    });
  },
  async submit(revision: number, consentVersion: string, signerName: string): Promise<OnboardingView> {
    return apiRequest('/onboarding/mine/submit', {
      method: 'POST',
      body: JSON.stringify({ revision, consentVersion, signerName }),
    });
  },
  async queue(): Promise<{ items: OnboardingQueueItem[] }> {
    return apiRequest('/onboarding/queue');
  },
  async client(clientId: string): Promise<OnboardingView> {
    return apiRequest(`/onboarding/clients/${encodeURIComponent(clientId)}`);
  },
  async decide(
    clientId: string,
    revision: number,
    decision: 'approve' | 'request_changes',
    payload: { clientReason?: string; internalNote?: string; duplicateOverride?: boolean }
  ): Promise<OnboardingView> {
    return apiRequest(`/onboarding/clients/${encodeURIComponent(clientId)}/${decision}`, {
      method: 'POST',
      body: JSON.stringify({ revision, ...payload }),
    });
  },
};
