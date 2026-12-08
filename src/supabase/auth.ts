/**
 * Supabase Authentication Service for TaxGuard AI
 * Replaces Firebase client authentication while preserving all role and security invariants.
 *
 * Security Invariant: The frontend NEVER sets or trusts its own role.
 * Roles and professional authorization must be obtained from authoritative TaxGuard records
 * through the server session bridge (/api/auth/supabase-session).
 */

import { supabase } from './config';
import { UserRole } from '../types';
import { signOutProviderSession } from './providerSignOut';
import { getAuthorizedAdminRecoveryRedirectUrl } from '../config/authRecoveryPolicy';
import { apiEndpoint } from '../config/apiEndpoint';
import {
  normalizePhoneToE164,
  validateInternationalPhone
} from '../utils/phoneFormat';

export function createRegistrationCorrelationId(): string {
  const bytes = new Uint8Array(12);
  if (typeof globalThis.crypto !== 'undefined' && typeof globalThis.crypto.getRandomValues === 'function') {
    globalThis.crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `reg_${hex}`;
}

export type ControlledAuthErrorCode =
  | 'REGISTRATION_FAILED'
  | 'REGISTRATION_DISABLED'
  | 'EMAIL_DELIVERY_UNAVAILABLE'
  | 'ACCOUNT_STORE_FAILED'
  | 'EMAIL_VERIFICATION_REQUIRED'
  | 'SESSION_ESTABLISHMENT_FAILED'
  | 'CLIENT_INITIALIZATION_FAILED'
  | 'TENANT_ACCESS_DENIED'
  | 'CASE_INITIALIZATION_FAILED'
  | 'AUTH_SERVICE_UNAVAILABLE'
  | 'AUTH_NOT_CONFIGURED'
  | 'DUPLICATE_REGISTRATION'
  | 'INVALID_CREDENTIALS'
  | 'VALIDATION_FAILED';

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

export type AuthLifecycleState =
  | 'INITIALIZING'
  | 'AUTHENTICATED'
  | 'UNAUTHENTICATED'
  | 'ERROR';

export interface AuthUserProfile {
  uid: string;
  email: string;
  fullName: string;
  role: UserRole;
  phone?: string;
  organizationId?: string;
  status: 'active' | 'suspended' | 'pending';
  emailVerified: boolean;
  createdAt?: string;
}

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmailFormat(email: string): { valid: boolean; message?: string } {
  const normalized = (email || '').trim().toLowerCase();
  if (!normalized) {
    return { valid: false, message: 'Email address is required.' };
  }
  if (!EMAIL_REGEX.test(normalized)) {
    return { valid: false, message: 'Please enter a valid email address.' };
  }
  return { valid: true };
}

export function validatePasswordStrength(password: string): {
  valid: boolean;
  isValid: boolean;
  errors: string[];
  message?: string;
} {
  const errors: string[] = [];
  if (!password || password.length < 8) {
    errors.push('Password must be at least 8 characters long.');
  }
  if (!/[A-Z]/.test(password || '')) {
    errors.push('Password must contain at least one uppercase letter.');
  }
  if (!/[a-z]/.test(password || '')) {
    errors.push('Password must contain at least one lowercase letter.');
  }
  if (!/[0-9]/.test(password || '')) {
    errors.push('Password must contain at least one number.');
  }
  if (!/[^A-Za-z0-9]/.test(password || '')) {
    errors.push('Password must contain at least one special character.');
  }

  const valid = errors.length === 0;
  return {
    valid,
    isValid: valid,
    errors,
    message: errors[0]
  };
}

export const ADMIN_PASSWORD_MIN_LENGTH = 16;

export interface AdminPasswordPolicyResult {
  valid: boolean;
  score: number;
  strength: 'weak' | 'fair' | 'strong' | 'very_strong';
  checks: {
    minLength: boolean;
    uppercase: boolean;
    lowercase: boolean;
    number: boolean;
    special: boolean;
    noRepeatingRun: boolean;
  };
  errors: string[];
  message?: string;
}

/**
 * Enforces the Destria Super Administrator password policy:
 * minimum 16 characters, uppercase, lowercase, numeric, special character,
 * and rejection of trivial repeated-character sequences.
 */
export function validateAdminPasswordStrength(password: string): AdminPasswordPolicyResult {
  const value = typeof password === 'string' ? password : '';
  const trimmedNonEmpty = value.trim().length > 0;
  const checks = {
    minLength: value.length >= ADMIN_PASSWORD_MIN_LENGTH,
    uppercase: /[A-Z]/.test(value),
    lowercase: /[a-z]/.test(value),
    number: /[0-9]/.test(value),
    special: /[^A-Za-z0-9\s]/.test(value),
    noRepeatingRun: trimmedNonEmpty && !/(.)\1{4,}/.test(value)
  };

  const errors: string[] = [];
  if (!checks.minLength) {
    errors.push(`Administrator passwords must be at least ${ADMIN_PASSWORD_MIN_LENGTH} characters long.`);
  }
  if (!checks.uppercase) {
    errors.push('Include at least one uppercase letter (A-Z).');
  }
  if (!checks.lowercase) {
    errors.push('Include at least one lowercase letter (a-z).');
  }
  if (!checks.number) {
    errors.push('Include at least one number (0-9).');
  }
  if (!checks.special) {
    errors.push('Include at least one special character (e.g., !@#$%^&*).');
  }
  if (!checks.noRepeatingRun) {
    errors.push('Avoid long repeating character sequences or whitespace-only passwords.');
  }

  const passedCount = Object.values(checks).filter(Boolean).length;
  const valid = errors.length === 0;
  const strength: AdminPasswordPolicyResult['strength'] =
    !valid && passedCount <= 2
      ? 'weak'
      : !valid
        ? 'fair'
        : value.length >= 20
          ? 'very_strong'
          : 'strong';

  return {
    valid,
    score: passedCount,
    strength,
    checks,
    errors,
    message: errors[0]
  };
}

export interface RegistrationValidationInput {
  firstName?: string;
  lastName?: string;
  fullName?: string;
  email: string;
  phone?: string;
  password?: string;
  confirmPassword?: string;
  requireConfirmPassword?: boolean;
  acceptedTerms?: boolean;
  requireTerms?: boolean;
  category?: string;
  company?: string;
  middleName?: string;
  preferredChannel?: string;
  timeZone?: string;
  referralSource?: string;
}

export function validateRegistrationInput(input: RegistrationValidationInput): {
  valid: boolean;
  code?: ControlledAuthErrorCode;
  message?: string;
  normalizedEmail?: string;
  normalizedPhoneE164?: string | null;
} {
  const nameToCheck =
    input.fullName?.trim() ||
    [input.firstName?.trim(), input.lastName?.trim()].filter(Boolean).join(' ');

  if (!nameToCheck || nameToCheck.length < 2) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'First and last name are required.'
    };
  }

  if (input.firstName !== undefined && !input.firstName.trim()) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'First name is required.'
    };
  }

  if (input.lastName !== undefined && !input.lastName.trim()) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'Last name is required.'
    };
  }

  if (/[\x00-\x1f\x7f]/.test(nameToCheck) || (input.middleName && /[\x00-\x1f\x7f]/.test(input.middleName))) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'Names may not contain control characters.'
    };
  }

  const emailCheck = validateEmailFormat(input.email);
  if (!emailCheck.valid) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: emailCheck.message
    };
  }

  let normalizedPhoneE164: string | null = null;
  if (input.phone !== undefined) {
    const phoneCheck = validateInternationalPhone(input.phone, {
      defaultCountry: 'US',
      required: true
    });
    if (!phoneCheck.valid || !phoneCheck.e164) {
      return {
        valid: false,
        code: 'VALIDATION_FAILED',
        message: phoneCheck.error || 'A valid mobile telephone number is required.'
      };
    }
    normalizedPhoneE164 = phoneCheck.e164;
  }

  if (input.category && input.category !== 'individual') {
    if (!input.company || !input.company.trim()) {
      return {
        valid: false,
        code: 'VALIDATION_FAILED',
        message: 'Entity or business legal name is required for business classifications.'
      };
    }
  }

  const pwCheck = validatePasswordStrength(input.password || '');
  if (!pwCheck.valid) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: pwCheck.message
    };
  }

  if (input.requireConfirmPassword || input.confirmPassword !== undefined) {
    if ((input.password || '') !== (input.confirmPassword || '')) {
      return {
        valid: false,
        code: 'VALIDATION_FAILED',
        message: 'Password confirmation does not match.'
      };
    }
  }

  if (input.requireTerms && !input.acceptedTerms) {
    return {
      valid: false,
      code: 'VALIDATION_FAILED',
      message: 'Please accept the Terms of Service, Privacy Policy and IRC § 7216 disclosure to proceed.'
    };
  }

  return {
    valid: true,
    normalizedEmail: input.email.trim().toLowerCase(),
    normalizedPhoneE164
  };
}

