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
  revision: number;
  status: 'DRAFT' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'APPROVED';
  taxpayerType?: string;
  legalName?: string;
  tinType?: string;
  tinMasked?: string;
  clientReason?: string;
  submittedAt?: string;
  consentVersion?: string;
  consentSigner?: string;
  consentAt?: string;
  possibleDuplicates?: string[];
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
  consent?: {
    version: string;
    text?: string;
  } | null;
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
  return error instanceof Error ? error.message : 'Onboarding request failed.';
}

async function req<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers || {});
  if (init.body && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('x-session-token', token);
  }
  const res = await fetch(url, { ...init, headers });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data?.error || 'Onboarding service error.');
  return data as T;
}

export const onboardingApi = {
  mine: () => req<OnboardingView>('/api/onboarding/stage-one'),
  save: (revision: number, fields: OnboardingFields) =>
    req<OnboardingView>('/api/onboarding/stage-one', {
      method: 'PUT',
      body: JSON.stringify({ revision, fields }),
    }),
  submit: (revision: number, consentVersion: string, signer: string) =>
    req<OnboardingView>('/api/onboarding/stage-one/submit', {
      method: 'POST',
      body: JSON.stringify({ revision, consentVersion, signer }),
    }),
  queue: () => req<{ items: OnboardingQueueItem[] }>('/api/onboarding/stage-one/queue'),
  client: (clientId: string) =>
    req<OnboardingView>(`/api/onboarding/stage-one/${encodeURIComponent(clientId)}`),
  decide: (
    clientId: string,
    revision: number,
    decision: 'approve' | 'request_changes',
    payload: { clientReason?: string; internalNote?: string; duplicateOverride?: boolean },
  ) =>
    req<OnboardingView>(`/api/onboarding/stage-one/${encodeURIComponent(clientId)}/decide`, {
      method: 'POST',
      body: JSON.stringify({ revision, decision, ...payload }),
    }),
};
