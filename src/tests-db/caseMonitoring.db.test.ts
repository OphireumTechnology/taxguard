import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { createCaseMonitoringDurableRouter } from '../server/routes/case-monitoring-durable.routes';
import { planCutover } from '../server/routeCutover';

const T = 'tenantMon61', C = 'MON1001';
const roles: Record<string, string> = { 'mn-mgr': 'practice_manager', 'mn-prep': 'accountant', 'mn-rev': 'reviewer', 'mn-out': 'accountant' };
let db: TestDatabase; let server: Server; let origin = ''; let caseId = ''; let user: any = null;
const as = (uid: string) => { user = { id: uid, role: roles[uid], tenantId: T, status: 'active' }; };
const call = (method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown, headers?: Record<string, string>) =>
  fetch(origin + '/mn' + path, { method, headers: { 'content-type': 'application/json', ...(headers ?? {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async r => ({ status: r.status, body: (await r.json()) as any }));

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic MON');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'mn-client', 'Synthetic MON Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) SELECT '${T}', k, v, 'active' FROM (VALUES ${Object.entries(roles).map(([k, v]) => `('${k}','${v}')`).join(',')}) x(k, v);`);
  const practice = new PracticeStore(pgRpc(db.pool));
  const engId = (await practice.createEngagement(T, C, 'mn-mgr', 'mn-eng-1', { title: 'Synthetic 2025', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'mn-mgr', engId, 'active', 1);
  await practice.assign(T, C, 'mn-mgr', 'mn-assign-p', { engagementId: engId, taxYear: 2025, role: 'preparer', userId: 'mn-prep', reason: 'Synthetic' });
  await practice.assign(T, C, 'mn-mgr', 'mn-assign-r', { engagementId: engId, taxYear: 2025, role: 'reviewer', userId: 'mn-rev', reason: 'Synthetic' });
  caseId = (await new CaseStore(pgRpc(db.pool)).create(T, C, 'mn-mgr', 'mn-case-1', { engagementId: engId, taxYear: 2025, returnFamily: '1040' }) as any).caseId;
  const app = express(); app.use(express.json());
  app.use('/mn', createCaseMonitoringDurableRouter({ client: () => pgRpc(db.pool), authenticate: (req: any, _res, next) => { req.user = user; next(); } }));
  server = createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}, 240_000);
afterAll(async () => { server?.closeAllConnections(); await new Promise<void>(r => (server ? server.close(() => r()) : r())); await db?.stop(); });

describe('durable Stage 15 case monitoring (proposal 20270101140000)', () => {
  it('exercises all 3 RPCs with isolation, idempotency, optimistic versioning, immutability, and cutover gating', async () => {
    expect(planCutover('case-monitoring').eligible).toEqual([]);
    expect(planCutover('case-monitoring', ['20261012260000', '20261018090000', '20270101140000']).eligible.map(r => r.key)).toEqual(['case-monitoring']);
    as('mn-out');
    expect((await call('GET', `/cases/${caseId}/monitoring`)).status).toBe(404);
    as('mn-prep');
    const cr = await call('POST', `/cases/${caseId}/monitoring`, { kind: 'DEADLINE', title: 'Check transcript update', dueDate: '2027-02-15' }, { 'idempotency-key': 'mn-key-0001' });
    expect(cr.status, JSON.stringify(cr.body)).toBe(201);
    const id = cr.body.item.itemId;
    expect((await call('POST', `/cases/${caseId}/monitoring`, { kind: 'DEADLINE', title: 'Check transcript update', dueDate: '2027-02-15' }, { 'idempotency-key': 'mn-key-0001' })).body.replayed).toBe(true);
    expect((await call('POST', `/cases/${caseId}/monitoring`, { kind: 'DEADLINE', title: 'Check transcript update', dueDate: '2027-02-16' }, { 'idempotency-key': 'mn-key-0001' })).status).toBe(409);
    const list = await call('GET', `/cases/${caseId}/monitoring`);
    expect(list.status).toBe(200);
    expect(list.body).toEqual([expect.objectContaining({ itemId: id, status: 'OPEN', version: 1 })]);
    expect((await call('PATCH', `/cases/${caseId}/monitoring/${id}`, { status: 'ACKNOWLEDGED', version: 9 })).status).toBe(409);
    const ack = await call('PATCH', `/cases/${caseId}/monitoring/${id}`, { status: 'ACKNOWLEDGED', version: 1 });
    expect(ack.status).toBe(200);
    expect(ack.body.item.version).toBe(2);
    as('mn-rev');
    const res = await call('PATCH', `/cases/${caseId}/monitoring/${id}`, { status: 'RESOLVED', version: 2 });
    expect(res.status).toBe(200);
    expect((await call('PATCH', `/cases/${caseId}/monitoring/${id}`, { status: 'IN_PROGRESS', version: 3 })).status).toBe(409);
    await expect(db.pool.query('DELETE FROM public.taxguard_case_monitoring_items WHERE tenant_id=$1', [T])).rejects.toThrow(/MONITORING_ITEM_IMMUTABLE/);
  });
  it('serializes concurrent retries of the same creation key', async () => {
    as('mn-prep');
    const outcomes = await Promise.all(Array.from({length: 5}, () => call('POST', `/cases/${caseId}/monitoring`, { kind:'OTHER',title:'Concurrent synthetic monitoring' }, {'idempotency-key':'mn-race-key-1'})));
    expect(outcomes.every(r => r.status === 201)).toBe(true);
    expect(new Set(outcomes.map(r => r.body.item.itemId)).size).toBe(1);
    expect(outcomes.filter(r => !r.body.replayed)).toHaveLength(1);
  });

});