const DUPLICATE_ACCOUNT_MESSAGE =
  'Unable to complete registration with the provided email address. If you already have an account, please sign in or reset your password.';

/**
 * Maps a Supabase Auth error (stable `code`, error class name, lower-cased message) to a controlled code.
 * Returns null when the error is not one of the recognised causes.
 */
function classifySupabaseAuthError(
  code: string,
  name: string,
  lowerMessage: string
): { code: ControlledAuthErrorCode; message: string } | null {
  if (code === 'user_already_exists' || code === 'email_exists' || code === 'user_repeated_signup') {
    return { code: 'REGISTRATION_FAILED', message: DUPLICATE_ACCOUNT_MESSAGE };
  }
  if (code === 'signup_disabled' || code === 'email_provider_disabled') {
    return {
      code: 'REGISTRATION_DISABLED',
      message: 'New account registration is not open at the moment. Please contact Destria Tax Services for assistance.'
    };
  }
  // The project's mail sender refused or failed to send the confirmation email (for example the default
  // sender, which only delivers to project team addresses, or a misconfigured SMTP provider).
  if (
    code === 'email_address_not_authorized' ||
    lowerMessage.includes('error sending confirmation email') ||
    lowerMessage.includes('error sending confirmation mail') ||
    lowerMessage.includes('error sending magic link email')
  ) {
    return {
      code: 'EMAIL_DELIVERY_UNAVAILABLE',
      message: 'Your confirmation email could not be sent right now. Please try again later or contact Destria Tax Services.'
    };
  }
  if (code === 'over_email_send_rate_limit' || code === 'over_request_rate_limit') {
    return {
      code: 'AUTH_SERVICE_UNAVAILABLE',
      message: 'Access temporarily restricted due to multiple attempts. Please wait a moment and try again.'
    };
  }
  if (code === 'weak_password' || code === 'email_address_invalid' || code === 'validation_failed') {
    return {
      code: 'VALIDATION_FAILED',
      message: 'Please check your email address and choose a stronger password, then try again.'
    };
  }
  // Supabase reports a failure inside its own user store (for example a database trigger) this way.
  if (lowerMessage.includes('database error saving new user') || lowerMessage.includes('database error creating new user')) {
    return {
      code: 'ACCOUNT_STORE_FAILED',
      message: 'Your account could not be created because of a service error. Please try again later or contact Destria Tax Services.'
    };
  }
  // The browser could not reach Supabase Auth at all (network, DNS, CORS or an outage).
  if (name === 'AuthRetryableFetchError' || lowerMessage === 'failed to fetch' || lowerMessage.includes('networkerror')) {
    return {
      code: 'AUTH_SERVICE_UNAVAILABLE',
      message: 'The TaxGuard authentication service could not be reached. Please check your connection and try again.'
    };
  }
  return null;
}

/**
 * Sanitizes any upstream authentication error so raw SQL errors, Supabase internal
 * stack traces, JWTs, database URLs, or service-role keys are never exposed.
 */
