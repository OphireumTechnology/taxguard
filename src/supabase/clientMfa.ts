import { isSupabaseConfigured, supabase } from './config';

export interface ClientMfaStatus {
  state?: string;
  enrolled?: boolean;
  verified?: boolean;
  factorId?: string;
  currentLevel?: string | null;
  nextLevel?: string | null;
  factors?: Array<{ id: string; friendlyName?: string; status?: string; createdAt?: string }>;
  [key: string]: any;
}

export interface ClientTotpEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
  uri?: string;
}

export class ClientMfaError extends Error {
  code: string;
  constructor(message: string, code = 'CLIENT_MFA_ERROR') {
    super(message);
    this.name = 'ClientMfaError';
    this.code = code;
  }
}

export function clientMfaEnrollmentAvailable(): boolean {
  return isSupabaseConfigured() && Boolean(supabase);
}

export function clientMfaErrorText(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to update multi-factor authentication settings.';
}

export async function readClientMfaStatus(): Promise<ClientMfaStatus> {
  if (!isSupabaseConfigured() || !supabase) {
    return { state: 'unavailable', enrolled: false, verified: false, factors: [] };
  }
  const [{ data: aal }, { data: factors }] = await Promise.all([
    supabase.auth.mfa.getAuthenticatorAssuranceLevel(),
    supabase.auth.mfa.listFactors(),
  ]);
  const totp = factors?.totp ?? [];
  const verified = totp.find((f) => f.status === 'verified');
  return {
    state: verified ? 'enrolled' : 'not_enrolled',
    enrolled: totp.length > 0,
    verified: Boolean(verified),
    factorId: verified?.id ?? totp[0]?.id,
    currentLevel: aal?.currentLevel ?? null,
    nextLevel: aal?.nextLevel ?? null,
    factors: totp.map((f) => ({
      id: f.id,
      friendlyName: f.friendly_name ?? undefined,
      status: f.status,
      createdAt: f.created_at,
    })),
  };
}

export async function beginClientTotpEnrollment(friendlyName = 'Client Authenticator'): Promise<ClientTotpEnrollment> {
  if (!isSupabaseConfigured() || !supabase) {
    throw new ClientMfaError('MFA enrollment is not configured in this environment.', 'UNAVAILABLE');
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName });
  if (error || !data) throw new ClientMfaError(error?.message || 'Failed to begin TOTP enrollment.');
  return {
    factorId: data.id,
    qrCode: data.totp.qr_code,
    secret: data.totp.secret,
    uri: data.totp.uri,
  };
}

export async function confirmClientTotpEnrollment(factorId: string, code: string): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) {
    throw new ClientMfaError('MFA enrollment is not configured.', 'UNAVAILABLE');
  }
  const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
  if (chErr || !challenge) throw new ClientMfaError(chErr?.message || 'Failed to create MFA challenge.');
  const { error: verErr } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code: code.trim(),
  });
  if (verErr) throw new ClientMfaError(verErr.message || 'Invalid verification code.');
}

export async function cancelClientTotpEnrollment(factorId: string): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) return;
  await supabase.auth.mfa.unenroll({ factorId }).catch(() => {});
}
