import { apiRequest } from './api';
import { loginWithEmail, logout, registerWithEmail, supabaseMfaStatus } from '../supabase/auth';

export interface StaffInvitationDetails {
  id?: string;
  email: string;
  name?: string;
  role: string;
  status: string;
  expiresAt?: string;
  requiresMfa?: boolean;
  [key: string]: any;
}

export class StaffInvitationFlowError extends Error {
  code: string;
  status: number;
  constructor(message: string, code = 'INVITATION_ERROR', status = 400) {
    super(message);
    this.name = 'StaffInvitationFlowError';
    this.code = code;
    this.status = status;
  }
}

export interface StaffInvitationApi {
  lookup(token: string): Promise<StaffInvitationDetails>;
  accept(token: string, payload?: Record<string, any>): Promise<any>;
  authenticate(mode: 'signin' | 'signup', email: string, password: string): Promise<any>;
  signOut(): Promise<void>;
  mfaState(): Promise<{ kind: 'ready' | 'enroll' | 'challenge'; factorId?: string }>;
  challenge?(factorId: string, code: string): Promise<any>;
  [key: string]: any;
}

export function createStaffInvitationApi(): StaffInvitationApi {
  return {
    async lookup(token: string) {
      return apiRequest(`/api/staff/invitations/lookup?token=${encodeURIComponent(token)}`);
    },
    async accept(token: string, payload?: Record<string, any>) {
      return apiRequest('/api/staff/invitations/accept', {
        method: 'POST',
        body: { token, ...(payload || {}) },
      });
    },
    async authenticate(mode: 'signin' | 'signup', email: string, password: string) {
      if (mode === 'signup') {
        const res = await registerWithEmail(email.split('@')[0], email, password);
        if (!res.success) throw new StaffInvitationFlowError(res.error || 'Could not create account.');
        return res;
      }
      const res = await loginWithEmail(email, password);
      if (!res.success && !res.emailVerificationRequired) {
        throw new StaffInvitationFlowError(res.error || 'Invalid credentials.');
      }
      return res;
    },
    async signOut() {
      await logout();
    },
    async mfaState() {
      const st = await supabaseMfaStatus();
      if (st.currentLevel === 'aal2') return { kind: 'ready' };
      if (st.needsChallenge) return { kind: 'challenge' };
      return { kind: 'enroll' };
    },
  };
}