export function sanitizeAuthErrorMessage(
  rawError: unknown,
  fallbackCode: ControlledAuthErrorCode = 'AUTH_SERVICE_UNAVAILABLE'
): { code: ControlledAuthErrorCode; message: string } {
  const rawMessage =
    typeof rawError === 'string'
      ? rawError
      : rawError && typeof (rawError as any).message === 'string'
        ? (rawError as any).message
        : '';

  const lower = rawMessage.toLowerCase();

  // Supabase Auth's stable error code (AuthApiError.code) identifies the cause precisely; the free-text
  // message is only a fallback. Each cause gets its own controlled code so a failed registration can be
  // diagnosed from the code the user sees, without exposing the upstream message.
  const upstreamCode =
    rawError && typeof (rawError as any).code === 'string' ? String((rawError as any).code).toLowerCase() : '';
  const upstreamName =
    rawError && typeof (rawError as any).name === 'string' ? String((rawError as any).name) : '';
  const classified = classifySupabaseAuthError(upstreamCode, upstreamName, lower);
  if (classified) return classified;

  if (lower.includes('supabase_not_configured')) {
    return {
      code: 'AUTH_NOT_CONFIGURED',
      message: 'Sign-in is not available because TaxGuard authentication has not been configured for this environment. Please contact your administrator.'
    };
  }

  if (
    lower.includes('already registered') ||
    lower.includes('already exists') ||
    lower.includes('user_already_exists') ||
    lower.includes('duplicate')
  ) {
    return {
      code: 'REGISTRATION_FAILED',
      message:
        'Unable to complete registration with the provided email address. If you already have an account, please sign in or reset your password.'
    };
  }

  if (
    lower.includes('email not confirmed') ||
    lower.includes('email_not_confirmed') ||
    lower.includes('verify your email')
  ) {
    return {
      code: 'EMAIL_VERIFICATION_REQUIRED',
      message:
        'Your email address has not been verified yet. Please check your inbox and verify your email to continue.'
    };
  }

  if (
    lower.includes('invalid login credentials') ||
    lower.includes('invalid email or password') ||
    lower.includes('invalid_credentials')
  ) {
    return {
      code: 'INVALID_CREDENTIALS',
      message: 'Invalid email or password combination. Please check your credentials and try again.'
    };
  }

  if (lower.includes('rate limit') || lower.includes('too many requests')) {
    return {
      code: 'AUTH_SERVICE_UNAVAILABLE',
      message: 'Access temporarily restricted due to multiple attempts. Please wait a moment and try again.'
    };
  }

  if (lower.includes('tenant_access_denied') || lower.includes('identity_denied')) {
    return {
      code: 'TENANT_ACCESS_DENIED',
      message: 'Access to this TaxGuard tenant is restricted. Please contact support.'
    };
  }

  if (lower.includes('client_initialization_failed')) {
    return {
      code: 'CLIENT_INITIALIZATION_FAILED',
      message: 'Your Client Tax Center profile could not be initialized. Please try again.'
    };
  }

  if (lower.includes('case_initialization_failed')) {
    return {
      code: 'CASE_INITIALIZATION_FAILED',
      message: 'Your Stage 01 onboarding case could not be initialized. Please try again.'
    };
  }

  if (lower.includes('session_establishment_failed') || lower.includes('invalid_token')) {
    return {
      code: 'SESSION_ESTABLISHMENT_FAILED',
      message: 'A secure TaxGuard session could not be established. Please sign in again.'
    };
  }

  if (fallbackCode === 'REGISTRATION_FAILED') {
    return {
      code: 'REGISTRATION_FAILED',
      message: 'Registration could not be completed at this time. Please verify your information and try again.'
    };
  }

  return {
    code: fallbackCode,
    message: 'The TaxGuard authentication service is temporarily unavailable. Please try again shortly.'
  };
}

export async function loginWithEmail(
  email: string,
  pass: string
): Promise<{
  success: boolean;
  user?: AuthUserProfile;
  accessToken?: string;
  code?: ControlledAuthErrorCode;
  emailVerificationRequired?: boolean;
  error?: string;
}> {
  try {
    const emailCheck = validateEmailFormat(email);
    if (!emailCheck.valid) {
      return {
        success: false,
        code: 'VALIDATION_FAILED',
        error: emailCheck.message
      };
    }

    const normalizedEmail = email.trim().toLowerCase();
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password: pass
    });

    if (error) {
      const sanitized = sanitizeAuthErrorMessage(error, 'INVALID_CREDENTIALS');
      return {
        success: false,
        code: sanitized.code,
        emailVerificationRequired: sanitized.code === 'EMAIL_VERIFICATION_REQUIRED',
        error: sanitized.message
      };
    }

    if (!data.user || !data.session || !data.session.access_token) {
      return {
        success: false,
        code: 'SESSION_ESTABLISHMENT_FAILED',
        error: 'Authentication succeeded but no active session was returned.'
      };
    }

    const sbUser = data.user;
    const profile: AuthUserProfile = {
      uid: sbUser.id,
      email: sbUser.email || normalizedEmail,
      fullName: sbUser.user_metadata?.full_name || 'Client',
      role: 'client', // Default placeholder; authoritative role is established by server
      phone: sbUser.user_metadata?.phone || '',
      organizationId: sbUser.user_metadata?.organization_id || '',
      status: 'active',
      emailVerified: Boolean(sbUser.confirmed_at || sbUser.email_confirmed_at)
    };

    return {
      success: true,
      user: profile,
      accessToken: data.session.access_token
    };
  } catch (err: any) {
    const sanitized = sanitizeAuthErrorMessage(err, 'AUTH_SERVICE_UNAVAILABLE');
    return {
      success: false,
      code: sanitized.code,
      error: sanitized.message
    };
  }
}

/**
 * Supabase MFA step for staff sign-in. After a password sign-in (AAL1), an account with an
 * enrolled, verified TOTP factor must complete a challenge to reach AAL2 before the server will
 * create a staff session. Uses the Supabase Auth MFA API only; no parallel authentication.
 */
export async function supabaseMfaStatus(): Promise<{ needsChallenge: boolean; factorId?: string }> {
  try {
    const { data, error } = await supabase.auth.mfa.getAuthenticatorAssuranceLevel();
    if (error || !data || data.currentLevel === 'aal2' || data.nextLevel !== 'aal2') return { needsChallenge: false };
    const factors = await supabase.auth.mfa.listFactors();
    const totp = factors.data?.totp?.find((factor: { status?: string }) => factor.status === 'verified');
    return totp ? { needsChallenge: true, factorId: totp.id } : { needsChallenge: false };
  } catch {
    return { needsChallenge: false };
  }
}

