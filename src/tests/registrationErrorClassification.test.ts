import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AuthApiError, AuthRetryableFetchError } from '@supabase/auth-js';

// Master Development 17.0: a failed public registration must report its actual cause as a controlled code,
// never the upstream message. Errors are built with the real supabase-js classes so the shapes match production.
const auth = vi.hoisted(() => ({ signUp: vi.fn(), resend: vi.fn() }));
vi.mock('../supabase/config', async importOriginal => {
  const actual = await importOriginal<typeof import('../supabase/config')>();
  return { ...actual, supabase: { auth } };
});

import { registerWithEmail, sanitizeAuthErrorMessage } from '../supabase/auth';

const EMAIL = 'synthetic.registrant@example.test';
const PASSWORD = 'Synthetic-Passw0rd!2026';

async function registerFailingWith(error: unknown) {
  auth.signUp.mockResolvedValueOnce({ data: { user: null, session: null }, error });
  return registerWithEmail('Synthetic Registrant', EMAIL, PASSWORD);
}

describe('registration failure classification', () => {
  beforeEach(() => { auth.signUp.mockReset(); });

  it.each([
    ['the project mail sender only delivers to team addresses', new AuthApiError(`Email address "${EMAIL}" cannot be used as it is not authorized`, 400, 'email_address_not_authorized'), 'EMAIL_DELIVERY_UNAVAILABLE'],
    ['the SMTP provider fails', new AuthApiError('Error sending confirmation email', 500, 'unexpected_failure'), 'EMAIL_DELIVERY_UNAVAILABLE'],
    ['sign-ups are disabled', new AuthApiError('Signups not allowed for this instance', 422, 'signup_disabled'), 'REGISTRATION_DISABLED'],
    ['the email provider is disabled', new AuthApiError('Email signups are disabled', 422, 'email_provider_disabled'), 'REGISTRATION_DISABLED'],
    ['the auth user store fails', new AuthApiError('Database error saving new user', 500, 'unexpected_failure'), 'ACCOUNT_STORE_FAILED'],
    ['Supabase cannot be reached', new AuthRetryableFetchError('Failed to fetch', 0), 'AUTH_SERVICE_UNAVAILABLE'],
    ['the email send rate limit is hit', new AuthApiError('email rate limit exceeded', 429, 'over_email_send_rate_limit'), 'AUTH_SERVICE_UNAVAILABLE'],
    ['the server rejects the password', new AuthApiError('Password is known to be weak and easy to guess', 422, 'weak_password'), 'VALIDATION_FAILED'],
    ['the server rejects the email address', new AuthApiError(`Email address "${EMAIL}" is invalid`, 400, 'email_address_invalid'), 'VALIDATION_FAILED'],
  ])('reports a distinct code when %s', async (_cause, error, expected) => {
    const result = await registerFailingWith(error);
    expect(result).toMatchObject({ success: false, status: 'FAILED', code: expected });
    // The upstream message, which can carry the address, is never passed through.
    expect(result.error).not.toContain(EMAIL);
    expect(result.error).not.toMatch(/database error|smtp|unexpected_failure/i);
  });

  it('keeps an existing account as a duplicate registration without confirming that it exists', async () => {
    const result = await registerFailingWith(new AuthApiError('User already registered', 422, 'user_already_exists'));
    expect(result).toMatchObject({ success: false, code: 'REGISTRATION_FAILED', duplicateRegistration: true });
    expect(result.error).toMatch(/sign in or reset your password/);
  });

  it('still falls back to REGISTRATION_FAILED for an unrecognised error', async () => {
    const result = await registerFailingWith(new AuthApiError('Something unexpected', 500, 'unexpected_failure'));
    expect(result).toMatchObject({ success: false, code: 'REGISTRATION_FAILED' });
    expect(result.error).not.toContain('Something unexpected');
  });

  it('does not change the classification of sign-in errors that carry no Supabase code', () => {
    expect(sanitizeAuthErrorMessage(new Error('Invalid login credentials')).code).toBe('INVALID_CREDENTIALS');
    expect(sanitizeAuthErrorMessage(new Error('Email not confirmed')).code).toBe('EMAIL_VERIFICATION_REQUIRED');
    expect(sanitizeAuthErrorMessage(new Error('SUPABASE_NOT_CONFIGURED')).code).toBe('AUTH_NOT_CONFIGURED');
  });
});
