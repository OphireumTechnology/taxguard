import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { createProfileAmendmentDurableRouter } from '../server/routes/profile-amendment-durable.routes';
import { planCutover } from '../server/routeCutover';

// HTTP -> durable profile-amendments router -> proposal 20270101090000 on real disposable PostgreSQL.
// Verifies tenant isolation, maker-checker enforcement, idempotency, immutability, sequential versioning,
// and non-destructive effective overlay. Synthetic data only.
const T = 'tenantProfAmend', T2 = 'tenantOtherPA', C = 'PA1001', C2 = 'PA1002';
const users: Record<string, { id: string; role: string; tenantId: string; status: string; clientId?: string }> = {
  'pa-client': { id: 'pa-client', role: 'client', tenantId: T, status: 'active', clientId: C },
  'pa-other-client': { id: 'pa-other-client', role: 'client', tenantId: T, status: 'active', clientId: C2 },
  'pa-prep': { id: 'pa-prep', role: 'accountant', tenantId: T, status: 'active' },
  'pa-rev': { id: 'pa-rev', role: 'reviewer', tenantId: T, status: 'active' },
  'pa-mgr': { id: 'pa-mgr', role: 'practice_manager', tenantId: T, status: 'active' },
  'pa-foreign': { id: 'pa-foreign', role: 'reviewer', tenantId: T2, status: 'active' },
};

let db: TestDatabase;
let server: Server;
let origin = '';
let currentUser: (typeof users)[string] | null = null;

const as = (uid: string) => { currentUser = users[uid]; };
const call = (method: 'GET' | 'POST', path: string, body?: unknown, headers?: Record<string, string>) =>
  fetch(origin + '/pa' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(headers ?? {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).then(async r => ({ status: r.status, body: (await r.json()) as any }));

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`
    INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic PA'), ('${T2}', 'Other PA');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES
      ('${T}', '${C}', 'pa-client', 'Synthetic PA Client'),
      ('${T}', '${C2}', 'pa-other-client', 'Other PA Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES
      ('${T}', 'pa-client', 'client', 'active', '${C}'),
      ('${T}', 'pa-other-client', 'client', 'active', '${C2}'),
      ('${T}', 'pa-prep', 'accountant', 'active', NULL),
      ('${T}', 'pa-rev', 'reviewer', 'active', NULL),
      ('${T}', 'pa-mgr', 'practice_manager', 'active', NULL),
      ('${T2}', 'pa-foreign', 'reviewer', 'active', NULL);
  `);
  const app = express();
  app.use(express.json());
  app.use('/pa', createProfileAmendmentDurableRouter({
    client: () => pgRpc(db.pool),
    authenticate: (req: any, _res, next) => { req.user = currentUser; next(); },
  }));
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}, 240_000);

afterAll(async () => {
  server?.closeAllConnections();
  await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
  await db?.stop();
});