export async function verifySupabaseMfa(code: string): Promise<{ success: boolean; accessToken?: string; error?: string }> {
  if (!/^\d{6}$/.test(code)) return { success: false, error: 'Enter the 6-digit code from your authenticator app.' };
  const status = await supabaseMfaStatus();
  if (!status.factorId) return { success: false, error: 'No enrolled authenticator was found for this account.' };
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId: status.factorId, code });
  if (error) return { success: false, error: 'Invalid authenticator code.' };
  const { data } = await supabase.auth.getSession();
  return data.session?.access_token ? { success: true, accessToken: data.session.access_token } : { success: false, error: 'The verified session could not be read. Sign in again.' };
}

/**
 * Where Supabase sends a client after they confirm their email address.
 *
 * Must be a path without a fragment. In the implicit flow the provider appends
 * `#access_token=…&type=signup` to this URL. A redirect that already has a fragment
 * (the former `/#/stage_one_onboard`) produces `#/stage_one_onboard#access_token=…`,
 * which supabase-js parses as a key named `/stage_one_onboard#access_token`, so no
 * session is ever established. `/portal/login` is a client auth entry route: once the
 * session exists, AppContext routes the client to Stage 01 or the dashboard.
 * The URL must be in the Supabase project's redirect allow-list.
 */
export function clientEmailConfirmationRedirect(origin?: string): string {
  const base = (origin || (typeof window !== 'undefined' ? window.location.origin : '') || 'https://destriataxservices.com').replace(/\/+$/, '');
  return `${base}/portal/login`;
}

export interface RegistrationProfileMetadata {
  firstName?: string;
  middleName?: string;
  lastName?: string;
  preferredChannel?: string;
  timeZone?: string;
  referralSource?: string;
  clientClassification?: string;
  termsAccepted?: boolean;
  privacyAcknowledged?: boolean;
  section7216Acknowledged?: boolean;
  correlationId?: string;
}

export async function registerWithEmail(
  name: string,
  email: string,
  pass: string,
  phone?: string,
  companyName?: string,
  metadata?: RegistrationProfileMetadata
): Promise<{
  success: boolean;
  status?: 'SESSION_READY' | 'EMAIL_VERIFICATION_REQUIRED' | 'FAILED';
  emailVerificationRequired?: boolean;
  duplicateRegistration?: boolean;
  code?: ControlledAuthErrorCode;
  correlationId?: string;
  user?: AuthUserProfile;
  accessToken?: string;
  error?: string;
}> {
  const correlationId = metadata?.correlationId || createRegistrationCorrelationId();
  try {
    const emailCheck = validateEmailFormat(email);
    if (!emailCheck.valid) {
      return {
        success: false,
        status: 'FAILED',
        code: 'VALIDATION_FAILED',
        correlationId,
        error: emailCheck.message
      };
    }

    const pwCheck = validatePasswordStrength(pass);
    if (!pwCheck.valid) {
      return {
        success: false,
        status: 'FAILED',
        code: 'VALIDATION_FAILED',
        correlationId,
        error: pwCheck.message
      };
    }

    const normalizedEmail = email.trim().toLowerCase();
    const canonicalPhone = phone
      ? normalizePhoneToE164(phone, 'US') || phone.trim()
      : '';
    const consentTimestamp =
      metadata?.termsAccepted || metadata?.privacyAcknowledged || metadata?.section7216Acknowledged
        ? new Date().toISOString()
        : undefined;

    const { data, error } = await supabase.auth.signUp({
      email: normalizedEmail,
      password: pass,
      options: {
        emailRedirectTo: clientEmailConfirmationRedirect(),
        data: {
          full_name: name.trim(),
          first_name: metadata?.firstName?.trim() || undefined,
          middle_name: metadata?.middleName?.trim() || undefined,
          last_name: metadata?.lastName?.trim() || undefined,
          phone: canonicalPhone,
          company_name: companyName?.trim() || '',
          client_classification: metadata?.clientClassification || undefined,
          preferred_channel: metadata?.preferredChannel || undefined,
          time_zone: metadata?.timeZone || undefined,
          referral_source: metadata?.referralSource || undefined,
          terms_accepted: metadata?.termsAccepted ?? undefined,
          privacy_acknowledged: metadata?.privacyAcknowledged ?? undefined,
          section_7216_acknowledged: metadata?.section7216Acknowledged ?? undefined,
          consent_acknowledged_at: consentTimestamp,
          registration_correlation_id: correlationId,
          role: 'client' // New public registrations are strictly client
        }
      }
    });

    if (error) {
      const sanitized = sanitizeAuthErrorMessage(error, 'REGISTRATION_FAILED');
      const isDuplicate =
        error.message?.toLowerCase().includes('already') ||
        error.message?.toLowerCase().includes('exists') ||
        error.message?.toLowerCase().includes('duplicate');
      return {
        success: false,
        status: 'FAILED',
        code: sanitized.code,
        correlationId,
        duplicateRegistration: Boolean(isDuplicate),
        error: sanitized.message
      };
    }

    if (!data.user) {
      return {
        success: false,
        status: 'FAILED',
        code: 'REGISTRATION_FAILED',
        correlationId,
        error: 'Registration could not be completed. No account record was returned.'
      };
    }

    const sbUser = data.user;

    // Supabase obfuscates duplicate signups when email confirmation is enabled by returning
    // a user object with an empty identities array. Respond neutrally without disclosing account existence.
    if (Array.isArray(sbUser.identities) && sbUser.identities.length === 0) {
      return {
        success: false,
        status: 'FAILED',
        code: 'REGISTRATION_FAILED',
        correlationId,
        duplicateRegistration: true,
        error:
          'Unable to complete registration with the provided email address. If you already have an account, please sign in or reset your password.'
      };
    }

    const profile: AuthUserProfile = {
      uid: sbUser.id,
      email: sbUser.email || normalizedEmail,
      fullName: name.trim(),
      role: 'client',
      phone: canonicalPhone,
      organizationId: companyName ? `org_${sbUser.id}` : '',
      status: 'active',
      emailVerified: Boolean(sbUser.confirmed_at || sbUser.email_confirmed_at)
    };

    const accessToken = data.session?.access_token;

    if (!accessToken) {
      // CASE B: User created, but Supabase requires email confirmation before issuing a session
      return {
        success: true,
        status: 'EMAIL_VERIFICATION_REQUIRED',
        emailVerificationRequired: true,
        code: 'EMAIL_VERIFICATION_REQUIRED',
        correlationId,
        user: profile,
        accessToken: undefined
      };
    }

    // CASE A: Supabase returned an active session immediately
    return {
      success: true,
      status: 'SESSION_READY',
      emailVerificationRequired: false,
      correlationId,
      user: profile,
      accessToken
    };
  } catch (err: any) {
    const sanitized = sanitizeAuthErrorMessage(err, 'REGISTRATION_FAILED');
    return {
      success: false,
      status: 'FAILED',
      code: sanitized.code,
      correlationId,
      error: sanitized.message
    };
  }
}

