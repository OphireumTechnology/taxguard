import { describe, it, expect, vi, beforeEach } from 'vitest';
// The real supabase-js URL parser used by detectSessionInUrl (implicit flow).
import { parseParametersFromURL } from '@supabase/auth-js/dist/main/lib/helpers';

const auth = vi.hoisted(() => ({ signUp: vi.fn(), resend: vi.fn() }));
vi.mock('../supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../supabase/config')>();
  return { ...actual, supabase: { auth } };
});

import { clientEmailConfirmationRedirect, registerWithEmail, resendVerificationEmail } from '../supabase/auth';
import { classifySupabaseBrowserKey, resolveSupabaseBrowserConfig } from '../supabase/config';
import { newSecureIdempotencyKey, bookkeepingService } from '../services/bookkeepingService';

const TOKENS = 'access_token=SYNTHETIC_AT&refresh_token=SYNTHETIC_RT&expires_in=3600&token_type=bearer&type=signup';
const jwt = (payload: object) =>
  ['eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9', Buffer.from(JSON.stringify(payload)).toString('base64url'), 'synthetic-signature'].join('.');

describe('email confirmation redirect', () => {
  beforeEach(() => {
    auth.signUp.mockReset();
    auth.resend.mockReset();
  });

  it('is a fragment-free client auth entry path', () => {
    const url = clientEmailConfirmationRedirect('https://destriataxservices.com/');
    expect(url).toBe('https://destriataxservices.com/portal/login');
    expect(new URL(url).hash).toBe('');
  });

  it('lets supabase-js read the confirmation tokens the provider appends', () => {
    const landed = `${clientEmailConfirmationRedirect('https://destriataxservices.com')}#${TOKENS}`;
    expect(parseParametersFromURL(landed)).toMatchObject({ access_token: 'SYNTHETIC_AT', type: 'signup' });
  });

  it('documents why the former hash redirect never produced a session', () => {
    const former = `https://destriataxservices.com/#/stage_one_onboard#${TOKENS}`;
    expect(parseParametersFromURL(former).access_token).toBeUndefined();
  });

  it('is sent by signUp and by the verification resend', async () => {
    auth.signUp.mockResolvedValue({ data: { user: { id: 'u1', email: 'synthetic@example.test', identities: [{}] }, session: null }, error: null });
    auth.resend.mockResolvedValue({ error: null });
    await registerWithEmail('Synthetic Client', 'synthetic@example.test', 'Synthetic-Passw0rd!');
    await resendVerificationEmail('synthetic@example.test');
    const sent = [auth.signUp.mock.calls[0][0].options.emailRedirectTo, auth.resend.mock.calls[0][0].options.emailRedirectTo];
    for (const url of sent) {
      expect(url).toMatch(/\/portal\/login$/);
      expect(url).not.toContain('#');
    }
  });
});

describe('browser Supabase key compatibility', () => {
  const url = 'https://synthetic-project.supabase.co';

  it('accepts both public key formats', () => {
    expect(classifySupabaseBrowserKey('sb_publishable_SyntheticKey123')).toBe('publishable');
    expect(classifySupabaseBrowserKey(jwt({ role: 'anon', ref: 'synthetic' }))).toBe('legacy_anon');
    expect(resolveSupabaseBrowserConfig(url, 'sb_publishable_SyntheticKey123').configured).toBe(true);
    expect(resolveSupabaseBrowserConfig(url, jwt({ role: 'anon' })).configured).toBe(true);
  });

  it('fails closed on a server-only key without echoing it', () => {
    for (const key of ['sb_secret_SyntheticKey123', jwt({ role: 'service_role' })]) {
      expect(classifySupabaseBrowserKey(key)).toBe('secret');
      const config = resolveSupabaseBrowserConfig(url, key);
      expect(config.configured).toBe(false);
      expect(config.issues).toContain('SECRET_KEY_IN_BROWSER');
      expect(JSON.stringify(config.issues)).not.toContain(key);
    }
  });

  it('does not reject an unrecognized key format', () => {
    expect(classifySupabaseBrowserKey('not-a-jwt')).toBe('unrecognized');
    expect(resolveSupabaseBrowserConfig(url, 'not-a-jwt').issues).not.toContain('SECRET_KEY_IN_BROWSER');
  });
});

describe('bookkeeping idempotency keys', () => {
  const SERVER_KEY = /^[A-Za-z0-9_.:-]{8,128}$/; // bookkeeping.routes.ts and ledgerDispatch.routes.ts
  const V4 = /^ui-[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

  it('is synchronous, unique and accepted by the server', () => {
    const keys = Array.from({ length: 500 }, () => bookkeepingService.newIdempotencyKey());
    expect(typeof keys[0]).toBe('string');
    expect(new Set(keys).size).toBe(keys.length);
    for (const k of keys) expect(k).toMatch(SERVER_KEY);
  });

  it('builds a v4 UUID from getRandomValues when randomUUID is absent', () => {
    const getRandomValues = vi.fn((a: Uint8Array) => globalThis.crypto.getRandomValues(a));
    const key = newSecureIdempotencyKey({ getRandomValues } as unknown as Crypto);
    expect(getRandomValues).toHaveBeenCalledTimes(1);
    expect(key).toMatch(V4);
    expect(key).toMatch(SERVER_KEY);
  });

  it('never falls back to time or Math.random', () => {
    const random = vi.spyOn(Math, 'random');
    expect(() => newSecureIdempotencyKey(null as unknown as Crypto)).toThrow(/secure random source/);
    expect(() => newSecureIdempotencyKey({} as Crypto)).toThrow(/secure random source/);
    expect(random).not.toHaveBeenCalled();
    random.mockRestore();
  });
});
