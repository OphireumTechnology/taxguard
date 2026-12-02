import { supabase, isSupabaseConfigured } from './config';

export type AuthLifecycleState = 'INITIALIZING' | 'AUTHENTICATED' | 'UNAUTHENTICATED';

export type RegistrationResultState =
  | 'IDLE'
  | 'SUBMITTING'
  | 'ACCOUNT_CREATED'
  | 'EMAIL_VERIFICATION_REQUIRED'
  | 'ESTABLISHING_SESSION'
  | 'INITIALIZING_CLIENT'
  | 'INITIALIZING_CASE'
  | 'READY'
  | 'FAILED';

export type ControlledAuthErrorCode =
  | 'VALIDATION_FAILED'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_VERIFICATION_REQUIRED'
  | 'MFA_REQUIRED'
  | 'STAFF_MFA_ENROLLMENT_REQUIRED'
  | 'SESSION_ESTABLISHMENT_FAILED'
  | 'CLIENT_INITIALIZATION_FAILED'
  | 'CASE_INITIALIZATION_FAILED'
  | 'REGISTRATION_FAILED'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'RATE_LIMITED'
  | 'UNKNOWN_ERROR';

export const ADMIN_PASSWORD_MIN_LENGTH = 14;

export type AdminPasswordStrengthLevel = 'weak' | 'fair' | 'strong' | 'very_strong';

export interface AdminPasswordValidationResult {
  valid: boolean;
  error?: string;
  message?: string;
  strength: AdminPasswordStrengthLevel;
  checks: {
    minLength: boolean;
    uppercase: boolean;
    lowercase: boolean;
    number: boolean;
    special: boolean;
  };
}

export function validateAdminPasswordStrength(password: string): AdminPasswordValidationResult {
  const checks = {
    minLength: Boolean(password && password.length >= ADMIN_PASSWORD_MIN_LENGTH),
    uppercase: /[A-Z]/.test(password || ''),
    lowercase: /[a-z]/.test(password || ''),
    number: /[0-9]/.test(password || ''),
    special: /[^A-Za-z0-9]/.test(password || ''),
  };
  const passed = Object.values(checks).filter(Boolean).length;
  const valid = passed === 5;
  const strength: AdminPasswordStrengthLevel = valid
    ? password.length >= 18
      ? 'very_strong'
      : 'strong'
    : passed >= 3
      ? 'fair'
      : 'weak';

  if (!checks.minLength) {
    const msg = `Password must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.`;
    return { valid: false, error: msg, message: msg, strength, checks };
  }
  if (!valid) {
    const msg = 'Password must include uppercase, lowercase, numeric, and symbol characters.';
    return { valid: false, error: msg, message: msg, strength, checks };
  }
  return { valid: true, strength, checks };
}

export function validateRegistrationInput(input: {
  firstName?: string;
  lastName?: string;
  name?: string;
  email?: string;
  password?: string;
  confirmPassword?: string;
  requireConfirmPassword?: boolean;
  acceptedTerms?: boolean;
  requireTerms?: boolean;
  category?: string;
  company?: string;
  phone?: string;
}): {
  valid: boolean;
  error?: string;
  message?: string;
  code?: ControlledAuthErrorCode;
} {
  const fullName =
    input.name?.trim() ||
    [input.firstName?.trim(), input.lastName?.trim()].filter(Boolean).join(' ');
  if (!fullName) {
    const msg = 'Full name is required.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  if (!input.email?.trim() || !input.email.includes('@')) {
    const msg = 'Valid email address is required.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  if (!input.password || input.password.length < 8) {
    const msg = 'Password must be at least 8 characters.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  if (input.requireConfirmPassword && input.password !== input.confirmPassword) {
    const msg = 'Password confirmation does not match.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  if (input.requireTerms && !input.acceptedTerms) {
    const msg = 'You must accept the terms of service to register.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  return { valid: true };
}

export function sanitizeAuthErrorMessage(
  errOrMsg: unknown,
  fallbackCode: ControlledAuthErrorCode = 'UNKNOWN_ERROR'
): { code: ControlledAuthErrorCode; message: string } {
  const raw =
    typeof errOrMsg === 'string'
      ? errOrMsg
      : errOrMsg && typeof errOrMsg === 'object' && 'message' in errOrMsg
        ? String((errOrMsg as { message?: unknown }).message || '')
        : '';
  const code =
    errOrMsg && typeof errOrMsg === 'object' && 'code' in errOrMsg && typeof (errOrMsg as { code?: unknown }).code === 'string'
      ? ((errOrMsg as { code: string }).code as ControlledAuthErrorCode)
      : fallbackCode;
  const cleaned = raw
    ? raw.replace(/token=[^&\s]+/gi, 'token=[REDACTED]')
    : 'Authentication could not be completed.';
  return { code, message: cleaned };
}

export async function loginWithEmail(email: string, password: string): Promise<{
  success: boolean;
  accessToken?: string;
  emailVerificationRequired?: boolean;
  code?: ControlledAuthErrorCode;
  error?: string;
}> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      success: false,
      code: 'PROVIDER_NOT_CONFIGURED',
      error: 'Identity provider is not configured in this environment.',
    };
  }
  const { data, error } = await supabase.auth.signInWithPassword({ email, password });
  if (error) {
    const msg = error.message || '';
    if (msg.toLowerCase().includes('email not confirmed')) {
      return {
        success: false,
        emailVerificationRequired: true,
        code: 'EMAIL_VERIFICATION_REQUIRED',
        error: msg,
      };
    }
    const sanitized = sanitizeAuthErrorMessage(msg, 'INVALID_CREDENTIALS');
    return { success: false, code: 'INVALID_CREDENTIALS', error: sanitized.message };
  }
  return { success: Boolean(data.session?.access_token), accessToken: data.session?.access_token };
}

