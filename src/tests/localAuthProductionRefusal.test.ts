import { afterEach, describe, expect, it } from 'vitest';
import { isLocalAuthAuthorized } from '../server/middleware/auth';

// MR35: local (non-Supabase) sign-in can never be authorized in a production process.
const saved = { NODE_ENV: process.env.NODE_ENV, TAXGUARD_ALLOW_LOCAL_AUTH: process.env.TAXGUARD_ALLOW_LOCAL_AUTH };
afterEach(() => { for (const [k, v] of Object.entries(saved)) { if (v === undefined) delete process.env[k]; else process.env[k] = v; } });

describe('local sign-in authorization', () => {
  it.each(['true', 'false', undefined])('is refused in production with TAXGUARD_ALLOW_LOCAL_AUTH=%s', value => {
    process.env.NODE_ENV = 'production';
    if (value === undefined) delete process.env.TAXGUARD_ALLOW_LOCAL_AUTH; else process.env.TAXGUARD_ALLOW_LOCAL_AUTH = value;
    expect(isLocalAuthAuthorized()).toBe(false);
  });
  it('stays available in development unless switched off', () => {
    process.env.NODE_ENV = 'development'; delete process.env.TAXGUARD_ALLOW_LOCAL_AUTH;
    expect(isLocalAuthAuthorized()).toBe(true);
    process.env.TAXGUARD_ALLOW_LOCAL_AUTH = 'false';
    expect(isLocalAuthAuthorized()).toBe(false);
  });
});
