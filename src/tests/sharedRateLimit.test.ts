import { describe, expect, it } from 'vitest';
import express from 'express';
import {
  MemoryRateLimitStore, RATE_LIMIT_POLICIES, RpcRateLimitStore, SharedRateLimiter, createRateLimiterFromEnv, rateLimit,
  type RateLimitStore,
} from '../server/security/sharedRateLimit';

const SECRET = 's'.repeat(40);
const failing: RateLimitStore = { hit: async () => { throw new Error('RATE_LIMIT_STORE_UNAVAILABLE'); } };

describe('shared rate limiter', () => {
  it('admits exactly the limit per window, then reports when to retry', async () => {
    let now = 1_000_000_000_000;
    const limiter = new SharedRateLimiter({ store: new MemoryRateLimitStore(100, () => now), keySecret: SECRET });
    const results = [];
    for (let i = 0; i < 10; i++) results.push(await limiter.check('auth.register.ip', { ip: '198.51.100.7' }));
    expect(results.filter(r => r.allowed)).toHaveLength(8);
    expect(results[9]).toMatchObject({ allowed: false, remaining: 0 });
    expect(results[9].retryAfterSeconds).toBeGreaterThan(0);
    expect((await limiter.check('auth.register.ip', { ip: '198.51.100.8' })).allowed).toBe(true);
    now += 60_000;
    expect((await limiter.check('auth.register.ip', { ip: '198.51.100.7' })).allowed).toBe(true);
  });

  it('keys are keyed hashes that never contain the raw value and differ by policy and secret', () => {
    const a = new SharedRateLimiter({ store: new MemoryRateLimitStore(), keySecret: SECRET });
    const b = new SharedRateLimiter({ store: new MemoryRateLimitStore(), keySecret: 't'.repeat(40) });
    const k = a.keyHash('auth.login.account', { account: 'Synthetic.Person@example.test' });
    expect(k).toMatch(/^[0-9a-f]{64}$/);
    expect(k).toBe(a.keyHash('auth.login.account', { account: ' synthetic.person@example.test ' }));
    expect(k).not.toBe(b.keyHash('auth.login.account', { account: 'synthetic.person@example.test' }));
    expect(k).not.toBe(a.keyHash('auth.recovery.account', { account: 'synthetic.person@example.test' }));
    expect(a.keyHash('api.user.endpoint', { user: 'u1', endpoint: '/a' })).not.toBe(a.keyHash('api.user.endpoint', { user: 'u1', endpoint: '/b' }));
  });

  it('refuses to run without a strong key secret or with a malformed policy', () => {
    expect(() => new SharedRateLimiter({ store: new MemoryRateLimitStore(), keySecret: 'short' })).toThrow('RATE_LIMIT_KEY_SECRET_REQUIRED');
    expect(() => new SharedRateLimiter({ store: new MemoryRateLimitStore(), keySecret: SECRET, policies: { 'Bad Name': { limit: 1, windowSeconds: 1, by: ['ip'], onStoreFailure: 'local' } } })).toThrow('RATE_LIMIT_POLICY_INVALID');
    expect(() => new SharedRateLimiter({ store: new MemoryRateLimitStore(), keySecret: SECRET, policies: { 'x.y': { limit: 0, windowSeconds: 1, by: ['ip'], onStoreFailure: 'local' } } })).toThrow('RATE_LIMIT_POLICY_INVALID');
  });

  it('when the shared store is down, recovery and registration refuse while login counts locally', async () => {
    const seen: string[] = [];
    const limiter = new SharedRateLimiter({ store: failing, keySecret: SECRET, onStoreFailure: (p, code) => seen.push(`${p}:${code}`) });
    expect(await limiter.check('auth.recovery.account', { account: 'a@example.test' })).toMatchObject({ allowed: false, unavailable: true });
    expect(await limiter.check('auth.register.ip', { ip: '203.0.113.1' })).toMatchObject({ allowed: false, unavailable: true });
    const login = [];
    for (let i = 0; i < 31; i++) login.push((await limiter.check('auth.login.ip', { ip: '203.0.113.1' })).allowed);
    expect(login.filter(Boolean)).toHaveLength(30);
    expect(seen[0]).toBe('auth.recovery.account:RATE_LIMIT_STORE_UNAVAILABLE');
    expect(seen.join(' ')).not.toContain('a@example.test');
  });

  it('checkAll counts every policy and reports the first refusal', async () => {
    const limiter = new SharedRateLimiter({ store: new MemoryRateLimitStore(), keySecret: SECRET });
    let last;
    for (let i = 0; i < 4; i++) last = await limiter.checkAll(['auth.recovery.ip', 'auth.recovery.account'], { ip: '203.0.113.9', account: 'b@example.test' });
    expect(last).toMatchObject({ allowed: false, policy: 'auth.recovery.account' });
    // A new account from the same IP still counts against the IP policy (5 per window).
    expect((await limiter.checkAll(['auth.recovery.ip', 'auth.recovery.account'], { ip: '203.0.113.9', account: 'c@example.test' })).allowed).toBe(true);
    expect(await limiter.checkAll(['auth.recovery.ip', 'auth.recovery.account'], { ip: '203.0.113.9', account: 'd@example.test' })).toMatchObject({ allowed: false, policy: 'auth.recovery.ip' });
  });

  it('memory store refuses new keys when full instead of evicting live counts', async () => {
    const store = new MemoryRateLimitStore(2, () => 0);
    expect((await store.hit('p.a', '1'.repeat(64), 5, 60)).allowed).toBe(true);
    expect((await store.hit('p.a', '2'.repeat(64), 5, 60)).allowed).toBe(true);
    expect((await store.hit('p.a', '3'.repeat(64), 5, 60)).allowed).toBe(false);
  });

  it('RPC store passes only the policy, hash and limits, and treats an error as unavailable', async () => {
    const calls: unknown[] = [];
    const ok = new RpcRateLimitStore({ rpc: async (name, args) => { calls.push([name, args]); return { data: [{ allowed: true, remaining: 4, retry_after_seconds: 0 }], error: null }; } });
    expect(await ok.hit('auth.recovery.ip', 'a'.repeat(64), 5, 900)).toEqual({ allowed: true, remaining: 4, retryAfterSeconds: 0 });
    expect(calls).toEqual([['taxguard_rate_limit_hit', { p_policy: 'auth.recovery.ip', p_key_hash: 'a'.repeat(64), p_limit: 5, p_window_seconds: 900 }]]);
    const bad = new RpcRateLimitStore({ rpc: async () => ({ data: null, error: { message: 'permission denied' } }) });
    await expect(bad.hit('auth.recovery.ip', 'a'.repeat(64), 5, 900)).rejects.toThrow('RATE_LIMIT_STORE_UNAVAILABLE');
    const odd = new RpcRateLimitStore({ rpc: async () => ({ data: [{}], error: null }) });
    await expect(odd.hit('auth.recovery.ip', 'a'.repeat(64), 5, 900)).rejects.toThrow('RATE_LIMIT_STORE_MALFORMED');
  });

  it('environment: shared mode needs a secret and a store; otherwise per-process', () => {
    expect(() => createRateLimiterFromEnv({ TAXGUARD_RATE_LIMIT_STORE: 'database' }, () => failing)).toThrow('RATE_LIMIT_KEY_SECRET_REQUIRED');
    expect(() => createRateLimiterFromEnv({ TAXGUARD_RATE_LIMIT_STORE: 'database', TAXGUARD_RATE_LIMIT_KEY_SECRET: SECRET })).toThrow('RATE_LIMIT_DATABASE_STORE_UNAVAILABLE');
    expect(createRateLimiterFromEnv({ TAXGUARD_RATE_LIMIT_STORE: 'database', TAXGUARD_RATE_LIMIT_KEY_SECRET: SECRET }, () => failing).shared).toBe(true);
    expect(createRateLimiterFromEnv({}).shared).toBe(false);
  });

  it('middleware answers 429 with Retry-After, and 503 when a refuse policy store is down', async () => {
    const app = express();
    const limiter = new SharedRateLimiter({ store: new MemoryRateLimitStore(), keySecret: SECRET, policies: { 't.one': { limit: 1, windowSeconds: 60, by: ['ip'], onStoreFailure: 'local' } } });
    const down = new SharedRateLimiter({ store: failing, keySecret: SECRET });
    app.get('/a', rateLimit(limiter, ['t.one'], req => ({ ip: req.ip })), (_req, res) => res.json({ ok: true }));
    app.get('/b', rateLimit(down, ['auth.recovery.ip'], req => ({ ip: req.ip })), (_req, res) => res.json({ ok: true }));
    const server = app.listen(0); const port = (server.address() as { port: number }).port;
    try {
      expect((await fetch(`http://127.0.0.1:${port}/a`)).status).toBe(200);
      const r = await fetch(`http://127.0.0.1:${port}/a`);
      expect(r.status).toBe(429);
      expect(Number(r.headers.get('retry-after'))).toBeGreaterThan(0);
      expect(await r.json()).toMatchObject({ code: 'RATE_LIMITED' });
      const u = await fetch(`http://127.0.0.1:${port}/b`);
      expect(u.status).toBe(503);
      expect(await u.json()).toMatchObject({ code: 'RATE_LIMIT_UNAVAILABLE' });
    } finally { server.close(); }
  });

  it('every built-in policy is valid', () => {
    expect(() => new SharedRateLimiter({ store: new MemoryRateLimitStore(), keySecret: SECRET, policies: RATE_LIMIT_POLICIES })).not.toThrow();
    expect(RATE_LIMIT_POLICIES['auth.recovery.account'].onStoreFailure).toBe('refuse');
  });
});

