import { apiRequest } from './api';

export type StaffOnboardingNextStep =
  | 'ACCEPT_INVITATION'
  | 'ENROLL_MFA'
  | 'AWAIT_APPROVAL'
  | 'READY';

export const STEP_TEXT: Record<StaffOnboardingNextStep, { title: string; detail: string }> = {
  ACCEPT_INVITATION: {
    title: 'Accept staff invitation',
    detail: 'Complete your staff invitation with an administrator-provided token.',
  },
  ENROLL_MFA: {
    title: 'Enroll multi-factor authentication',
    detail: 'Verify a TOTP authenticator factor before entering practice workspaces.',
  },
  AWAIT_APPROVAL: {
    title: 'Await administrator approval',
    detail: 'An administrator must approve your membership before client data becomes accessible.',
  },
  READY: {
    title: 'Onboarding complete',
    detail: 'Your staff membership, authenticator, and practice access are active.',
  },
};

export interface StaffOnboardingStatus {
  membershipStatus: string;
  role?: string | null;
  invitationAcceptedAt?: string | null;
  mfa: {
    sessionAssurance: 'aal1' | 'aal2' | 'unknown';
    verifiedFactors: number | null;
  };
  activeAssignments: number;
  assignedClients: number;
  nextSteps: StaffOnboardingNextStep[];
}

export class StaffOnboardingError extends Error {
  constructor(
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'StaffOnboardingError';
  }
}

export const staffOnboardingApi = {
  available(): boolean {
    return true;
  },
  async status(): Promise<StaffOnboardingStatus> {
    return apiRequest('/staff-onboarding/status');
  },
};