export async function registerWithEmail(
  nameOrPayload:
    | string
    | {
        email: string;
        password: string;
        metadata?: Record<string, any>;
      },
  emailArg?: string,
  passwordArg?: string,
  phoneArg?: string,
  companyArg?: string
): Promise<{
  success: boolean;
  accessToken?: string;
  emailVerificationRequired?: boolean;
  duplicateRegistration?: boolean;
  code?: ControlledAuthErrorCode;
  error?: string;
}> {
  const payload =
    typeof nameOrPayload === 'string'
      ? {
          email: emailArg || '',
          password: passwordArg || '',
          metadata: {
            full_name: nameOrPayload,
            ...(phoneArg ? { phone: phoneArg } : {}),
            ...(companyArg ? { company: companyArg } : {}),
          },
        }
      : nameOrPayload;

  if (!isSupabaseConfigured() || !supabase) {
    return {
      success: false,
      code: 'PROVIDER_NOT_CONFIGURED',
      error: 'Identity provider is not configured.',
    };
  }
  const { data, error } = await supabase.auth.signUp({
    email: payload.email,
    password: payload.password,
    options: { data: payload.metadata },
  });
  if (error) {
    const sanitized = sanitizeAuthErrorMessage(error.message, 'REGISTRATION_FAILED');
    return { success: false, code: 'REGISTRATION_FAILED', error: sanitized.message };
  }
  if (!data.session) {
    return { success: true, emailVerificationRequired: true };
  }
  return { success: true, accessToken: data.session.access_token };
}

export async function logout(): Promise<void> {
  if (supabase) {
    await supabase.auth.signOut().catch(() => {});
  }
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  if (!supabase) return null;
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ?? null;
}

export async function resendVerificationEmail(email: string): Promise<{ success: boolean; message: string; error?: string }> {
  if (!supabase) {
    return { success: false, message: '', error: 'Identity provider is not configured.' };
  }
  const { error } = await supabase.auth.resend({ type: 'signup', email });
  if (error) {
    const sanitized = sanitizeAuthErrorMessage(error.message);
    return { success: false, message: '', error: sanitized.message };
  }
  return { success: true, message: 'Verification email sent.' };
}

export async function requestPasswordReset(
  email: string,
  redirectTo?: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  if (!supabase) {
    return { success: false, error: 'Identity provider is not configured.' };
  }
  const { error } = await supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
  if (error) {
    const sanitized = sanitizeAuthErrorMessage(error.message);
    return { success: false, error: sanitized.message };
  }
  return {
    success: true,
    message: 'If an account exists for this email address, password recovery instructions have been sent.',
  };
}

export async function requestAdminPasswordRecovery(email: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  rateLimited?: boolean;
  cooldownSeconds?: number;
  auditEvent?: { timestamp?: string };
}> {
  const redirectTo = typeof window !== 'undefined' ? `${window.location.origin}/admin/reset-password` : undefined;
  return requestPasswordReset(email, redirectTo);
}

export async function supabaseMfaStatus(): Promise<{ needsChallenge: boolean; enrolled: boolean }> {
  if (!supabase) return { needsChallenge: false, enrolled: false };
  const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
  const needsChallenge = data?.nextLevel === 'aal2' && data?.currentLevel !== 'aal2';
  return { needsChallenge, enrolled: data?.nextLevel === 'aal2' };
}

export async function verifySupabaseMfa(code: string): Promise<{ success: boolean; accessToken?: string; error?: string }> {
  if (!supabase) return { success: false, error: 'Identity provider is not configured.' };
  const { data: factors } = await supabase.auth.mfa.listFactors();
  const totp = factors?.totp?.[0];
  if (!totp) return { success: false, error: 'No authenticator factor enrolled.' };
  const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId: totp.id });
  if (chErr || !challenge) return { success: false, error: chErr?.message || 'MFA challenge failed.' };
  const { error: verErr } = await supabase.auth.mfa.verify({ factorId: totp.id, challengeId: challenge.id, code });
  if (verErr) return { success: false, error: verErr.message || 'Invalid authenticator code.' };
  const accessToken = await getSupabaseAccessToken();
  return { success: Boolean(accessToken), accessToken: accessToken || undefined };
}