export async function resendVerificationEmail(
  email: string
): Promise<{ success: boolean; message: string; error?: string }> {
  try {
    const emailCheck = validateEmailFormat(email);
    if (!emailCheck.valid) {
      return {
        success: false,
        message: '',
        error: emailCheck.message
      };
    }

    const normalizedEmail = email.trim().toLowerCase();

    const resendFn = (supabase.auth as any).resend;
    if (typeof resendFn !== 'function') {
      return { success: false, message: '', error: 'Verification email service is unavailable. Please try again later.' };
    }
    {
      const { error } = await resendFn.call(supabase.auth, {
        type: 'signup',
        email: normalizedEmail,
        options: {
          emailRedirectTo: clientEmailConfirmationRedirect()
        }
      });

      if (error) {
        const sanitized = sanitizeAuthErrorMessage(error, 'AUTH_SERVICE_UNAVAILABLE');
        return {
          success: false,
          message: '',
          error: sanitized.message
        };
      }
    }

    return {
      success: true,
      message: 'A verification email request has been accepted. Please check your inbox and spam folder.'
    };
  } catch (err: any) {
    const sanitized = sanitizeAuthErrorMessage(err, 'AUTH_SERVICE_UNAVAILABLE');
    return {
      success: false,
      message: '',
      error: sanitized.message
    };
  }
}

/** Ends this device's provider session in every case; resolves true only when the server confirmed revocation. */
export async function logout(): Promise<boolean> {
  return signOutProviderSession(supabase);
}

export const NEUTRAL_PASSWORD_RESET_MESSAGE =
  'If an account exists for this email address, password recovery instructions have been sent.';
export const NEUTRAL_RECOVERY_MESSAGE = NEUTRAL_PASSWORD_RESET_MESSAGE;

export async function requestPasswordReset(
  email: string,
  redirectTo?: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const emailValidation = validateEmailFormat(email);
    if (!emailValidation.valid) {
      return {
        success: false,
        error: emailValidation.message || 'Please enter a valid email address.'
      };
    }

    const normalizedEmail = email.trim().toLowerCase();
    const defaultOrigin = typeof window !== 'undefined' ? window.location.origin : 'https://destriataxservices.com';
    const redirectUrl = redirectTo || `${defaultOrigin}/#/client/reset-password`;

    // Dispatch Supabase password reset
    const { error } = await supabase.auth.resetPasswordForEmail(normalizedEmail, {
      redirectTo: redirectUrl
    });

    if (error) {
      const errMsg = (error.message || '').toLowerCase();
      // Configuration state is not account-specific, so reporting it cannot enable enumeration.
      if (errMsg.includes('supabase_not_configured')) {
        return { success: false, error: sanitizeAuthErrorMessage(error).message };
      }
      if (errMsg.includes('rate') || errMsg.includes('too many') || (error as any).status === 429) {
        return {
          success: false,
          error: 'Access temporarily restricted due to excessive requests. Please try again later.'
        };
      }
    }

    // Invariant: Always return neutral response to prevent account enumeration
    return {
      success: true,
      message: NEUTRAL_PASSWORD_RESET_MESSAGE
    };
  } catch (err: any) {
    const errStr = (err?.message || String(err)).toLowerCase();
    if (errStr.includes('supabase_not_configured')) {
      return { success: false, error: sanitizeAuthErrorMessage(err).message };
    }
    if (errStr.includes('rate') || errStr.includes('too many') || err?.status === 429) {
      return {
        success: false,
        error: 'Access temporarily restricted due to excessive requests. Please try again later.'
      };
    }
    return {
      success: true,
      message: NEUTRAL_PASSWORD_RESET_MESSAGE
    };
  }
}

export const NEUTRAL_ADMIN_RECOVERY_MESSAGE =
  'If an authorized administrator account exists for this email address, a password recovery request has been submitted to the authentication provider. Password recovery updates authentication credentials only and never grants or bypasses administrator role authorization or MFA.';

export const ADMIN_RECOVERY_PROVIDER_UNAVAILABLE_MESSAGE =
  'Unable to reach the authentication recovery service right now. No recovery email could be dispatched. Please try again later or contact Destria Security Administration.';

export const ADMIN_RECOVERY_COOLDOWN_MS = 60_000;
export const ADMIN_RECOVERY_WINDOW_MS = 15 * 60 * 1000;
export const ADMIN_RECOVERY_MAX_REQUESTS_PER_WINDOW = 3;

const adminRecoveryAttempts = new Map<string, number[]>();

/** Test hook: resets client-side administrator recovery throttle state between isolated tests. */
export function clearAdminRecoveryThrottle(): void {
  adminRecoveryAttempts.clear();
}

export type AdminRecoveryInternalStatus =
  | 'REQUEST_ACCEPTED'
  | 'PROVIDER_DISPATCH_ATTEMPTED'
  | 'PROVIDER_ACCEPTED'
  | 'PROVIDER_REJECTED'
  | 'RATE_LIMITED'
  | 'AUTH_PROVIDER_UNAVAILABLE'
  | 'DELIVERY_UNCONFIRMED';

export interface AdminRecoveryAuditSummary {
  eventType:
    | 'ADMIN_PASSWORD_RECOVERY_REQUESTED'
    | 'ADMIN_PASSWORD_RECOVERY_THROTTLED'
    | 'ADMIN_PASSWORD_RECOVERY_UNAVAILABLE';
  timestamp: string;
  redirectTarget: string;
  emailDomain: string;
  internalStatus?: AdminRecoveryInternalStatus;
}

export interface AdminPasswordRecoveryResult {
  success: boolean;
  message?: string;
  error?: string;
  code?: string;
  cooldownSeconds?: number;
  rateLimited?: boolean;
  providerUnavailable?: boolean;
  internalStatus?: AdminRecoveryInternalStatus;
  deliveryStatus?: 'DELIVERY_UNCONFIRMED' | 'NOT_DISPATCHED';
  auditEvent?: AdminRecoveryAuditSummary;
}

