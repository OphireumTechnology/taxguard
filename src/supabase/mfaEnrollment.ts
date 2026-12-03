import { isSupabaseConfigured, supabase } from './config';

export interface TotpEnrollment {
  factorId: string;
  qrCode: string;
  secret: string;
  uri?: string;
}

export async function beginTotpEnrollment(friendlyName = 'Staff Authenticator'): Promise<TotpEnrollment> {
  if (!isSupabaseConfigured() || !supabase) {
    throw new Error('Authenticator enrollment requires a configured identity provider.');
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: 'totp', friendlyName });
  if (error || !data) throw new Error(error?.message || 'Failed to start TOTP enrollment.');
  return {
    factorId: data.id,
    qrCode: data.totp.qr_code,
    secret: data.totp.secret,
    uri: data.totp.uri,
  };
}

export async function confirmTotpEnrollment(factorId: string, code: string): Promise<{ accessToken?: string }> {
  if (!isSupabaseConfigured() || !supabase) {
    throw new Error('Authenticator verification requires a configured identity provider.');
  }
  const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId });
  if (chErr || !challenge) throw new Error(chErr?.message || 'Failed to challenge authenticator.');
  const { error: verErr } = await supabase.auth.mfa.verify({
    factorId,
    challengeId: challenge.id,
    code: code.trim(),
  });
  if (verErr) throw new Error(verErr.message || 'Invalid verification code.');
  const { data: sessionData } = await supabase.auth.getSession();
  return { accessToken: sessionData.session?.access_token };
}

export async function cancelTotpEnrollment(factorId: string): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) return;
  await supabase.auth.mfa.unenroll({ factorId }).catch(() => {});
}
