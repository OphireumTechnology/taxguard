import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { createCaseExceptionsDurableRouter } from '../server/routes/case-exceptions-durable.routes';
import { planCutover } from '../server/routeCutover';

// HTTP -> case-exceptions durable router -> proposal 20270101100000 on real disposable PostgreSQL.
const T = 'tenantCaseExc', C = 'EXC1001';
const roles: Record<string, string> = { 'ex-mgr': 'practice_manager', 'ex-prep': 'accountant', 'ex-rev': 'reviewer', 'ex-out': 'accountant' };
let db: TestDatabase;
let server: Server;
let origin = '';
let caseId = '';
let user: any = null;
const as = (uid: string) => { user = { id: uid, role: roles[uid], tenantId: T, status: 'active' }; };
const call = (method: 'GET' | 'POST', path: string, body?: unknown, headers?: Record<string, string>) =>
  fetch(origin + '/ex' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(headers ?? {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).then(async r => ({ status: r.status, body: (await r.json()) as any }));

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`
    INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic EXC');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'ex-client', 'Synthetic EXC Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) SELECT '${T}', k, v, 'active' FROM (VALUES ${Object.entries(roles).map(([k, v]) => `('${k}','${v}')`).join(',')}) x(k, v);
  `);
  const practice = new PracticeStore(pgRpc(db.pool));
  const engId = (await practice.createEngagement(T, C, 'ex-mgr', 'ex-eng-1', { title: 'Synthetic 2025', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'ex-mgr', engId, 'active', 1);
  await practice.assign(T, C, 'ex-mgr', 'ex-assign-p', { engagementId: engId, taxYear: 2025, role: 'preparer', userId: 'ex-prep', reason: 'Synthetic' });
  await practice.assign(T, C, 'ex-mgr', 'ex-assign-r', { engagementId: engId, taxYear: 2025, role: 'reviewer', userId: 'ex-rev', reason: 'Synthetic' });
  caseId = (await new CaseStore(pgRpc(db.pool)).create(T, C, 'ex-mgr', 'ex-case-1', { engagementId: engId, taxYear: 2025, returnFamily: '1040' }) as any).caseId;

  const app = express();
  app.use(express.json());
  app.use('/ex', createCaseExceptionsDurableRouter({
    client: () => pgRpc(db.pool),
    authenticate: (req: any, _res, next) => { req.user = user; next(); },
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

describe('durable case exceptions & resolutions (proposal 20270101100000)', () => {
  it('enforces case assignment isolation, idempotency, maker-checker, immutability, and cutover gating', async () => {
    // 1. Cutover gate closed until approved.
    expect(planCutover('case-exceptions').eligible).toEqual([]);
    expect(planCutover('case-exceptions', ['20261012260000', '20261018090000', '20270101100000']).eligible.map(r => r.key)).toEqual(['case-exceptions']);

    // 2. Unassigned accountant is denied (CASE_NOT_FOUND).
    as('ex-out');
    expect((await call('GET', `/cases/${caseId}/exceptions`)).status).toBe(404);

    // 3. Assigned preparer records exception idempotently.
    as('ex-prep');
    const rec = await call('POST', `/cases/${caseId}/exceptions`, { code: 'MISSING_W2', note: 'Synthetic W-2 missing' }, { 'idempotency-key': 'exc-req-0001' });
    expect(rec.status, JSON.stringify(rec.body)).toBe(201);
    const excId = rec.body.exception.exceptionId;
    // Exercise the successful production list RPC, not only the denied path.
    const listed = await call('GET', `/cases/${caseId}/exceptions`);
    expect(listed.status, JSON.stringify(listed.body)).toBe(200);
    expect(listed.body).toEqual([expect.objectContaining({ exceptionId: excId, caseId, code: 'MISSING_W2' })]);
    as('ex-out');
    expect((await call('GET', `/cases/${caseId}/exceptions`)).status).toBe(404);
    as('ex-prep');
    const replay = await call('POST', `/cases/${caseId}/exceptions`, { code: 'MISSING_W2' }, { 'idempotency-key': 'exc-req-0001' });
    expect(replay.body.replayed).toBe(true);
    expect(replay.body.exception.exceptionId).toBe(excId);
    expect((await call('POST', `/cases/${caseId}/exceptions`, { code: 'OTHER_CODE' }, { 'idempotency-key': 'exc-req-0001' })).status).toBe(409);

    // 4. Reviewer resolves exception once; second resolution blocked.
    as('ex-rev');
    const resolved = await call('POST', `/cases/${caseId}/exceptions/${excId}/resolve`, { note: 'Received synthetic W-2' });
    expect(resolved.status).toBe(200);
    expect(resolved.body.exception.status).toBe('RESOLVED');
    expect((await call('POST', `/cases/${caseId}/exceptions/${excId}/resolve`, { note: 'Again' })).status).toBe(409);

    // 5. Resolution case enforces maker-checker (creator cannot resolve).
    as('ex-prep');
    const cr = await call('POST', `/cases/${caseId}/resolutions`, {
      kind: 'IRS_NOTICE',
      summary: 'Synthetic CP2000 inquiry review',
      evidenceIds: ['doc-cp2000-1'],
    }, { 'idempotency-key': 'res-req-0001' });
    expect(cr.status, JSON.stringify(cr.body)).toBe(201);
    const resId = cr.body.resolution.resolutionId;
    expect((await call('POST', `/cases/${caseId}/resolutions/${resId}/resolve`, { disposition: 'RESOLVED' })).status).toBe(409);

    as('ex-rev');
    const got = await call('GET', `/cases/${caseId}/resolutions/${resId}`);
    expect(got.status).toBe(200);
    const dec = await call('POST', `/cases/${caseId}/resolutions/${resId}/resolve`, { disposition: 'RESOLVED', note: 'Verified' });
    expect(dec.status).toBe(200);
    expect(dec.body.resolution.status).toBe('RESOLVED');

    // 6. Immutability trigger blocks DELETE / TRUNCATE on both tables.
    await expect(db.pool.query('DELETE FROM public.taxguard_case_exceptions WHERE tenant_id=$1', [T])).rejects.toThrow(/CASE_EXCEPTION_IMMUTABLE/);
    await expect(db.pool.query('TRUNCATE public.taxguard_case_resolutions')).rejects.toThrow(/CASE_EXCEPTION_IMMUTABLE/);
  });
});
