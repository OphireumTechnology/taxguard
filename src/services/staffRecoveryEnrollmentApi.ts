export type RecoveryStep =
  | 'none'
  | 'awaiting_approval'
  | 'awaiting_reset'
  | 'reset_failed'
  | 'ready_for_enrollment'
  | 'awaiting_reactivation';

export class RecoveryEnrollmentError extends Error {
  constructor(message: string) {
    super(message);
  }
}

export interface RecoveryEnrollmentApi {
  available: () => boolean;
  signIn: (email: string, password: string) => Promise<void>;
  step: () => Promise<RecoveryStep>;
  submit: () => Promise<void>;
  signOut: () => Promise<void>;
}

export function createRecoveryEnrollmentApi(): RecoveryEnrollmentApi {
  return {
    available: () => false,
    async signIn() {
      throw new RecoveryEnrollmentError('Recovery enrollment is unavailable in standalone local runtime.');
    },
    async step() {
      return 'none';
    },
    async submit() {
      throw new RecoveryEnrollmentError('Recovery submission is unavailable.');
    },
    async signOut() {
      return;
    },
  };
}
