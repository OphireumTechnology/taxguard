import { expect, it } from 'vitest';
import { clientEmailConfirmationRedirect } from '../supabase/auth';
import { resolveApiBaseUrl } from '../config/apiEndpoint';
import { resolveSupabaseBrowserConfig } from '../supabase/config';

it('uses a fragment-free client confirmation destination on the canonical site and loopback', () => {
  const callback = clientEmailConfirmationRedirect();
  expect(callback).toBe('https://destriataxservices.com/portal/login');
  expect(new URL(callback + '#access_token=synthetic&type=signup').hash).toBe('#access_token=synthetic&type=signup');
  expect(clientEmailConfirmationRedirect('http://127.0.0.1:3000/')).toBe('http://127.0.0.1:3000/portal/login');
});

it('requires an explicit API origin on the production static site', () => {
  expect(() => resolveApiBaseUrl(undefined, true, true, 'https://destriataxservices.com')).toThrow(/API is not configured/);
  expect(resolveApiBaseUrl('https://api.example.test/', true, false)).toBe('https://api.example.test');
});

it('accepts the public browser key and rejects server-only key forms', () => {
  const url = 'https://example.test';
  expect(resolveSupabaseBrowserConfig(url, 'sb_publishable_synthetic').configured).toBe(true);
  for (const key of ['sb_secret_synthetic', 'test.' + Buffer.from('{"role":"service_role"}').toString('base64url') + '.test']) {
    expect(resolveSupabaseBrowserConfig(url, key)).toMatchObject({
      configured: false,
      issues: ['SECRET_KEY_IN_BROWSER'],
    });
  }
});
