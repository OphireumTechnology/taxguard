export class ClientMfaError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message || code);
    this.code = code;
  }
}

export type ClientMfaStatus =
  | { state: 'UNAVAILABLE' }
  | { state: 'NO_PROVIDER_SESSION' }
  | { state: 'ERROR' }
  | {
      state: 'READY';
      currentLevel: 'aal1' | 'aal2' | 'unknown';
      verifiedFactors: number;
      pendingFactors: number;
    };

export interface ClientTotpEnrollment {
  factorId: string;
  secret: string;
  qrCode: string;
}

export function clientMfaEnrollmentAvailable(): boolean {
  return false;
}

export function clientMfaErrorText(code?: string): string {
  if (code === 'INVALID_CODE') return 'The 6-digit authenticator code was rejected.';
  if (code === 'UNAVAILABLE') return 'Authenticator enrollment is unavailable in this environment.';
  return 'Authenticator setup could not be verified. Please try again.';
}

export async function readClientMfaStatus(): Promise<ClientMfaStatus> {
  return { state: 'UNAVAILABLE' };
}

export async function beginClientTotpEnrollment(): Promise<ClientTotpEnrollment> {
  throw new ClientMfaError('UNAVAILABLE', 'Identity provider TOTP enrollment is unavailable in standalone local runtime.');
}

export async function confirmClientTotpEnrollment(_factorId: string, _code: string): Promise<void> {
  throw new ClientMfaError('UNAVAILABLE');
}

export async function cancelClientTotpEnrollment(_factorId: string): Promise<void> {
  return;
}
