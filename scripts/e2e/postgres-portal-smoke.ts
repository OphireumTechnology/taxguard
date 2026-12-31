import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createServer, type AddressInfo } from 'node:net';
import { once } from 'node:events';
import express from 'express';
import EmbeddedPostgres from 'embedded-postgres';
import { chromium } from '@playwright/test';
import { createPgAdapter } from '../../src/server/db/postgres';
import { ensureSchema } from '../../src/server/db/schema';
import { seedDatabase } from '../../src/server/db/seed';
import { createTaxGuardApp } from '../../src/server/postgresApp';

if (process.env.NODE_ENV === 'production' || process.env.DATABASE_URL || process.env.SUPABASE_URL) {
  throw new Error('Isolated local test only');
}
const probe = createServer().listen(0, '127.0.0.1');
await once(probe, 'listening');
const { port } = probe.address() as AddressInfo;
await new Promise<void>(resolve => probe.close(() => resolve()));
const databaseDir = await mkdtemp(join(tmpdir(), 'taxguard-portal-'));
const password = randomBytes(24).toString('hex');
const pg = new EmbeddedPostgres({ databaseDir, port, user: 'postgres', password,
  persistent: true, onLog: () => {}, postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories='] });
try {
  await pg.initialise();
  await pg.start();
  const db = await createPgAdapter({ databaseUrl: `postgres://postgres:${password}@127.0.0.1:${port}/postgres?sslmode=disable` });
  try {
    await ensureSchema(db);
    await seedDatabase(db);
    const readiness = await db.query('SELECT * FROM taxguard_schema_readiness()');
    assert.deepEqual(readiness.rows[0], { authority_table_count: 22, rpc_count: 4, ready: true });
    console.log('PostgreSQL authority tables and RPC signatures passed');
    const app = createTaxGuardApp(db);
    app.use(express.static('dist'));
    const server = app.listen(0, '127.0.0.1');
    await once(server, 'listening');
    try {
      const browser = await chromium.launch(process.env.E2E_CHROMIUM_PATH
        ? { executablePath: process.env.E2E_CHROMIUM_PATH } : { channel: 'msedge' });
      try {
        const page = await browser.newPage();
        await page.route('**/*', route => new URL(route.request().url()).hostname === '127.0.0.1'
          ? route.continue() : route.abort());
        await page.goto('http://127.0.0.1:' + (server.address() as AddressInfo).port);
        await page.locator('#root').getByRole('heading').first().waitFor({ timeout: 15000 });
        for (const [name, password] of [['client', 'DemoClientPassword123!'], ['staff', 'DemoStaffPassword123!'],
          ['reviewer', 'DemoReviewerPassword123!'], ['admin', 'DemoAdminPassword123!']]) {
          const result = await page.evaluate(async ({ name, password }) => {
            const login = await fetch('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' },
              body: JSON.stringify({ email: name + '@destriatax.com', password }) });
            const headers = { Authorization: 'Bearer ' + (await login.json()).token };
            const queue = await fetch('/api/stage-one/queue', { headers });
            const view = await fetch('/api/stage-one/' + (name === 'client' ? 'me' : 'clients/CLIENT-1001'), { headers });
            return [login.status, queue.status, view.status, (await view.json()).status];
          }, { name, password });
          assert.deepEqual(result, [200, name === 'client' ? 403 : 200, 200, 'APPROVED']);
          console.log(name, 'portal API passed');
        }
      } finally { await browser.close(); }
    } finally { server.close(); }
  } finally { await db.close(); }
} finally {
  await pg.stop();
  await rm(databaseDir, { recursive: true, force: true });
}
