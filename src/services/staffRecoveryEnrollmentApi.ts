import { supabase, isSupabaseConfigured } from '../supabase/config';
import { apiEndpoint } from '../config/apiEndpoint';

export type RecoveryStep =
  | 'none'
  | 'awaiting_approval'
  | 'awaiting_reset'
  | 'reset_failed'
  | 'ready_for_enrollment'
  | 'awaiting_reactivation';

export class RecoveryEnrollmentError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export interface RecoveryEnrollmentApi {
  available(): boolean;
  signIn(email: string, password: string): Promise<void>;
  step(): Promise<RecoveryStep>;
  submit(): Promise<void>;
  signOut(): Promise<void>;
}

export function createRecoveryEnrollmentApi(): RecoveryEnrollmentApi {
  return {
    available: () => isSupabaseConfigured(),
    async signIn(email, password) {
      if (!supabase || !isSupabaseConfigured()) {
        throw new RecoveryEnrollmentError('MFA recovery provider is unavailable.');
      }
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw new RecoveryEnrollmentError(error.message);
    },
    async step() {
      const res = await fetch(apiEndpoint('/api/staff-access/recovery/self-step'));
      if (!res.ok) throw new RecoveryEnrollmentError('Unable to check recovery status.');
      const data = await res.json();
      return (data?.step as RecoveryStep) || 'none';
    },
    async submit() {
      const res = await fetch(apiEndpoint('/api/staff-access/recovery/self-submit'), {
        method: 'POST',
      });
      if (!res.ok) throw new RecoveryEnrollmentError('Unable to submit authenticator verification.');
    },
    async signOut() {
      if (supabase && isSupabaseConfigured()) {
        await supabase.auth.signOut().catch(() => undefined);
      }
    },
  };
}