describe('shared limit on the public and staff routes', () => {
  it('a second server instance sharing the store refuses once the shared count is reached, before any store work', async () => {
    const { createPublicContactRouter } = await import('../server/routes/contact-intake.routes');
    const { createStaffAccessRouter } = await import('../server/routes/staff-access.routes');
    const { StaffAccessRateLimit } = await import('../server/staffAccessRateLimit');
    const store = new MemoryRateLimitStore();
    const policies = { 'public.contact.ip': { limit: 2, windowSeconds: 600, by: ['ip'] as const, onStoreFailure: 'local' as const } };
    let reached = 0;
    const instance = () => {
      const app = express();
      app.use('/contact', createPublicContactRouter({ store: () => { reached++; throw new Error('synthetic store'); }, tenantId: () => 'tenant-rl',
        limiter: new StaffAccessRateLimit(1000, 60_000), sharedLimiter: new SharedRateLimiter({ store, keySecret: SECRET, policies: policies as never }) }));
      app.use('/staff', createStaffAccessRouter({ client: () => ({}) as never, tenantId: () => 'tenant-rl', limiter: new StaffAccessRateLimit(1000, 60_000),
        sharedLimiter: new SharedRateLimiter({ store: failing, keySecret: SECRET }) }));
      const server = app.listen(0); return { server, url: `http://127.0.0.1:${(server.address() as { port: number }).port}` };
    };
    const a = instance(), b = instance();
    try {
      const post = (base: string) => fetch(`${base}/contact`, { method: 'POST', headers: { 'content-type': 'application/json', 'idempotency-key': `k-${Math.random()}` }, body: '{}' });
      await post(a.url); await post(b.url);
      const third = await post(a.url);
      expect(third.status).toBe(429);
      expect(await third.json()).toEqual({ code: 'CONTACT_RATE_LIMITED' });
      expect(reached).toBeLessThanOrEqual(2);
      const staff = await fetch(`${b.url}/staff/anything`);
      expect(staff.status).toBe(503);
      expect(await staff.json()).toEqual({ code: 'RATE_LIMIT_UNAVAILABLE' });
    } finally { a.server.close(); b.server.close(); }
  });

  it('production refuses to start with a shared store and no key secret', async () => {
    const { assertSharedRateLimitConfig } = await import('../server/security/sharedRateLimitDefault');
    expect(() => assertSharedRateLimitConfig({ TAXGUARD_RATE_LIMIT_STORE: 'database' })).toThrow('RATE_LIMIT_KEY_SECRET_REQUIRED');
    expect(() => assertSharedRateLimitConfig({ TAXGUARD_RATE_LIMIT_STORE: 'redis' })).toThrow('RATE_LIMIT_STORE_UNKNOWN');
    expect(() => assertSharedRateLimitConfig({})).not.toThrow();
    expect(() => assertSharedRateLimitConfig({ TAXGUARD_RATE_LIMIT_STORE: 'database', TAXGUARD_RATE_LIMIT_KEY_SECRET: SECRET })).not.toThrow();
  });
});
