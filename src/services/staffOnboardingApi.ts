import { apiRequest } from './api';

export interface StaffOnboardingStatus {
  status: string;
  currentStep?: string;
  steps?: Array<{ key: string; label?: string; completed: boolean; status?: string }>;
  role?: string;
  approvedAt?: string | null;
  [key: string]: any;
}

export const STEP_TEXT: Record<string, { title: string; detail: string }> = {
  invitation_accepted: {
    title: 'Invitation Accepted',
    detail: 'Staff invitation verified and accepted.',
  },
  mfa_enrolled: {
    title: 'Authenticator Enrolled',
    detail: 'Multi-factor authenticator factor verified.',
  },
  profile_completed: {
    title: 'Profile Submitted',
    detail: 'Professional profile and credentials submitted.',
  },
  admin_approved: {
    title: 'Administrator Approved',
    detail: 'Independent Super Administrator approval completed.',
  },
  active: {
    title: 'Workspace Active',
    detail: 'Authorized workspace access activated.',
  },
};

export class StaffOnboardingError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'STAFF_ONBOARDING_ERROR') {
    super(message);
    this.name = 'StaffOnboardingError';
    this.status = status;
    this.code = code;
  }
}

export const staffOnboardingApi: Record<string, any> = {
  async getStatus(): Promise<StaffOnboardingStatus> {
    return apiRequest('/api/staff/onboarding/status');
  },
  async status(): Promise<StaffOnboardingStatus> {
    return apiRequest('/api/staff/onboarding/status');
  },
  async submit(payload: Record<string, any>) {
    return apiRequest('/api/staff/onboarding/submit', { method: 'POST', body: payload });
  },
};
