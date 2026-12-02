import { apiRequest } from './api';

export interface StaffInvitationDetails {
  invitationId: string;
  email: string;
  legalFirstName: string;
  legalLastName: string;
  role: string;
  expiresAt?: string;
}

export class StaffInvitationFlowError extends Error {
  constructor(
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'StaffInvitationFlowError';
  }
}

export interface StaffInvitationApi {
  authenticate(
    mode: 'signin' | 'signup',
    email: string,
    password: string
  ): Promise<{ emailVerificationRequired?: boolean }>;
  lookup(token: string): Promise<StaffInvitationDetails>;
  mfaState(): Promise<{ kind: 'ready' | 'enroll' | 'challenge'; factorId?: string }>;
  challenge(factorId: string, code: string): Promise<void>;
  accept(token: string): Promise<void>;
  signOut(): Promise<void>;
}

export function createStaffInvitationApi(): StaffInvitationApi {
  return {
    async authenticate(mode, email, password) {
      return apiRequest('/staff-invitations/authenticate', {
        method: 'POST',
        body: JSON.stringify({ mode, email, password }),
      });
    },
    async lookup(token) {
      return apiRequest(`/staff-invitations/lookup?token=${encodeURIComponent(token)}`);
    },
    async mfaState() {
      return { kind: 'ready' };
    },
    async challenge(factorId, code) {
      await apiRequest('/staff-invitations/mfa-challenge', {
        method: 'POST',
        body: JSON.stringify({ factorId, code }),
      });
    },
    async accept(token) {
      await apiRequest('/staff-invitations/accept', {
        method: 'POST',
        body: JSON.stringify({ token }),
      });
    },
    async signOut() {
      return;
    },
  };
}