function classifyClientRecoveryProviderError(err: any): 'rate_limited' | 'provider_unavailable' | 'account_or_benign' {
  const status = typeof err?.status === 'number' ? err.status : 0;
  const raw = `${err?.code || ''} ${err?.message || String(err || '')}`.toLowerCase();

  if (
    status === 429 ||
    raw.includes('over_email_send_rate_limit') ||
    raw.includes('rate_limit') ||
    raw.includes('rate limit') ||
    raw.includes('too many') ||
    raw.includes('rate')
  ) {
    return 'rate_limited';
  }

  if (
    status >= 500 ||
    status === 401 ||
    status === 403 ||
    raw.includes('supabase_not_configured') ||
    raw.includes('supabase_config_missing') ||
    raw.includes('failed to fetch') ||
    raw.includes('fetch failed') ||
    raw.includes('load failed') ||
    raw.includes('networkerror') ||
    raw.includes('network error') ||
    raw.includes('err_name_not_resolved') ||
    raw.includes('enotfound') ||
    raw.includes('econnrefused') ||
    raw.includes('etimedout') ||
    raw.includes('smtp') ||
    raw.includes('error sending recovery email') ||
    raw.includes('error sending confirmation') ||
    raw.includes('mail server') ||
    raw.includes('email provider') ||
    raw.includes('redirect_to') ||
    raw.includes('redirect url') ||
    raw.includes('invalid api key') ||
    raw.includes('no api key')
  ) {
    return 'provider_unavailable';
  }

  return 'account_or_benign';
}

/**
 * Initiates an authorized Super Administrator password recovery request via TaxGuard's
 * server-side protected endpoint (when available) or Supabase Auth directly.
 * - Strictly targets https://destriataxservices.com/admin/reset-password (validated against allowlist).
 * - Enforces client-side resend cooldown and sliding-window throttling alongside server/Supabase limits.
 * - Preserves neutral anti-enumeration responses for unknown vs known accounts on a healthy provider.
 * - Surfaces account-independent provider/SMTP/DNS outages honestly instead of showing false confirmation.
 * - Never assigns privileges, never bypasses MFA, and never logs credentials or tokens.
 */
