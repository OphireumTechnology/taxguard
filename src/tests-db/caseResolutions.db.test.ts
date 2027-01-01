import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { createCaseResolutionsDurableRouter } from '../server/routes/case-resolutions-durable.routes';
import { planCutover } from '../server/routeCutover';

const T = 'tenantRes61', C = 'RES1001';
const roles: Record<string, string> = { 'rs-mgr': 'practice_manager', 'rs-prep': 'accountant', 'rs-rev': 'reviewer', 'rs-out': 'accountant' };
let db: TestDatabase; let server: Server; let origin = ''; let caseId = ''; let user: any = null;
const as = (uid: string) => { user = { id: uid, role: roles[uid], tenantId: T, status: 'active' }; };
const call = (method: 'GET' | 'POST', path: string, body?: unknown, headers?: Record<string, string>) =>
  fetch(origin + '/rs' + path, { method, headers: { 'content-type': 'application/json', ...(headers ?? {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async r => ({ status: r.status, body: (await r.json()) as any }));

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic RES');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'rs-client', 'Synthetic RES Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) SELECT '${T}', k, v, 'active' FROM (VALUES ${Object.entries(roles).map(([k, v]) => `('${k}','${v}')`).join(',')}) x(k, v);`);
  const practice = new PracticeStore(pgRpc(db.pool));
  const engId = (await practice.createEngagement(T, C, 'rs-mgr', 'rs-eng-1', { title: 'Synthetic 2025', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'rs-mgr', engId, 'active', 1);
  await practice.assign(T, C, 'rs-mgr', 'rs-assign-p', { engagementId: engId, taxYear: 2025, role: 'preparer', userId: 'rs-prep', reason: 'Synthetic' });
  await practice.assign(T, C, 'rs-mgr', 'rs-assign-r', { engagementId: engId, taxYear: 2025, role: 'reviewer', userId: 'rs-rev', reason: 'Synthetic' });
  caseId = (await new CaseStore(pgRpc(db.pool)).create(T, C, 'rs-mgr', 'rs-case-1', { engagementId: engId, taxYear: 2025, returnFamily: '1040' }) as any).caseId;
  const app = express(); app.use(express.json());
  app.use('/rs', createCaseResolutionsDurableRouter({ client: () => pgRpc(db.pool), authenticate: (req: any, _res, next) => { req.user = user; next(); } }));
  server = createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}, 240_000);
afterAll(async () => { server?.closeAllConnections(); await new Promise<void>(r => (server ? server.close(() => r()) : r())); await db?.stop(); });

describe('durable Stage 14 resolution cases (proposal 20270101130000)', () => {
  it('exercises all 4 RPCs with case isolation, idempotency, maker-checker, immutability, and cutover gating', async () => {
    expect(planCutover('case-resolutions').eligible).toEqual([]);
    expect(planCutover('case-resolutions', ['20261012260000', '20261018090000', '20270101130000']).eligible.map(r => r.key)).toEqual(['case-resolutions']);
    as('rs-out');
    expect((await call('GET', `/cases/${caseId}/resolutions`)).status).toBe(404);
    as('rs-prep');
    const cr = await call('POST', `/cases/${caseId}/resolutions`, { kind: 'IRS_NOTICE', summary: 'Synthetic CP2000 resolution', evidenceIds: ['doc-1'] }, { 'idempotency-key': 'rs-key-0001' });
    expect(cr.status, JSON.stringify(cr.body)).toBe(201);
    const id = cr.body.resolution.resolutionId;
    expect((await call('POST', `/cases/${caseId}/resolutions`, { kind: 'IRS_NOTICE', summary: 'Synthetic CP2000 resolution', evidenceIds: ['doc-1'] }, { 'idempotency-key': 'rs-key-0001' })).body.replayed).toBe(true);
    expect((await call('POST', `/cases/${caseId}/resolutions`, { kind: 'OTHER', summary: 'Tampered summary', evidenceIds: [] }, { 'idempotency-key': 'rs-key-0001' })).status).toBe(409);
    const list = await call('GET', `/cases/${caseId}/resolutions`);
    expect(list.status).toBe(200);
    expect(list.body).toEqual([expect.objectContaining({ resolutionId: id, status: 'OPEN' })]);
    expect((await call('POST', `/cases/${caseId}/resolutions/${id}/resolve`, { disposition: 'RESOLVED' })).status).toBe(409);
    as('rs-rev');
    expect((await call('GET', `/cases/${caseId}/resolutions/${id}`)).status).toBe(200);
    const dec = await call('POST', `/cases/${caseId}/resolutions/${id}/resolve`, { disposition: 'RESOLVED', note: 'Verified' });
    expect(dec.status).toBe(200);
    expect(dec.body.resolution.status).toBe('RESOLVED');
    expect((await call('POST', `/cases/${caseId}/resolutions/${id}/resolve`, { disposition: 'REJECTED' })).status).toBe(409);
    await expect(db.pool.query('DELETE FROM public.taxguard_case_resolutions WHERE tenant_id=$1', [T])).rejects.toThrow(/CASE_RESOLUTION_IMMUTABLE/);
  });
});
