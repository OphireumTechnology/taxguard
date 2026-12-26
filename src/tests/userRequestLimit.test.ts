// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { MemoryRateLimitStore, RATE_LIMIT_POLICIES, SharedRateLimiter } from '../server/security/sharedRateLimit';
import { resetUserRequestLimit, userRequestWait } from '../server/security/userRequestLimit';

const session = vi.hoisted(() => ({ user: { id: 'u1', role: 'client', email: 'a@example.test' } as Record<string, unknown> | null }));
vi.mock('../server/supabase', async original => ({ ...await original<object>(), isSupabaseServerConfigured: () => true }));
vi.mock('../server/supabase-db', async original => ({ ...await original<object>(), SupabaseDurableSessions: class { async verify() { if (!session.user) throw new Error('SESSION_INVALID'); return session.user; } } }));

const { limit } = RATE_LIMIT_POLICIES['api.user'];
beforeEach(() => { vi.stubEnv('NODE_ENV', 'production'); resetUserRequestLimit(new MemoryRateLimitStore(100, () => 1_000)); session.user = { id: 'u1', role: 'client' }; });
afterEach(() => { vi.unstubAllEnvs(); resetUserRequestLimit(); });

const call = async () => {
  const { authenticateToken } = await import('../server/auth');
  const headers: Record<string, string> = {}; let status = 200, body: any, passed = false;
  const res = { setHeader: (n: string, v: string) => { headers[n] = v; }, status: (c: number) => { status = c; return res; }, json: (b: unknown) => { body = b; return res; } };
  await authenticateToken({ headers: { authorization: 'Bearer synthetic-session' }, method: 'GET', originalUrl: '/api/portal/x' } as never, res as never, () => { passed = true; });
  return { status, body, headers, passed };
};

describe('requests of one signed-in person in production', () => {
  it('are refused with a waiting time once the limit is reached, for that person only', async () => {
    for (let i = 0; i < limit; i++) expect(await userRequestWait('u1')).toBe(0);
    expect(await call()).toMatchObject({ status: 429, passed: false, body: { code: 'RATE_LIMITED' }, headers: { 'Retry-After': '59' } });
    session.user = { id: 'u2', role: 'client' };
    expect(await call()).toMatchObject({ status: 200, passed: true });
  });
  it('never counts a token that was not verified, so invented tokens cannot fill the table', async () => {
    const hit = vi.spyOn(MemoryRateLimitStore.prototype, 'hit');
    session.user = null;
    expect(await call()).toMatchObject({ status: 401, passed: false });
    expect(hit).not.toHaveBeenCalled();
    hit.mockRestore();
  });
  it('are not limited in development', async () => {
    vi.stubEnv('NODE_ENV', 'test');
    for (let i = 0; i <= limit; i++) expect(await userRequestWait('u1')).toBe(0);
  });
  it('R20: shares one count across multiple server instances when a shared limiter is configured', async () => {
    const sharedStore = new MemoryRateLimitStore(100, () => 1_000);
    const keySecret = 's'.repeat(32);
    const instanceA = new SharedRateLimiter({ store: sharedStore, keySecret });
    const instanceB = new SharedRateLimiter({ store: sharedStore, keySecret });
    const half = Math.floor(limit / 2);

    resetUserRequestLimit(new MemoryRateLimitStore(100, () => 1_000), instanceA);
    for (let i = 0; i < half; i++) expect(await userRequestWait('u-shared')).toBe(0);

    // Instance B sees the hits already recorded by Instance A against the same shared store.
    resetUserRequestLimit(new MemoryRateLimitStore(100, () => 1_000), instanceB);
    for (let i = half; i < limit; i++) expect(await userRequestWait('u-shared')).toBe(0);

    expect(await userRequestWait('u-shared')).toBe(59);
    // Distinct user stays unaffected.
    expect(await userRequestWait('u-other')).toBe(0);
  });
  it('R20: falls back to local bounded counting if the shared store fails (onStoreFailure=local)', async () => {
    const failingStore = { hit: async () => { throw new Error('DB_DOWN'); } };
    const fallback = new MemoryRateLimitStore(100, () => 1_000);
    const limiter = new SharedRateLimiter({ store: failingStore, keySecret: 's'.repeat(32), fallback });
    resetUserRequestLimit(new MemoryRateLimitStore(100, () => 1_000), limiter);
    expect(await userRequestWait('u-fallback')).toBe(0);
  });
});