export async function requestAdminPasswordRecovery(
  email: string,
  options?: {
    redirectTo?: string;
    now?: number;
    authClient?: Pick<typeof supabase.auth, 'resetPasswordForEmail'>;
    fetchImpl?: typeof fetch;
    useServerEndpoint?: boolean;
  }
): Promise<AdminPasswordRecoveryResult> {
  const emailValidation = validateEmailFormat(email);
  if (!emailValidation.valid) {
    return {
      success: false,
      internalStatus: 'PROVIDER_REJECTED',
      deliveryStatus: 'NOT_DISPATCHED',
      error: emailValidation.message || 'Please enter a valid administrator email address.'
    };
  }

  let redirectUrl: string;
  try {
    redirectUrl = getAuthorizedAdminRecoveryRedirectUrl(options?.redirectTo);
  } catch (err: any) {
    return {
      success: false,
      internalStatus: 'PROVIDER_REJECTED',
      deliveryStatus: 'NOT_DISPATCHED',
      error: err?.message || 'Recovery redirect URL is not authorized.'
    };
  }

  const normalizedEmail = email.trim().toLowerCase();
  const emailDomain = normalizedEmail.split('@')[1] || 'unknown';
  const now = options?.now ?? Date.now();
  const recent = (adminRecoveryAttempts.get(normalizedEmail) || []).filter(
    (ts) => now - ts < ADMIN_RECOVERY_WINDOW_MS
  );

  const lastAttempt = recent.length > 0 ? recent[recent.length - 1] : 0;
  const elapsedSinceLast = now - lastAttempt;
  if (lastAttempt > 0 && elapsedSinceLast < ADMIN_RECOVERY_COOLDOWN_MS) {
    const remainingSec = Math.max(1, Math.ceil((ADMIN_RECOVERY_COOLDOWN_MS - elapsedSinceLast) / 1000));
    adminRecoveryAttempts.set(normalizedEmail, recent);
    return {
      success: false,
      rateLimited: true,
      internalStatus: 'RATE_LIMITED',
      deliveryStatus: 'NOT_DISPATCHED',
      cooldownSeconds: remainingSec,
      error: `Please wait ${remainingSec} seconds before requesting another recovery email.`,
      auditEvent: {
        eventType: 'ADMIN_PASSWORD_RECOVERY_THROTTLED',
        timestamp: new Date(now).toISOString(),
        redirectTarget: redirectUrl,
        emailDomain,
        internalStatus: 'RATE_LIMITED'
      }
    };
  }

  if (recent.length >= ADMIN_RECOVERY_MAX_REQUESTS_PER_WINDOW) {
    const oldest = recent[0];
    const remainingSec = Math.max(60, Math.ceil((ADMIN_RECOVERY_WINDOW_MS - (now - oldest)) / 1000));
    adminRecoveryAttempts.set(normalizedEmail, recent);
    return {
      success: false,
      rateLimited: true,
      internalStatus: 'RATE_LIMITED',
      deliveryStatus: 'NOT_DISPATCHED',
      cooldownSeconds: remainingSec,
      error: 'Too many recovery requests were submitted recently. Please wait before trying again or contact Destria Security Administration.',
      auditEvent: {
        eventType: 'ADMIN_PASSWORD_RECOVERY_THROTTLED',
        timestamp: new Date(now).toISOString(),
        redirectTarget: redirectUrl,
        emailDomain,
        internalStatus: 'RATE_LIMITED'
      }
    };
  }

  const auditEvent: AdminRecoveryAuditSummary = {
    eventType: 'ADMIN_PASSWORD_RECOVERY_REQUESTED',
    timestamp: new Date(now).toISOString(),
    redirectTarget: redirectUrl,
    emailDomain
  };

  // Prefer the server-side rate-limited /api/auth/admin-recovery-request endpoint when a
  // TaxGuard backend API is configured (not on static GitHub Pages without VITE_API_BASE_URL,
  // and not when an explicit authClient test double is provided without useServerEndpoint).
  const shouldAttemptServerEndpoint =
    options?.useServerEndpoint === true ||
    (!options?.authClient && typeof fetch === 'function');

  if (shouldAttemptServerEndpoint) {
    let endpoint: string | null = null;
    try {
      endpoint = apiEndpoint('/api/auth/admin-recovery-request');
    } catch {
      endpoint = null;
    }

    if (endpoint) {
      const fetchFn = options?.fetchImpl ?? fetch;
      try {
        const response = await fetchFn(endpoint, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          cache: 'no-store',
          credentials: 'omit',
          body: JSON.stringify({ email: normalizedEmail, redirectTo: redirectUrl })
        });

        if (response.status === 429) {
          const payload = await response.json().catch(() => ({}));
          const retrySec = Number(payload?.retryAfterSeconds) || Math.ceil(ADMIN_RECOVERY_COOLDOWN_MS / 1000);
          adminRecoveryAttempts.set(normalizedEmail, [...recent, now]);
          return {
            success: false,
            rateLimited: true,
            code: 'ADMIN_RECOVERY_RATE_LIMITED',
            internalStatus: 'RATE_LIMITED',
            deliveryStatus: 'NOT_DISPATCHED',
            cooldownSeconds: retrySec,
            error:
              typeof payload?.error === 'string' && payload.error
                ? payload.error
                : 'Recovery requests are temporarily rate-limited. Please wait before trying again.',
            auditEvent: {
              ...auditEvent,
              eventType: 'ADMIN_PASSWORD_RECOVERY_THROTTLED',
              internalStatus: 'RATE_LIMITED'
            }
          };
        }

        if (response.status === 503) {
          const payload = await response.json().catch(() => ({}));
          if (payload?.code === 'AUTH_PROVIDER_UNAVAILABLE') {
            return {
              success: false,
              providerUnavailable: true,
              code: 'AUTH_PROVIDER_UNAVAILABLE',
              internalStatus: 'AUTH_PROVIDER_UNAVAILABLE',
              deliveryStatus: 'NOT_DISPATCHED',
              error:
                typeof payload?.error === 'string' && payload.error
                  ? payload.error
                  : ADMIN_RECOVERY_PROVIDER_UNAVAILABLE_MESSAGE,
              auditEvent: {
                ...auditEvent,
                eventType: 'ADMIN_PASSWORD_RECOVERY_UNAVAILABLE',
                internalStatus: 'AUTH_PROVIDER_UNAVAILABLE'
              }
            };
          }
        }

        if (response.ok) {
          const payload = await response.json().catch(() => ({}));
          if (payload?.accepted === true) {
            adminRecoveryAttempts.set(normalizedEmail, [...recent, now]);
            return {
              success: true,
              // The public accepted=true response is intentionally neutral: the server
              // may have suppressed dispatch for an unknown or throttled account.
              // Never promote this acknowledgement to provider acceptance.
              internalStatus: 'REQUEST_ACCEPTED',
              deliveryStatus: 'DELIVERY_UNCONFIRMED',
              message: NEUTRAL_ADMIN_RECOVERY_MESSAGE,
              cooldownSeconds: Number(payload?.cooldownSeconds) || Math.ceil(ADMIN_RECOVERY_COOLDOWN_MS / 1000),
              auditEvent: {
                ...auditEvent,
                internalStatus: 'REQUEST_ACCEPTED'
              }
            };
          }
        }
        // On static hosts or unmounted backend (404/405/403-CORS), fall back to Supabase Auth directly
        // so recovery can proceed if the browser Supabase client is properly configured.
      } catch {
        // Network unreachable for backend API; fall back to Supabase Auth provider directly.
      }
    }
  }

  const authClient = options?.authClient ?? supabase.auth;

  try {
    const { error } = await authClient.resetPasswordForEmail(normalizedEmail, {
      redirectTo: redirectUrl
    });

    if (error) {
      const errMsg = (error.message || '').toLowerCase();
      if (errMsg.includes('supabase_not_configured')) {
        return {
          success: false,
          providerUnavailable: true,
          code: 'AUTH_PROVIDER_UNAVAILABLE',
          internalStatus: 'AUTH_PROVIDER_UNAVAILABLE',
          deliveryStatus: 'NOT_DISPATCHED',
          error: sanitizeAuthErrorMessage(error).message,
          auditEvent: {
            ...auditEvent,
            eventType: 'ADMIN_PASSWORD_RECOVERY_UNAVAILABLE',
            internalStatus: 'AUTH_PROVIDER_UNAVAILABLE'
          }
        };
      }
      const classified = classifyClientRecoveryProviderError(error);
      if (classified === 'rate_limited') {
        adminRecoveryAttempts.set(normalizedEmail, [...recent, now]);
        return {
          success: false,
          rateLimited: true,
          code: 'ADMIN_RECOVERY_RATE_LIMITED',
          internalStatus: 'RATE_LIMITED',
          deliveryStatus: 'NOT_DISPATCHED',
          cooldownSeconds: Math.ceil(ADMIN_RECOVERY_COOLDOWN_MS / 1000),
          error: 'Recovery requests are temporarily rate-limited. Please wait a moment before trying again.',
          auditEvent: {
            ...auditEvent,
            eventType: 'ADMIN_PASSWORD_RECOVERY_THROTTLED',
            internalStatus: 'RATE_LIMITED'
          }
        };
      }
      if (classified === 'provider_unavailable') {
        return {
          success: false,
          providerUnavailable: true,
          code: 'AUTH_PROVIDER_UNAVAILABLE',
          internalStatus: 'AUTH_PROVIDER_UNAVAILABLE',
          deliveryStatus: 'NOT_DISPATCHED',
          error: ADMIN_RECOVERY_PROVIDER_UNAVAILABLE_MESSAGE,
          auditEvent: {
            ...auditEvent,
            eventType: 'ADMIN_PASSWORD_RECOVERY_UNAVAILABLE',
            internalStatus: 'AUTH_PROVIDER_UNAVAILABLE'
          }
        };
      }
      // Account-specific non-match: preserve neutral response so callers cannot enumerate accounts.
      adminRecoveryAttempts.set(normalizedEmail, [...recent, now]);
      return {
        success: true,
        internalStatus: 'PROVIDER_REJECTED',
        deliveryStatus: 'DELIVERY_UNCONFIRMED',
        message: NEUTRAL_ADMIN_RECOVERY_MESSAGE,
        cooldownSeconds: Math.ceil(ADMIN_RECOVERY_COOLDOWN_MS / 1000),
        auditEvent: {
          ...auditEvent,
          internalStatus: 'PROVIDER_REJECTED'
        }
      };
    }

    adminRecoveryAttempts.set(normalizedEmail, [...recent, now]);
    return {
      success: true,
      internalStatus: 'PROVIDER_ACCEPTED',
      deliveryStatus: 'DELIVERY_UNCONFIRMED',
      message: NEUTRAL_ADMIN_RECOVERY_MESSAGE,
      cooldownSeconds: Math.ceil(ADMIN_RECOVERY_COOLDOWN_MS / 1000),
      auditEvent: {
        ...auditEvent,
        internalStatus: 'PROVIDER_ACCEPTED'
      }
    };
  } catch (err: any) {
    const errStr = (err?.message || String(err)).toLowerCase();
    if (errStr.includes('supabase_not_configured')) {
      return {
        success: false,
        providerUnavailable: true,
        code: 'AUTH_PROVIDER_UNAVAILABLE',
        internalStatus: 'AUTH_PROVIDER_UNAVAILABLE',
        deliveryStatus: 'NOT_DISPATCHED',
        error: sanitizeAuthErrorMessage(err).message,
        auditEvent: {
          ...auditEvent,
          eventType: 'ADMIN_PASSWORD_RECOVERY_UNAVAILABLE',
          internalStatus: 'AUTH_PROVIDER_UNAVAILABLE'
        }
      };
    }
    const classified = classifyClientRecoveryProviderError(err);
    if (classified === 'rate_limited') {
      adminRecoveryAttempts.set(normalizedEmail, [...recent, now]);
      return {
        success: false,
        rateLimited: true,
        code: 'ADMIN_RECOVERY_RATE_LIMITED',
        internalStatus: 'RATE_LIMITED',
        deliveryStatus: 'NOT_DISPATCHED',
        cooldownSeconds: Math.ceil(ADMIN_RECOVERY_COOLDOWN_MS / 1000),
        error: 'Recovery requests are temporarily rate-limited. Please wait a moment before trying again.',
        auditEvent: {
          ...auditEvent,
          eventType: 'ADMIN_PASSWORD_RECOVERY_THROTTLED',
          internalStatus: 'RATE_LIMITED'
        }
      };
    }
    if (classified === 'provider_unavailable') {
      return {
        success: false,
        providerUnavailable: true,
        code: 'AUTH_PROVIDER_UNAVAILABLE',
        internalStatus: 'AUTH_PROVIDER_UNAVAILABLE',
        deliveryStatus: 'NOT_DISPATCHED',
        error: ADMIN_RECOVERY_PROVIDER_UNAVAILABLE_MESSAGE,
        auditEvent: {
          ...auditEvent,
          eventType: 'ADMIN_PASSWORD_RECOVERY_UNAVAILABLE',
          internalStatus: 'AUTH_PROVIDER_UNAVAILABLE'
        }
      };
    }

    // Account-enumeration invariant: never reveal account existence on account-specific errors.
    adminRecoveryAttempts.set(normalizedEmail, [...recent, now]);
    return {
      success: true,
      internalStatus: 'PROVIDER_REJECTED',
      deliveryStatus: 'DELIVERY_UNCONFIRMED',
      message: NEUTRAL_ADMIN_RECOVERY_MESSAGE,
      cooldownSeconds: Math.ceil(ADMIN_RECOVERY_COOLDOWN_MS / 1000),
      auditEvent: {
        ...auditEvent,
        internalStatus: 'PROVIDER_REJECTED'
      }
    };
  }
}

