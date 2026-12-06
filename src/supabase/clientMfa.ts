import { supabase, isSupabaseConfigured } from './config';

export interface ClientTotpEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
  uri?: string;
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

export class ClientMfaError extends Error {
  code: string;
  constructor(code: string, message?: string) {
    super(message || code);
    this.code = code;
  }
}

export function clientMfaEnrollmentAvailable(): boolean {
  return isSupabaseConfigured();
}

export function clientMfaErrorText(code?: string): string {
  switch (code) {
    case 'INVALID_CODE':
      return 'The 6-digit verification code was rejected. Check your authenticator clock and retry.';
    case 'UNAVAILABLE':
      return 'Identity provider MFA enrollment is not configured in this workspace.';
    default:
      return 'Authenticator setup could not be completed. Refresh and try again.';
  }
}

export async function readClientMfaStatus(): Promise<ClientMfaStatus> {
  if (!supabase || !isSupabaseConfigured()) {
    return { state: 'UNAVAILABLE' };
  }
  try {
    const { data: sessionData } = await supabase.auth.getSession();
    if (!sessionData?.session) return { state: 'NO_PROVIDER_SESSION' };
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const { data: aal } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    const totp = factors?.totp ?? [];
    return {
      state: 'READY',
      currentLevel: (aal?.currentLevel as 'aal1' | 'aal2') ?? 'unknown',
      verifiedFactors: totp.filter((f) => f.status === 'verified').length,
      pendingFactors: totp.filter((f) => f.status !== 'verified').length,
    };
  } catch {
    return { state: 'ERROR' };
  }
}

export async function beginClientTotpEnrollment(): Promise<ClientTotpEnrollment> {
  if (!supabase || !isSupabaseConfigured()) {
    throw new ClientMfaError('UNAVAILABLE');
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
  if (error || !data) throw new ClientMfaError('ENROLL_FAILED', error?.message);
  return {
    factorId: data.id,
    qrCode: data.totp.qr_code,
    secret: data.totp.secret,
    uri: data.totp.uri,
  };
}

export async function confirmClientTotpEnrollment(factorId: string, code: string): Promise<void> {
  if (!supabase || !isSupabaseConfigured()) throw new ClientMfaError('UNAVAILABLE');
  const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
  if (chErr || !challenge) throw new ClientMfaError('INVALID_CODE', chErr?.message);
  const { error } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code,
  });
  if (error) throw new ClientMfaError('INVALID_CODE', error.message);
}

export async function cancelClientTotpEnrollment(factorId: string): Promise<void> {
  if (!supabase || !isSupabaseConfigured()) return;
  await supabase.auth.mfa.unenroll({ factorId }).catch(() => undefined);
}
