/** Administrator password recovery: what counts as a recovery, how long it lasts, and what is said when the outcome is unknown. */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { parseAdminRecoveryCallback } from '../config/authRecoveryPolicy';
import { clearAdminRecoveryThrottle, requestAdminPasswordRecovery } from '../supabase/auth';
import {
  recoveryWindowEnd, resolveAdminRecoverySession, submitAdminPasswordReset, type AdminRecoveryAuthClient
} from '../components/auth/admin-portal/AdminPasswordResetPage';

const PASSWORD = 'Destria-Strong!Admin#2026';
const MARKER = 'taxguard_admin_recovery_verified';
const page = (search = '') => parseAdminRecoveryCallback({ pathname: '/admin/reset-password', hash: '', search });
const signedIn = { data: { session: { access_token: 'ordinary-session' } }, error: null };
const user = { data: { user: { id: 'admin-1' } }, error: null };
function client(overrides: Partial<AdminRecoveryAuthClient> = {}): AdminRecoveryAuthClient {
  return {
    onAuthStateChange: () => ({ data: { subscription: { unsubscribe: () => {} } } }),
    getSession: vi.fn(async () => signedIn), getUser: vi.fn(async () => user),
    updateUser: vi.fn(async () => ({ error: null })), signOut: vi.fn(async () => ({ error: null })), ...overrides
  };
}

describe('administrator recovery hardening', () => {
  const stored = new Map<string, string>();
  beforeEach(() => {
    stored.clear(); clearAdminRecoveryThrottle();
    vi.stubGlobal('window', { location: { origin: 'http://localhost:5173', hostname: 'localhost' }, sessionStorage: {
      getItem: (k: string) => stored.get(k) ?? null, setItem: (k: string, v: string) => { stored.set(k, v); }, removeItem: (k: string) => { stored.delete(k); }
    } });
  });
  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });

  it('an ordinary session with an invented code in the address is not a recovery', async () => {
    const exchangeCodeForSession = vi.fn(async () => ({ data: { session: null }, error: { message: 'invalid flow state' } }));
    expect(await resolveAdminRecoverySession(client({ exchangeCodeForSession }), page('?code=invented'))).toBe('invalid');
    expect(exchangeCodeForSession).toHaveBeenCalledWith('invented');
    expect(await resolveAdminRecoverySession(client(), page('?code=invented'))).toBe('invalid');
    expect(stored.has(MARKER)).toBe(false);
  });

  it('reloading the page does not extend the fifteen minutes', async () => {
    vi.useFakeTimers({ now: 1_800_000_000_000 });
    const auth = client({ exchangeCodeForSession: vi.fn(async () => signedIn) });
    expect(await resolveAdminRecoverySession(auth, page('?code=real'))).toBe('ready');
    const end = recoveryWindowEnd();
    expect(end).toBe(1_800_000_000_000 + 15 * 60_000);
    vi.advanceTimersByTime(10 * 60_000);
    expect(await resolveAdminRecoverySession(auth, page())).toBe('ready');
    expect(recoveryWindowEnd()).toBe(end);
    vi.advanceTimersByTime(5 * 60_000);
    expect(await resolveAdminRecoverySession(auth, page())).toBe('invalid');
  });

  it.each([
    ['thrown', async () => { throw new TypeError('Failed to fetch'); }],
    ['returned, as the sign-in library does', async () => ({ error: { name: 'AuthRetryableFetchError', message: 'Failed to fetch', status: 0 } })]
  ])('a lost connection while saving (%s) ends the recovery and says that the outcome is unknown', async (_how, updateUser) => {
    const auth = client({ updateUser: vi.fn(updateUser) });
    const result = await submitAdminPasswordReset(auth, PASSWORD, PASSWORD);
    expect(result).toMatchObject({ success: false, sessionExpired: true });
    expect(result.error).toMatch(/could not be confirmed/i);
    expect(auth.signOut).toHaveBeenCalled();
  });

  it('does not claim that the session ended when the server did not confirm it', async () => {
    const signOut = vi.fn(async (options?: { scope?: string }) => ({ error: options?.scope === 'local' ? null : { message: 'offline' } }));
    const result = await submitAdminPasswordReset(client({ signOut }), PASSWORD, PASSWORD);
    expect(result.success).toBe(true);
    expect(result.message).not.toMatch(/has been terminated/i);
    expect(result.message).toMatch(/not confirm/i);
    expect(signOut).toHaveBeenLastCalledWith({ scope: 'local' });
  });

  const request = (fetchImpl: unknown, authClient: { resetPasswordForEmail: ReturnType<typeof vi.fn> }) => requestAdminPasswordRecovery('synthetic.admin@destria-test.invalid', {
    redirectTo: 'https://destriataxservices.com/admin/reset-password', useServerEndpoint: true, fetchImpl: fetchImpl as typeof fetch, authClient: authClient as never
  });
  it.each([
    ['the answer is lost', vi.fn(async () => { throw new TypeError('Failed to fetch'); })],
    ['the server fails', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({}) }))],
    ['the answer cannot be read', vi.fn(async () => ({ ok: true, status: 200, json: async () => { throw new Error('not json'); } }))]
  ])('sends no second request past the server when %s', async (_name, fetchImpl) => {
    const direct = { resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })) };
    const result = await request(fetchImpl, direct);
    expect(direct.resetPasswordForEmail).not.toHaveBeenCalled();
    expect(result).toMatchObject({ success: false, providerUnavailable: true, deliveryStatus: 'DELIVERY_UNCONFIRMED' });
    expect(result.error).not.toMatch(/no recovery email/i);
  });

  it('still uses the sign-in service directly where no TaxGuard server answers the address', async () => {
    const direct = { resetPasswordForEmail: vi.fn(async () => ({ data: {}, error: null })) };
    expect((await request(vi.fn(async () => ({ ok: false, status: 405, json: async () => ({}) })), direct)).success).toBe(true);
    expect(direct.resetPasswordForEmail).toHaveBeenCalledTimes(1);
  });

  it('does not take every error text with the letters "rate" for a request limit', async () => {
    const direct = { resetPasswordForEmail: vi.fn(async () => ({ data: null, error: { message: 'Unable to generate link: service unavailable', status: 503 } })) };
    const result = await request(vi.fn(async () => ({ ok: false, status: 404, json: async () => ({}) })), direct);
    expect(result.rateLimited).toBeUndefined();
    expect(result.providerUnavailable).toBe(true);
  });
});