export async function completePasswordReset(
  newPass: string
): Promise<{ success: boolean; message?: string; error?: string }> {
  try {
    const check = validatePasswordStrength(newPass);
    if (!check.valid) {
      return { success: false, error: check.message || check.errors[0] };
    }

    const { error } = await supabase.auth.updateUser({
      password: newPass
    });

    if (error) {
      return {
        success: false,
        error: 'Password update could not be completed. The recovery link is invalid or has expired.'
      };
    }

    return {
      success: true,
      message: 'Password successfully updated. You may now log in with your new password.'
    };
  } catch (err: any) {
    return {
      success: false,
      error: 'Password reset could not be completed. Please try requesting a new link.'
    };
  }
}

export async function checkRecoverySession(): Promise<{
  isValid: boolean;
  email?: string;
  isExpired?: boolean;
  error?: string;
}> {
  try {
    if (typeof window !== 'undefined' && window.location) {
      const hash = window.location.hash || '';
      const search = window.location.search || '';
      const fullQuery = `${hash}&${search}`;
      if (
        fullQuery.includes('error=access_denied') ||
        fullQuery.includes('otp_expired') ||
        fullQuery.includes('expired')
      ) {
        const descMatch = fullQuery.match(/error_description=([^&]+)/);
        const description = descMatch
          ? decodeURIComponent(descMatch[1].replace(/\+/g, ' '))
          : 'Email link is invalid or has expired.';
        return {
          isValid: false,
          isExpired: true,
          error: description
        };
      }
    }

    const { data, error } = await supabase.auth.getSession();
    if (error || !data?.session?.user) {
      return {
        isValid: false,
        error: 'No active recovery session found.'
      };
    }

    return {
      isValid: true,
      email: data.session.user.email
    };
  } catch (err: any) {
    return {
      isValid: false,
      error: err?.message || 'Failed to verify recovery session.'
    };
  }
}

export async function getSupabaseAccessToken(): Promise<string | null> {
  try {
    const { data, error } = await supabase.auth.getSession();
    if (error || !data?.session) {
      return null;
    }

    const session = data.session;
    const expiresAtMs = session.expires_at ? session.expires_at * 1000 : 0;

    // Refresh token if expired or expiring within 60 seconds
    if (expiresAtMs > 0 && expiresAtMs <= Date.now() + 60_000) {
      const refreshFn = (supabase.auth as any).refreshSession;
      if (typeof refreshFn === 'function') {
        const { data: refreshed, error: refreshError } = await refreshFn.call(supabase.auth);
        if (!refreshError && refreshed?.session?.access_token) {
          return refreshed.session.access_token;
        }
        return null;
      }
    }

    return session.access_token || null;
  } catch {
    return null;
  }
}
