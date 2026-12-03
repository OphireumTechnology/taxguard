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
  | 'DUPLICATE_REGISTRATION'
  | 'REGISTRATION_FAILED'
  | 'SESSION_ESTABLISHMENT_FAILED'
  | 'CLIENT_INITIALIZATION_FAILED'
  | 'CASE_INITIALIZATION_FAILED'
  | 'STAFF_MFA_ENROLLMENT_REQUIRED'
  | 'MFA_REQUIRED'
  | 'LOCAL_AUTH_UNAVAILABLE'
  | 'AUTH_UNAVAILABLE'
  | 'RATE_LIMITED'
  | string;

export const ADMIN_PASSWORD_MIN_LENGTH = 12;

export function sanitizeAuthErrorMessage(
  input: unknown,
  fallbackCode: ControlledAuthErrorCode = 'AUTH_UNAVAILABLE'
): { code: ControlledAuthErrorCode; message: string } {
  const raw =
    typeof input === 'string'
      ? input
      : input && typeof input === 'object' && 'message' in input
        ? String((input as { message?: unknown }).message || '')
        : '';
  const cleaned = raw.trim();
  if (!cleaned) {
    return { code: fallbackCode, message: 'Unable to complete authentication request. Please try again.' };
  }
  if (/invalid login credentials/i.test(cleaned)) {
    return { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password.' };
  }
  if (/email not confirmed/i.test(cleaned)) {
    return { code: 'EMAIL_VERIFICATION_REQUIRED', message: 'Please verify your email address before signing in.' };
  }
  return { code: fallbackCode, message: cleaned };
}

export function validateAdminPasswordStrength(password: string): {
  valid: boolean;
  message: string;
  strength: 'weak' | 'fair' | 'strong' | 'very_strong';
  checks: {
    minLength: boolean;
    uppercase: boolean;
    lowercase: boolean;
    number: boolean;
    special: boolean;
  };
  errors: string[];
  error?: string;
} {
  const checks = {
    minLength: password.length >= ADMIN_PASSWORD_MIN_LENGTH,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };
  const errors: string[] = [];
  if (!checks.minLength) errors.push(`Password must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.`);
  if (!checks.uppercase) errors.push('Include at least one uppercase letter.');
  if (!checks.lowercase) errors.push('Include at least one lowercase letter.');
  if (!checks.number) errors.push('Include at least one number.');
  if (!checks.special) errors.push('Include at least one special character.');
  const passed = Object.values(checks).filter(Boolean).length;
  const strength =
    passed <= 2 ? 'weak' : passed <= 4 ? 'fair' : password.length >= 16 ? 'very_strong' : 'strong';
  return {
    valid: errors.length === 0,
    message: errors[0] || 'Password meets enterprise security requirements.',
    strength,
    checks,
    errors,
    error: errors[0],
  };
}

export function validateRegistrationInput(
  nameOrInput:
    | string
    | {
        name?: string;
        firstName?: string;
        lastName?: string;
        email?: string;
        password?: string;
        confirmPassword?: string;
        phone?: string;
        [key: string]: any;
      },
  emailArg?: string,
  passwordArg?: string,
  confirmPasswordArg?: string
): {
  valid: boolean;
  code?: ControlledAuthErrorCode;
  errors: Record<string, string>;
  error?: string;
  message?: string;
} {
  const input: Record<string, any> =
    typeof nameOrInput === 'object' && nameOrInput !== null
      ? nameOrInput
      : { name: nameOrInput, email: emailArg, password: passwordArg, confirmPassword: confirmPasswordArg };
  const fullName = String(
    input.name || [input.firstName, input.lastName].filter(Boolean).join(' ') || ''
  ).trim();
  const email = String(input.email || '').trim();
  const password = String(input.password || '');
  const errors: Record<string, string> = {};
  if (fullName.length < 2) errors.name = 'Please enter your full name.';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    errors.email = 'Please enter a valid email address.';
  }
  if (!password || password.length < 8) {
    errors.password = 'Password must be at least 8 characters.';
  }
  if (input.confirmPassword !== undefined && password !== input.confirmPassword) {
    errors.confirmPassword = 'Passwords do not match.';
  }
  const firstError = Object.values(errors)[0];
  const valid = Object.keys(errors).length === 0;
  return {
    valid,
    ...(valid ? {} : { code: 'VALIDATION_FAILED' }),
    errors,
    error: firstError,
    message: firstError,
  };
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  if (!isSupabaseConfigured() || !supabase) return null;
  try {
    const { data } = await supabase.auth.getSession();
    return data.session?.access_token ?? null;
  } catch {
    return null;
  }
}

export async function loginWithEmail(
  email: string,
  password: string
): Promise<{
  success: boolean;
  accessToken?: string;
  emailVerificationRequired?: boolean;
  code?: ControlledAuthErrorCode;
  error?: string;
}> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      success: false,
      code: 'AUTH_UNAVAILABLE',
      error: 'Authentication provider is not configured in this environment.',
    };
  }
  try {
    const { data, error } = await supabase.auth.signInWithPassword({ email, password });
    if (error) {
      const s = sanitizeAuthErrorMessage(error, 'INVALID_CREDENTIALS');
      return {
        success: false,
        emailVerificationRequired: s.code === 'EMAIL_VERIFICATION_REQUIRED',
        code: s.code,
        error: s.message,
      };
    }
    return { success: true, accessToken: data.session?.access_token };
  } catch (err) {
    const s = sanitizeAuthErrorMessage(err, 'AUTH_UNAVAILABLE');
    return { success: false, code: s.code, error: s.message };
  }
}

