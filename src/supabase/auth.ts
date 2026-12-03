export type ControlledAuthErrorCode =
  | 'INVALID_CREDENTIALS'
  | 'EMAIL_VERIFICATION_REQUIRED'
  | 'ACCOUNT_LOCKED'
  | 'MFA_REQUIRED'
  | 'PROVIDER_UNAVAILABLE'
  | 'VALIDATION_ERROR'
  | 'VALIDATION_FAILED'
  | string;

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

export type PasswordStrengthLevel = 'weak' | 'fair' | 'strong' | 'very_strong';

export interface AdminPasswordStrengthResult {
  valid: boolean;
  errors: string[];
  message?: string;
  strength: PasswordStrengthLevel;
  checks: {
    minLength: boolean;
    uppercase: boolean;
    lowercase: boolean;
    number: boolean;
    special: boolean;
  };
}

export function validateAdminPasswordStrength(password: string): AdminPasswordStrengthResult {
  const checks = {
    minLength: password.length >= ADMIN_PASSWORD_MIN_LENGTH,
    uppercase: /[A-Z]/.test(password),
    lowercase: /[a-z]/.test(password),
    number: /[0-9]/.test(password),
    special: /[^A-Za-z0-9]/.test(password),
  };
  const errors: string[] = [];
  if (!checks.minLength) errors.push(`At least ${ADMIN_PASSWORD_MIN_LENGTH} characters required.`);
  if (!checks.uppercase) errors.push('Include an uppercase letter.');
  if (!checks.lowercase) errors.push('Include a lowercase letter.');
  if (!checks.number) errors.push('Include a number.');
  if (!checks.special) errors.push('Include a special character.');

  const passedCount = Object.values(checks).filter(Boolean).length;
  const strength: PasswordStrengthLevel =
    passedCount <= 2
      ? 'weak'
      : passedCount < 5
      ? 'fair'
      : password.length >= 16
      ? 'very_strong'
      : 'strong';

  return {
    valid: errors.length === 0,
    errors,
    message: errors[0],
    strength,
    checks,
  };
}

export function validateRegistrationInput(input: {
  email?: string;
  password?: string;
  confirmPassword?: string;
  requireConfirmPassword?: boolean;
  name?: string;
  firstName?: string;
  lastName?: string;
  legalFirstName?: string;
  legalLastName?: string;
  phone?: string;
  acceptedTerms?: boolean;
  requireTerms?: boolean;
  category?: string;
  company?: string;
}): { valid: boolean; error?: string; code?: string; message?: string } {
  const email = (input.email || '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    const msg = 'Please enter a valid email address.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  const pw = input.password || '';
  if (pw.length < 8) {
    const msg = 'Password must be at least 8 characters long.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  if (!/[A-Z]/.test(pw) || !/[a-z]/.test(pw) || !/[0-9]/.test(pw)) {
    const msg = 'Password must contain uppercase, lowercase, and numeric characters.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  if (input.requireConfirmPassword && input.confirmPassword !== undefined && input.confirmPassword !== pw) {
    const msg = 'Password confirmation does not match.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  if (input.requireTerms && !input.acceptedTerms) {
    const msg = 'You must accept the engagement terms to continue.';
    return { valid: false, error: msg, message: msg, code: 'VALIDATION_FAILED' };
  }
  return { valid: true };
}

export interface PasswordResetRequestResult {
  success: boolean;
  error?: string;
  message?: string;
  rateLimited?: boolean;
  cooldownSeconds?: number;
  auditEvent?: { timestamp?: string; [key: string]: unknown };
}

export async function requestPasswordReset(email: string): Promise<PasswordResetRequestResult> {
  if (!email.trim()) return { success: false, error: 'Enter your account email address.' };
  try {
    const res = await fetch('/api/auth/password-reset', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: email.trim().toLowerCase() }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) {
      return {
        success: false,
        error: body.error || 'Password recovery is unavailable in local runtime.',
        rateLimited: Boolean(body.rateLimited),
        cooldownSeconds: typeof body.cooldownSeconds === 'number' ? body.cooldownSeconds : undefined,
        auditEvent: body.auditEvent,
      };
    }
    return {
      success: true,
      message: body.message,
      cooldownSeconds: typeof body.cooldownSeconds === 'number' ? body.cooldownSeconds : undefined,
      auditEvent: body.auditEvent,
    };
  } catch {
    return { success: false, error: 'Password recovery service could not be reached.' };
  }
}

export async function requestAdminPasswordRecovery(email: string): Promise<PasswordResetRequestResult> {
  return requestPasswordReset(email);
}

export async function logout(): Promise<void> {
  if (typeof window !== 'undefined') {
    window.localStorage.removeItem('taxguard_session_token');
    window.localStorage.removeItem('token');
    window.localStorage.removeItem('taxguard_current_user');
  }
}
