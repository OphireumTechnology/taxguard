import { supabase, isSupabaseConfigured } from '../supabase/config';
import { apiEndpoint } from '../config/apiEndpoint';

export interface StaffInvitationDetails {
  email: string;
  role: string;
  legalFirstName?: string;
  legalLastName?: string;
  expiresAt?: string;
}

export class StaffInvitationFlowError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export interface StaffInvitationApi {
  authenticate(
    mode: 'signin' | 'signup',
    email: string,
    password: string,
  ): Promise<{ emailVerificationRequired: boolean }>;
  lookup(token: string): Promise<StaffInvitationDetails>;
  mfaState(): Promise<{ kind: 'ready' | 'enroll' | 'challenge'; factorId?: string }>;
  challenge(factorId: string, code: string): Promise<void>;
  accept(token: string): Promise<void>;
  signOut(): Promise<void>;
}

export function createStaffInvitationApi(): StaffInvitationApi {
  return {
    async authenticate(mode, email, password) {
      if (!supabase || !isSupabaseConfigured()) {
        throw new StaffInvitationFlowError(
          'Staff invitation onboarding requires an active authentication provider.',
          'PROVIDER_NOT_CONFIGURED',
        );
      }
      if (mode === 'signup') {
        const { data, error } = await supabase.auth.signUp({ email, password });
        if (error) throw new StaffInvitationFlowError(error.message);
        return { emailVerificationRequired: !data.session };
      }
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw new StaffInvitationFlowError(error.message);
      return { emailVerificationRequired: false };
    },
    async lookup(token) {
      const res = await fetch(apiEndpoint(`/api/staff-access/invitations/lookup`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) throw new StaffInvitationFlowError('Invitation could not be verified.');
      return res.json();
    },
    async mfaState() {
      if (!supabase || !isSupabaseConfigured()) return { kind: 'enroll' };
      const { data: factors } = await supabase.auth.mfa.listFactors();
      const verified = factors?.totp?.find((f) => f.status === 'verified');
      if (!verified) return { kind: 'enroll' };
      const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
      if (aal?.currentLevel === 'aal2') return { kind: 'ready', factorId: verified.id };
      return { kind: 'challenge', factorId: verified.id };
    },
    async challenge(factorId, code) {
      if (!supabase || !isSupabaseConfigured()) {
        throw new StaffInvitationFlowError(
          'MFA challenge verification requires an active authentication provider.',
          'PROVIDER_NOT_CONFIGURED',
        );
      }
      const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
      if (error) throw new StaffInvitationFlowError(error.message);
    },
    async accept(token) {
      const res = await fetch(apiEndpoint(`/api/staff-access/invitations/accept`), {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token }),
      });
      if (!res.ok) throw new StaffInvitationFlowError('Unable to accept invitation.');
    },
    async signOut() {
      if (supabase && isSupabaseConfigured()) {
        await supabase.auth.signOut().catch(() => undefined);
      }
    },
  };
}
