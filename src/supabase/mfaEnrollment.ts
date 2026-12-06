import { supabase, isSupabaseConfigured } from './config';

export interface TotpEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
}

export async function beginTotpEnrollment(): Promise<TotpEnrollment> {
  if (!supabase || !isSupabaseConfigured()) {
    throw new Error('Staff identity provider is not configured in this environment.');
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp' });
  if (error || !data) {
    throw new Error(error?.message || 'Unable to begin TOTP enrollment.');
  }
  return {
    factorId: data.id,
    qrCode: data.totp.qr_code,
    secret: data.totp.secret,
  };
}

export async function confirmTotpEnrollment(factorId: string, code: string): Promise<void> {
  if (!supabase || !isSupabaseConfigured()) {
    throw new Error('Staff identity provider is not configured in this environment.');
  }
  const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
  if (chErr || !challenge) {
    throw new Error(chErr?.message || 'Unable to issue authenticator challenge.');
  }
  const { error } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code,
  });
  if (error) {
    throw new Error(error.message || 'Verification code rejected.');
  }
}

export async function cancelTotpEnrollment(factorId: string): Promise<void> {
  if (!supabase || !isSupabaseConfigured()) return;
  await supabase.auth.mfa.unenroll({ factorId }).catch(() => undefined);
}
