import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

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
  taxpayerType?: string | null;
  legalName?: string | null;
  tinType?: string | null;
  tinMasked?: string | null;
  address: {
    street?: string | null;
    city?: string | null;
    state?: string | null;
    postalCode?: string | null;
  };
  representative?: {
    fullName?: string;
    title?: string;
  } | null;
  consent?: {
    version: string;
    text: string;
  } | null;
  consentVersion?: string | null;
  consentSigner?: string | null;
  consentAt?: string | null;
  clientReason?: string | null;
  possibleDuplicates?: string[];
  requirements: {
    profile: boolean;
    tin: boolean;
    address: boolean;
    representative: boolean;
    identityDocument: boolean;
    consentAvailable: boolean;
  };
}

export interface OnboardingQueueItem {
  clientId: string;
  legalName: string;
  submittedAt?: string;
  identityDocument: boolean;
  possibleDuplicates: number;
}

export function onboardingMessage(error: unknown): string {
  return (error as Error)?.message || 'Onboarding request could not be completed.';
}

async function onboardingFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(apiEndpoint(path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || `Onboarding request failed (${res.status}).`);
  }
  return res.json();
}

export const onboardingApi = {
  mine() {
    return onboardingFetch<OnboardingView>('/api/onboarding/mine');
  },
  save(revision: number, fields: OnboardingFields) {
    return onboardingFetch<OnboardingView>('/api/onboarding/mine', {
      method: 'PUT',
      body: JSON.stringify({ revision, fields }),
    });
  },
  submit(revision: number, consentVersion: string, signerName: string) {
    return onboardingFetch<OnboardingView>('/api/onboarding/mine/submit', {
      method: 'POST',
      body: JSON.stringify({ revision, consentVersion, signerName }),
    });
  },
  queue() {
    return onboardingFetch<{ items: OnboardingQueueItem[] }>('/api/onboarding/queue');
  },
  client(clientId: string) {
    return onboardingFetch<OnboardingView>(`/api/onboarding/clients/${encodeURIComponent(clientId)}`);
  },
  decide(
    clientId: string,
    revision: number,
    decision: 'approve' | 'request_changes',
    payload: { internalNote?: string; duplicateOverride?: boolean; clientReason?: string },
  ) {
    return onboardingFetch<OnboardingView>(`/api/onboarding/clients/${encodeURIComponent(clientId)}/decide`, {
      method: 'POST',
      body: JSON.stringify({ revision, decision, ...payload }),
    });
  },
};
