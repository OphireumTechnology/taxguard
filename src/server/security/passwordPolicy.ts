import { MAX_PASSWORD_LENGTH } from './authSecurity';

/**
 * Centralized password policy definition (AG-D012 / AG-D014).
 *
 * Owner decision AG-D014 remains PENDING:
 * - Current route minimum lengths are preserved unchanged (8 chars on legacy/local auth routes,
 *   12 chars on invitation, recovery, and registration routes) so existing valid credentials and
 *   tests are not invalidated before explicit owner approval.
 * - Maximum length (1024 chars) IS enforced before synchronous PBKDF2/scrypt hashing on every
 *   authentication route to prevent CPU/memory exhaustion (AG-D004 / AG-D012).
 */
export { MAX_PASSWORD_LENGTH };
export const PROPOSED_MIN_PASSWORD_LENGTH = 12;
export const UNIFIED_MIN_POLICY_APPROVED = false;

export type PasswordPolicyRoute =
  | 'legacy_register'
  | 'legacy_change_password'
  | 'legacy_reset_password'
  | 'client_registration'
  | 'staff_invitation_accept'
  | 'local_password_recovery';

export const ACTIVE_MIN_PASSWORD_LENGTH: Record<PasswordPolicyRoute, number> = {
  legacy_register: 8,
  legacy_change_password: 8,
  legacy_reset_password: 8,
  client_registration: 12,
  staff_invitation_accept: 12,
  local_password_recovery: 12,
};

export interface PasswordValidationResult {
  ok: boolean;
  code?: 'PASSWORD_REQUIRED' | 'PASSWORD_TOO_SHORT' | 'PASSWORD_TOO_LONG' | 'PASSWORD_COMPLEXITY_FAILED';
  error?: string;
}

export function getEffectiveMinPasswordLength(route: PasswordPolicyRoute): number {
  return UNIFIED_MIN_POLICY_APPROVED
    ? PROPOSED_MIN_PASSWORD_LENGTH
    : ACTIVE_MIN_PASSWORD_LENGTH[route];
}

export function validatePasswordPolicy(
  password: unknown,
  route: PasswordPolicyRoute,
  options: { requireComplexity?: boolean } = {},
): PasswordValidationResult {
  if (typeof password !== 'string' || password.length === 0) {
    return { ok: false, code: 'PASSWORD_REQUIRED', error: 'Password is required.' };
  }
  if (password.length > MAX_PASSWORD_LENGTH) {
    return { ok: false, code: 'PASSWORD_TOO_LONG', error: 'Password exceeds maximum allowed length.' };
  }
  const minLength = getEffectiveMinPasswordLength(route);
  if (password.length < minLength) {
    return {
      ok: false,
      code: 'PASSWORD_TOO_SHORT',
      error: `Password must be at least ${minLength} characters.`,
    };
  }
  if (options.requireComplexity) {
    if (!/[A-Z]/.test(password) || !/[a-z]/.test(password) || !/\d/.test(password)) {
      return {
        ok: false,
        code: 'PASSWORD_COMPLEXITY_FAILED',
        error: 'Password must include uppercase, lowercase, and numeric characters.',
      };
    }
  }
  return { ok: true };
}
