import { apiRequest } from './api';

export type RecoveryStep =
  | 'none'
  | 'awaiting_approval'
  | 'awaiting_reset'
  | 'reset_failed'
  | 'ready_for_enrollment'
  | 'awaiting_reactivation';

export class RecoveryEnrollmentError extends Error {
  constructor(
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'RecoveryEnrollmentError';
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
    available: () => false,
    async signIn() {
      throw new RecoveryEnrollmentError('RECOVERY_UNAVAILABLE', 'MFA recovery is not enabled in this environment.');
    },
    async step(): Promise<RecoveryStep> {
      return 'none';
    },
    async submit() {
      await apiRequest('/staff-access/recovery/submit', { method: 'POST' });
    },
    async signOut() {
      return;
    },
  };
}