export async function registerWithEmail(
  name: string,
  email: string,
  password: string,
  phone?: string,
  companyName?: string
): Promise<{
  success: boolean;
  accessToken?: string;
  emailVerificationRequired?: boolean;
  duplicateRegistration?: boolean;
  code?: ControlledAuthErrorCode;
  error?: string;
}> {
  if (!isSupabaseConfigured() || !supabase) {
    return {
      success: false,
      code: 'AUTH_UNAVAILABLE',
      error: 'Registration provider is not configured in this environment.',
    };
  }
  try {
    const { data, error } = await supabase.auth.signUp({
      email,
      password,
      options: {
        data: {
          name,
          ...(phone ? { phone } : {}),
          ...(companyName ? { companyName } : {}),
        },
      },
    });
    if (error) {
      const dup = /already registered/i.test(error.message || '');
      const s = sanitizeAuthErrorMessage(error, dup ? 'DUPLICATE_REGISTRATION' : 'REGISTRATION_FAILED');
      return {
        success: false,
        duplicateRegistration: dup,
        code: s.code,
        error: s.message,
      };
    }
    if (!data.session) {
      return { success: true, emailVerificationRequired: true };
    }
    return { success: true, accessToken: data.session.access_token };
  } catch (err) {
    const s = sanitizeAuthErrorMessage(err, 'AUTH_UNAVAILABLE');
    return { success: false, code: s.code, error: s.message };
  }
}

export async function logout(): Promise<void> {
  if (!isSupabaseConfigured() || !supabase) return;
  await supabase.auth.signOut().catch(() => {});
}

export async function supabaseMfaStatus(): Promise<{
  currentLevel: string | null;
  nextLevel: string | null;
  needsChallenge: boolean;
}> {
  if (!isSupabaseConfigured() || !supabase) {
    return { currentLevel: null, nextLevel: null, needsChallenge: false };
  }
  try {
    const { data } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    const currentLevel = data?.currentLevel ?? null;
    const nextLevel = data?.nextLevel ?? null;
    return {
      currentLevel,
      nextLevel,
      needsChallenge: currentLevel === 'aal1' && nextLevel === 'aal2',
    };
  } catch {
    return { currentLevel: null, nextLevel: null, needsChallenge: false };
  }
}

export async function verifySupabaseMfa(
  code: string
): Promise<{ success: boolean; accessToken?: string; error?: string }> {
  if (!isSupabaseConfigured() || !supabase) {
    return { success: false, error: 'MFA verification is unavailable.' };
  }
  try {
    const { data: factors } = await supabase.auth.mfa.listFactors();
    const totp = factors?.totp?.[0];
    if (!totp) return { success: false, error: 'No authenticator factor found.' };
    const { data: challenge, error: chErr } = await supabase.auth.mfa.challenge({ factorId: totp.id });
    if (chErr || !challenge) return { success: false, error: sanitizeAuthErrorMessage(chErr).message };
    const { error: verErr } = await supabase.auth.mfa.verify({
      factorId: totp.id,
      challengeId: challenge.id,
      code: code.trim(),
    });
    if (verErr) return { success: false, error: sanitizeAuthErrorMessage(verErr).message };
    const { data: sessionData } = await supabase.auth.getSession();
    return { success: true, accessToken: sessionData.session?.access_token };
  } catch (err) {
    return { success: false, error: sanitizeAuthErrorMessage(err).message };
  }
}

export async function resendVerificationEmail(
  email: string
): Promise<{ success: boolean; message: string; error?: string }> {
  if (!isSupabaseConfigured() || !supabase) {
    return { success: false, message: '', error: 'Email verification service is not configured.' };
  }
  try {
    const { error } = await supabase.auth.resend({ type: 'signup', email });
    if (error) return { success: false, message: '', error: sanitizeAuthErrorMessage(error).message };
    return { success: true, message: 'Verification email sent.' };
  } catch (err) {
    return { success: false, message: '', error: sanitizeAuthErrorMessage(err).message };
  }
}

export async function requestPasswordReset(
  email: string,
  redirectTo?: string
): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  rateLimited?: boolean;
  cooldownSeconds?: number;
  auditEvent?: { event: string; timestamp: string };
}> {
  if (!isSupabaseConfigured() || !supabase) {
    return { success: false, error: 'Password reset service is not configured.' };
  }
  try {
    const { error } = await supabase.auth.resetPasswordForEmail(email, redirectTo ? { redirectTo } : undefined);
    if (error) return { success: false, error: sanitizeAuthErrorMessage(error).message };
    return {
      success: true,
      message: 'If an account matches this email, recovery instructions have been sent.',
      auditEvent: { event: 'PASSWORD_RECOVERY_REQUESTED', timestamp: new Date().toISOString() },
    };
  } catch (err) {
    return { success: false, error: sanitizeAuthErrorMessage(err).message };
  }
}

export async function requestAdminPasswordRecovery(
  email: string,
  redirectTo?: string
): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  rateLimited?: boolean;
  cooldownSeconds?: number;
  auditEvent?: { event: string; timestamp: string };
}> {
  return requestPasswordReset(email, redirectTo);
}
