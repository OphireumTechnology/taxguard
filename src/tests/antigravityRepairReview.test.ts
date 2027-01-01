import http from 'node:http';
import express from 'express';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { findSensitive } from '../server/ai/sensitiveContent';
import { MAX_PASSWORD_LENGTH } from '../server/security/authSecurity';
import { createStaffAccessRouter } from '../server/routes/staffAccess.routes';
import { createAuthRouter as createLocalExperimentalAuthRouter } from '../server/routes/localExperimentalAuth.routes';
import { validatePasswordStrength } from '../server/routes/clientRegistration.routes';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';

const TENANT = 'tenant_destria_default';
const LONG = `Aa1!${'x'.repeat(MAX_PASSWORD_LENGTH)}`;
let db: DbClient, server: http.Server, base = '', admin = '';

const post = async (path: string, body: unknown, token = '') => {
  const res = await fetch(base + path, { method: 'POST', body: JSON.stringify(body),
    headers: { 'content-type': 'application/json', ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  return { status: res.status, body: await res.json().catch(() => null) as any };
};

/** A database that must not be reached: a too long password is refused before any lookup or hashing. */
const untouched = () => { const calls: string[] = []; const refuse = async (sql?: unknown) => { calls.push(String(sql)); throw new Error('reached the database'); };
  return { calls, db: { query: refuse, withTransaction: refuse } as unknown as DbClient }; };

async function call(router: express.Router, path: string, body: unknown) {
  const app = express(); app.use(express.json({ limit: '1mb' })); app.use(router);
  const s = app.listen(0, '127.0.0.1'); await new Promise<void>(r => s.once('listening', r));
  try {
    const res = await fetch(`http://127.0.0.1:${(s.address() as { port: number }).port}${path}`, { method: 'POST',
      headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(5000) });
    return { status: res.status, body: await res.json() as any };
  } finally { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); }
}

beforeAll(async () => {
  db = await createPgAdapter({ databaseUrl: '', pgliteDir: 'memory://' });
  await ensureSchema(db); await seedDatabase(db);
  server = createTaxGuardApp(db).listen(0, '127.0.0.1');
  await new Promise<void>(r => server.once('listening', r));
  base = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  admin = (await post('/api/auth/login', { email: 'admin@destriatax.com', password: 'DemoAdminPassword123!' })).body.token;
}, 60_000);
afterAll(async () => { await new Promise<void>(r => server.close(() => r())); await db.close(); });

describe('review of the Antigravity repairs', () => {
  it('does not take a record number for a bank account, and still finds a bank account beside one', () => {
    // This record number passes the international account check by chance: about one in 540 does.
    let id = ''; const shape = /\b[a-z]{2}\d{2}/;
    const mod = (v: string) => { const t = v.replace(/-/g, '').toUpperCase(); let r = 0;
      for (const c of t.slice(4) + t.slice(0, 4)) { const n = parseInt(c, 36); r = (r * (n > 9 ? 100 : 10) + n) % 97; } return r; };
    for (let i = 0; i < 2_000_000 && !id; i++) { const u = randomUUID(); if (shape.test(u.slice(0, 4)) && mod(u) === 1) id = u; }
    expect(id).not.toBe('');
    expect(findSensitive({ caseId: id })).toBeNull();
    expect(findSensitive(`case ${id}, account gb29-nwbk-6016-1331-9268-19`)).toBe('BANK_ACCOUNT');
  });

  it('refuses a too long password with a clear answer before the database or the hashing is reached', async () => {
    expect(validatePasswordStrength(LONG)).toMatch(/at most 1024/i);
    for (const [make, path, body] of [
      [createStaffAccessRouter, '/staff-access/invitations/accept', { token: 't', password: LONG }],
      [createLocalExperimentalAuthRouter, '/password-recovery/complete', { token: 't', newPassword: LONG }],
    ] as const) {
      const none = untouched();
      const res = await call(make(none.db as never), path, body);
      expect([path, res.status, res.body.code]).toEqual([path, 400, 'PASSWORD_TOO_LONG']);
      expect(none.calls).toEqual([]);
    }
  });

  it('answers an amount that is not money as wrong input, not as a server error', async () => {
    const res = await post('/api/billing/clients/CLIENT-1001/invoices/inv_none/payments', { amount: 'twelve', method: 'CHECK' }, admin);
    expect([res.status, res.body.code]).toEqual([400, 'INVALID_MONETARY_AMOUNT']);
  });

  it('accepts every conversation status the page sends', async () => {
    await db.query(`INSERT INTO taxguard_comm_threads (thread_id, tenant_id, client_id, subject, category) VALUES ('thr_review', $1, 'CLIENT-1001', 'Question', 'GENERAL')`, [TENANT]);
    for (const status of ['RESOLVED', 'ACTIVE', 'ARCHIVED']) {
      expect((await post('/api/communications/clients/CLIENT-1001/threads/thr_review/status', { status }, admin)).status, status).toBe(200);
      expect((await db.query<{ status: string }>(`SELECT status FROM taxguard_comm_threads WHERE thread_id = 'thr_review'`)).rows[0].status).toBe(status);
    }
  });

  it('caps a large page of jobs at 100 as before instead of refusing it', async () => {
    const res = await fetch(`${base}/api/jobs?limit=500`, { headers: { authorization: `Bearer ${admin}` } });
    expect(res.status).toBe(200);
  });

  it('returns one saved case to every simultaneous request and never another practice', async () => {
    const repo = new LiveWorkflowRepository(db);
    const all = await Promise.all(Array.from({ length: 6 }, () => repo.getOrCreateCase(TENANT, 'CLIENT-1001', 2031)));
    expect(new Set(all.map(c => c.caseId)).size).toBe(1);
    const rows = await db.query<{ n: string }>(`SELECT count(*)::text n FROM taxguard_workflow_cases WHERE tenant_id = $1 AND client_id = 'CLIENT-1001' AND tax_year = 2031`, [TENANT]);
    expect(rows.rows[0].n).toBe('1');
    const before = await db.query<{ n: string }>(`SELECT count(*)::text n FROM taxguard_workflow_cases`);
    await expect(repo.getOrCreateCase('tenant_other', 'CLIENT-1001', 2032)).rejects.toBeTruthy();
    expect((await db.query<{ n: string }>(`SELECT count(*)::text n FROM taxguard_workflow_cases`)).rows[0].n).toBe(before.rows[0].n);
  });
});