describe('durable profile amendments (proposal 20270101090000)', () => {
  let amendId = '';

  it('creates an amendment idempotently, rejects conflicts, and isolates clients and tenants', async () => {
    as('pa-client');
    const first = await call('POST', '/amendments', {
      fieldName: 'legalName',
      previousValue: 'Synthetic PA Client',
      proposedValue: 'Synthetic PA Holdings LLC',
      reason: 'State entity conversion effective 2027-01-01',
      supportingDocIds: ['doc-cert-1'],
    }, { 'idempotency-key': 'pa-req-key-0001' });
    expect(first.status, JSON.stringify(first.body)).toBe(201);
    expect(first.body.replayed).toBe(false);
    expect(first.body.amendment.status).toBe('PENDING');
    amendId = first.body.amendment.amendmentId;

    // Exact replay returns same amendment with replayed=true
    const replay = await call('POST', '/amendments', {
      fieldName: 'legalName',
      proposedValue: 'Synthetic PA Holdings LLC',
      reason: 'State entity conversion effective 2027-01-01',
    }, { 'idempotency-key': 'pa-req-key-0001' });
    expect(replay.status).toBe(201);
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.amendment.amendmentId).toBe(amendId);

    // Same key with different payload fails with 409
    const conflict = await call('POST', '/amendments', {
      fieldName: 'legalName',
      proposedValue: 'Tampered Name LLC',
      reason: 'State entity conversion effective 2027-01-01',
    }, { 'idempotency-key': 'pa-req-key-0001' });
    expect(conflict.status).toBe(409);

    // Client cannot review its own amendment; cross-tenant & other client denied
    const selfReview = await call('POST', `/amendments/${amendId}/review`, { disposition: 'APPROVED' });
    expect(selfReview.status).toBe(403);

    as('pa-other-client');
    expect((await call('GET', `/amendments?clientId=${C}`)).body).toEqual([]);

    as('pa-foreign');
    expect((await call('POST', `/amendments/${amendId}/review`, { disposition: 'APPROVED' })).status).toBe(404);
  });

  it('enforces maker-checker, final immutability, sequential versioning, and non-destructive overlay', async () => {
    // Manager creates an amendment and tries to self-approve -> blocked in SQL
    as('pa-mgr');
    const mgrReq = await call('POST', '/amendments', {
      clientId: C,
      fieldName: 'dbaName',
      proposedValue: 'Synthetic DBA',
      reason: 'Verified DBA filing certificate received',
    }, { 'idempotency-key': 'pa-req-key-0002' });
    expect(mgrReq.status, JSON.stringify(mgrReq.body)).toBe(201);
    const mgrAmendId = mgrReq.body.amendment.amendmentId;
    const selfApprove = await call('POST', `/amendments/${mgrAmendId}/review`, { disposition: 'APPROVED' });
    expect(selfApprove.status).toBe(409);
    expect(selfApprove.body.code).toBe('PROFILE_MAKER_CHECKER_VIOLATION');

    // Accountant cannot approve (reviewer/manager/admin required)
    as('pa-prep');
    expect((await call('POST', `/amendments/${amendId}/review`, { disposition: 'APPROVED' })).status).toBe(403);

    // Practice manager approves client's legalName amendment -> version 1
    as('pa-mgr');
    const approved = await call('POST', `/amendments/${amendId}/review`, {
      disposition: 'APPROVED',
      notes: 'Verified against synthetic certificate',
    });
    expect(approved.status, JSON.stringify(approved.body)).toBe(200);
    expect(approved.body.amendment.status).toBe('APPROVED');
    expect(approved.body.amendment.resultingVersion).toBe(1);

    // Already-decided amendment cannot be altered
    const twice = await call('POST', `/amendments/${amendId}/review`, { disposition: 'REJECTED' });
    expect(twice.status).toBe(409);

    // Effective overlay shows approved field without mutating original taxguard_clients row
    as('pa-client');
    const eff = await call('GET', '/authoritative');
    expect(eff.status).toBe(200);
    expect(eff.body.version).toBe(1);
    expect(eff.body.amendedFields.legalName).toBe('Synthetic PA Holdings LLC');
    const orig = (await db.pool.query('SELECT name FROM taxguard_clients WHERE tenant_id=$1 AND client_id=$2', [T, C])).rows[0];
    expect(orig.name).toBe('Synthetic PA Client');

    // Direct SQL DELETE / TRUNCATE blocked by immutability trigger
    await expect(db.pool.query('DELETE FROM public.taxguard_profile_amendments WHERE tenant_id=$1', [T])).rejects.toThrow(/PROFILE_AMENDMENT_IMMUTABLE/);
    await expect(db.pool.query('TRUNCATE public.taxguard_profile_amendments')).rejects.toThrow(/PROFILE_AMENDMENT_IMMUTABLE/);
  });

  it('keeps approved state across router restarts, stays gated in production cutover, and rolls back cleanly', async () => {
    // 1. Cutover gate stays fail-closed until both proposals are owner-approved.
    const refused = planCutover('profile-amendments');
    expect(refused.eligible).toEqual([]);
    expect(refused.refused.find(r => r.key === 'profile-amendments')).toMatchObject({
      reason: 'PROPOSAL_NOT_APPROVED',
      missingProposals: ['20261012250000', '20270101090000'],
    });
    const eligible = planCutover('profile-amendments', ['20261012250000', '20270101090000']);
    expect(eligible.eligible.map(r => r.key)).toEqual(['profile-amendments']);

    // 2. Restart router on fresh Express instance connected to the same PostgreSQL database.
    const restartedApp = express();
    restartedApp.use(express.json());
    restartedApp.use('/pa', createProfileAmendmentDurableRouter({
      client: () => pgRpc(db.pool),
      authenticate: (req: any, _res, next) => { req.user = users['pa-client']; next(); },
    }));
    const restartedServer = createServer(restartedApp);
    await new Promise<void>(resolve => restartedServer.listen(0, '127.0.0.1', resolve));
    const restartedOrigin = 'http://127.0.0.1:' + (restartedServer.address() as AddressInfo).port;
    try {
      const res = await fetch(restartedOrigin + '/pa/authoritative');
      const body = (await res.json()) as any;
      expect(res.status).toBe(200);
      expect(body.version).toBe(1);
      expect(body.amendedFields.legalName).toBe('Synthetic PA Holdings LLC');
    } finally {
      restartedServer.closeAllConnections();
      await new Promise<void>(resolve => restartedServer.close(() => resolve()));
    }

    // 3. Official generated rollback refuses destructively dropping a table with recorded amendments.
    const rollbackSql = readFileSync('docs/proposed-migrations/rollback/20270101090000_taxguard_profile_amendments.rollback.sql', 'utf8');
    const client = await db.pool.connect();
    try {
      await client.query('BEGIN');
      await expect(client.query(rollbackSql)).rejects.toThrow(/ROLLBACK_REFUSED_DATA_PRESENT/);
      await client.query('ROLLBACK');
    } finally {
      client.release();
    }
    const stillExists = await db.pool.query("SELECT to_regclass('public.taxguard_profile_amendments') AS t");
    expect(stillExists.rows[0].t).toBe('taxguard_profile_amendments');
  });
});
