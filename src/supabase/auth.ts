import { supabase, isSupabaseConfigured } from './config';

export type ControlledAuthErrorCode =
  | 'VALIDATION_FAILED'
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_VERIFICATION_REQUIRED'
  | 'EMAIL_IN_USE'
  | 'WEAK_PASSWORD'
  | 'PROVIDER_NOT_CONFIGURED'
  | 'RATE_LIMITED'
  | 'REGISTRATION_FAILED';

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

export const ADMIN_PASSWORD_MIN_LENGTH = 12;

export function validateAdminPasswordStrength(password: string): {
  valid: boolean;
  message?: string;
  strength: 'weak' | 'fair' | 'strong' | 'very_strong';
  checks: {
    minLength: boolean;
    uppercase: boolean;
    lowercase: boolean;
    number: boolean;
    special: boolean;
  };
} {
  const pwd = password || '';
  const checks = {
    minLength: pwd.length >= ADMIN_PASSWORD_MIN_LENGTH,
    uppercase: /[A-Z]/.test(pwd),
    lowercase: /[a-z]/.test(pwd),
    number: /[0-9]/.test(pwd),
    special: /[^A-Za-z0-9]/.test(pwd),
  };

  const score = Object.values(checks).filter(Boolean).length;
  const strength: 'weak' | 'fair' | 'strong' | 'very_strong' =
    score <= 2 ? 'weak' : score === 3 ? 'fair' : score === 4 ? 'strong' : 'very_strong';

  if (!checks.minLength) {
    return {
      valid: false,
      message: `Password must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.`,
      strength,
      checks,
    };
  }
  if (!checks.uppercase || !checks.lowercase || !checks.number || !checks.special) {
    return {
      valid: false,
      message: 'Password must include uppercase, lowercase, number, and special characters.',
      strength,
      checks,
    };
  }
  return { valid: true, strength, checks };
}

export function validateRegistrationInput(input: {
  firstName: string;
  middleName?: string;
  lastName: string;
  email: string;
  phone: string;
  password: string;
  confirmPassword?: string;
  requireConfirmPassword?: boolean;
  acceptedTerms?: boolean;
  requireTerms?: boolean;
  category?: string;
  company?: string;
  preferredChannel?: string;
  timeZone?: string;
  referralSource?: string;
}): {
  valid: boolean;
  code?: ControlledAuthErrorCode;
  message?: string;
  normalizedEmail?: string;
  normalizedPhoneE164?: string;
} {
  const email = (input.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return { valid: false, code: 'VALIDATION_FAILED', message: 'Enter a valid email address.' };
  }
  if (!input.firstName?.trim() || !input.lastName?.trim()) {
    return { valid: false, code: 'VALIDATION_FAILED', message: 'First and last name are required.' };
  }
  if ((input.password || '').length < 8) {
    return { valid: false, code: 'WEAK_PASSWORD', message: 'Password must be at least 8 characters.' };
  }
  if (input.requireConfirmPassword && input.password !== input.confirmPassword) {
    return { valid: false, code: 'VALIDATION_FAILED', message: 'Passwords do not match.' };
  }
  if (input.requireTerms && !input.acceptedTerms) {
    return { valid: false, code: 'VALIDATION_FAILED', message: 'Please accept the terms of service.' };
  }
  return {
    valid: true,
    normalizedEmail: email,
    normalizedPhoneE164: (input.phone || '').trim(),
  };
}

export async function requestPasswordReset(
  email: string,
): Promise<{ success: boolean; message?: string; error?: string }> {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return { success: false, error: 'Enter a valid email address.' };
  }
  if (supabase && isSupabaseConfigured()) {
    const { error } = await supabase.auth.resetPasswordForEmail(normalized);
    if (error) return { success: false, error: error.message };
  }
  return {
    success: true,
    message: 'If an account matches this email, password reset instructions have been sent.',
  };
}

export async function requestAdminPasswordRecovery(email: string): Promise<{
  success: boolean;
  message?: string;
  error?: string;
  rateLimited?: boolean;
  cooldownSeconds?: number;
  auditEvent?: { timestamp: string };
}> {
  const normalized = email.trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized)) {
    return { success: false, error: 'Enter a valid administrator email address.' };
  }
  if (supabase && isSupabaseConfigured()) {
    const { error } = await supabase.auth.resetPasswordForEmail(normalized, {
      redirectTo: `${window.location.origin}/admin/login`,
    });
    if (error) {
      return { success: false, error: error.message };
    }
  }
  return {
    success: true,
    cooldownSeconds: 60,
    auditEvent: { timestamp: new Date().toISOString() },
    message:
      'If an authorized administrator account exists for this email address, recovery instructions have been queued.',
  };
}

export async function logout(): Promise<void> {
  if (supabase && isSupabaseConfigured()) {
    await supabase.auth.signOut().catch(() => undefined);
  }
}
