import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { assertLocalDevelopmentDatabase } from '../server/db/developmentDatabaseGuard';
import { ensureSchema } from '../server/db/schema';
import { seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { generateSessionToken } from '../server/security/authSecurity';

describe('the development server never touches a hosted database', () => {
  it.each([
    ['production', { NODE_ENV: 'production', DATABASE_URL: 'postgres://u@127.0.0.1/x' }],
    ['a hosted address', { DATABASE_URL: 'postgres://u@db.example.test/x' }],
    ['a host override', { DATABASE_URL: 'postgres://u@127.0.0.1/x?host=db.example.test' }],
    ['a hostaddr override', { DATABASE_URL: 'postgres://u@localhost/x?hostaddr=192.0.2.1' }],
    ['an unreadable address', { DATABASE_URL: 'not a url' }],
  ])('refuses %s', (_name, env) => {
    expect(() => assertLocalDevelopmentDatabase(env as NodeJS.ProcessEnv)).toThrow();
  });
  it.each(['', 'postgres://u@127.0.0.1:5433/x', 'postgresql://u@localhost/x', 'postgres://u@[::1]/x'])('accepts %j', (url) => {
    expect(() => assertLocalDevelopmentDatabase({ DATABASE_URL: url } as NodeJS.ProcessEnv)).not.toThrow();
  });
});

describe('production refusals', () => {
  let db: DbClient;
  let server: Server;
  let base = '';
  beforeAll(async () => {
    db = await createPgAdapter({ pgliteDir: 'memory://' });
    await ensureSchema(db);
    await seedDatabase(db);
    server = createTaxGuardApp(db).listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    base = `http://127.0.0.1:${(server.address() as AddressInfo).port}/api/auth`;
  });
  afterEach(() => vi.unstubAllEnvs());
  afterAll(async () => { server.closeAllConnections(); await new Promise<void>((r) => server.close(() => r())); await db.close(); });

  it('creates no tables and no demonstration accounts', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    await expect(ensureSchema({ ...db, engine: 'pg' } as DbClient)).rejects.toMatchObject({ code: 'PRODUCTION_SCHEMA_CHANGE_REFUSED' });
    await expect(seedDatabase(db)).rejects.toMatchObject({ code: 'PRODUCTION_SEED_REFUSED' });
  });
  it('offers neither password sign-in without a second factor nor unverified registration', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    for (const path of ['login', 'register']) {
      const r = await fetch(`${base}/${path}`, { method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'synthetic@example.test', password: 'Synthetic-Only-33!' }) });
      expect([r.status, (await r.json()).code]).toEqual([410, 'SUPABASE_AUTH_REQUIRED']);
    }
  });
  it('does not invent a session signing secret', () => {
    vi.stubEnv('NODE_ENV', 'production'); vi.stubEnv('SESSION_SIGNING_SECRET', ''); vi.stubEnv('JWT_SECRET', '');
    expect(() => generateSessionToken()).toThrow(/SESSION_SIGNING_SECRET/);
  });
});
