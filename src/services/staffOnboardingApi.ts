import { getStoredToken } from './api';

export type StaffOnboardingStepKey =
  | 'VERIFY_EMAIL'
  | 'ACCEPT_INVITATION'
  | 'ENROLL_MFA'
  | 'ADMIN_APPROVAL'
  | 'ASSIGN_CLIENTS'
  | 'READY';

export const STEP_TEXT: Record<StaffOnboardingStepKey, { title: string; detail: string }> = {
  VERIFY_EMAIL: {
    title: 'Verify work email',
    detail: 'Confirm your invited work email address with the identity provider.',
  },
  ACCEPT_INVITATION: {
    title: 'Accept staff invitation',
    detail: 'Complete invitation verification using your administrator-issued one-time code.',
  },
  ENROLL_MFA: {
    title: 'Enroll authenticator (MFA)',
    detail: 'Set up an authenticator app so every sign-in uses AAL2 verification.',
  },
  ADMIN_APPROVAL: {
    title: 'Await independent administrator approval',
    detail: 'An administrator must approve your membership before client records open.',
  },
  ASSIGN_CLIENTS: {
    title: 'Practice assignment',
    detail: 'Your practice manager assigns cases and client grants for your role.',
  },
  READY: {
    title: 'Onboarding complete',
    detail: 'Your membership, authenticator, and assignments are active.',
  },
};

export class StaffOnboardingError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message || code);
    this.code = code;
  }
}

export interface StaffOnboardingStatus {
  membershipStatus: string;
  role?: string | null;
  invitationAcceptedAt?: string | null;
  mfa: {
    sessionAssurance: string;
    verifiedFactors: number | null;
  };
  activeAssignments: number;
  assignedClients: number;
  nextSteps: StaffOnboardingStepKey[];
}

export const staffOnboardingApi = {
  available(): boolean {
    return Boolean(getStoredToken());
  },
  async status(): Promise<StaffOnboardingStatus> {
    const token = getStoredToken();
    if (!token) throw new StaffOnboardingError('PROVIDER_TOKEN_REQUIRED');
    const res = await fetch('/api/staff-access/onboarding-status', {
      headers: { Authorization: `Bearer ${token}`, 'x-session-token': token },
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new StaffOnboardingError(body?.code || 'UNAVAILABLE', body?.error || 'Onboarding status failed');
    }
    return body as StaffOnboardingStatus;
  },
};
