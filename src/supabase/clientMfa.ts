export type ClientMfaStatus =
  | {
      state: 'READY';
      currentLevel: 'aal1' | 'aal2' | 'unknown';
      verifiedFactors: number;
      pendingFactors: number;
      enrolled?: boolean;
      verified?: boolean;
      factorId?: string;
    }
  | {
      state: 'UNAVAILABLE' | 'NO_PROVIDER_SESSION' | 'ERROR';
      currentLevel?: 'aal1' | 'aal2' | 'unknown';
      verifiedFactors?: number;
      pendingFactors?: number;
      enrolled?: boolean;
      verified?: boolean;
      factorId?: string;
    };

export interface ClientTotpEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
  uri: string;
}

export class ClientMfaError extends Error {
  code?: string;
  constructor(message: string, code?: string) {
    super(message);
    this.code = code;
  }
}

export function clientMfaEnrollmentAvailable(): boolean {
  return false;
}

export function clientMfaErrorText(err: unknown): string {
  if (err instanceof Error) return err.message;
  if (typeof err === 'string' && err) return err;
  return 'Multi-factor authentication operation is unavailable.';
}

export async function readClientMfaStatus(): Promise<ClientMfaStatus> {
  return { state: 'UNAVAILABLE', enrolled: false, verified: false };
}

export async function beginClientTotpEnrollment(): Promise<ClientTotpEnrollment> {
  throw new ClientMfaError('Client MFA enrollment requires an active Supabase configuration.');
}

export async function confirmClientTotpEnrollment(_factorId: string, _code: string): Promise<void> {
  throw new ClientMfaError('Client MFA enrollment requires an active Supabase configuration.');
}

export async function cancelClientTotpEnrollment(_factorId: string): Promise<void> {
  return;
}
