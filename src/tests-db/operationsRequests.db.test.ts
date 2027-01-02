import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { createOperationsRequestsDurableRouter } from '../server/routes/operations-requests-durable.routes';
import { planCutover } from '../server/routeCutover';

const T = 'tenantOpsReq61', C = 'OPR1001', C2 = 'OPR1002';
const users: Record<string, any> = {
  'or-client': { id: 'or-client', role: 'client', tenantId: T, status: 'active', clientId: C },
  'or-other': { id: 'or-other', role: 'client', tenantId: T, status: 'active', clientId: C2 },
  'or-mgr': { id: 'or-mgr', role: 'practice_manager', tenantId: T, status: 'active' },
};
let db: TestDatabase; let server: Server; let origin = ''; let user: any = null;
const as = (uid: string) => { user = users[uid]; };
const call = (method: 'GET' | 'POST' | 'PATCH', path: string, body?: unknown, headers?: Record<string, string>) =>
  fetch(origin + '/or' + path, { method, headers: { 'content-type': 'application/json', ...(headers ?? {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async r => ({ status: r.status, body: (await r.json()) as any }));

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic OPR');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'or-client', 'Client 1'), ('${T}', '${C2}', 'or-other', 'Client 2');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES
      ('${T}', 'or-client', 'client', 'active', '${C}'),
      ('${T}', 'or-other', 'client', 'active', '${C2}'),
      ('${T}', 'or-mgr', 'practice_manager', 'active', NULL);`);
  const app = express(); app.use(express.json());
  app.use('/or', createOperationsRequestsDurableRouter({ client: () => pgRpc(db.pool), authenticate: (req: any, _res, next) => { req.user = user; next(); } }));
  server = createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}, 240_000);
afterAll(async () => { server?.closeAllConnections(); await new Promise<void>(r => (server ? server.close(() => r()) : r())); await db?.stop(); });

describe('durable operations client requests (proposal 20270101150000)', () => {
  it('exercises all 4 RPCs with role/client isolation, idempotency, version locks, immutability, and cutover gating', async () => {
    expect(planCutover('operations-requests').eligible).toEqual([]);
    expect(planCutover('operations-requests', ['20261012250000', '20270101150000']).eligible.map(r => r.key)).toEqual(['operations-requests']);
    as('or-client');
    expect((await call('POST', '/requests', { requestType: 'CLARIFICATION', title: 'Bad client create' }, { 'idempotency-key': 'or-key-0000' })).status).toBe(403);
    as('or-mgr');
    const cr = await call('POST', '/requests', { clientId: C, requestType: 'CLARIFICATION', title: 'Confirm home office sq ft', priority: 'HIGH' }, { 'idempotency-key': 'or-key-0001' });
    expect(cr.status, JSON.stringify(cr.body)).toBe(201);
    const id = cr.body.request.requestId;
    expect((await call('POST', '/requests', { clientId: C, requestType: 'CLARIFICATION', title: 'Confirm home office sq ft', priority: 'HIGH' }, { 'idempotency-key': 'or-key-0001' })).body.replayed).toBe(true);
    for (const changed of [{ priority: 'LOW' }, { description: 'Different request' }, { dueDate: '2027-02-15' }]) {
      expect((await call('POST', '/requests', { clientId: C, requestType: 'CLARIFICATION', title: 'Confirm home office sq ft', priority: 'HIGH', ...changed }, { 'idempotency-key': 'or-key-0001' })).status).toBe(409);
    }
    expect((await call('PATCH', `/requests/${id}/respond`, { responseText: 'Staff cannot respond', version: 1 })).status).toBe(403);
    as('or-other');
    expect((await call('GET', `/requests?clientId=${C}`)).body).toEqual([]);
    expect((await call('PATCH', `/requests/${id}/respond`, { responseText: 'Wrong client', version: 1 })).status).toBe(403);
    as('or-client');
    const list = await call('GET', '/requests');
    expect(list.body).toEqual([expect.objectContaining({ requestId: id, status: 'OPEN', version: 1 })]);
    const resp = await call('PATCH', `/requests/${id}/respond`, { responseText: '180 sq ft dedicated office', version: 1 });
    expect(resp.status).toBe(200);
    expect(resp.body.request.status).toBe('RESPONDED');
    expect(resp.body.request.version).toBe(2);
    as('or-mgr');
    expect((await call('PATCH', `/requests/${id}/resolve`, { status: 'RESOLVED', version: 1 })).status).toBe(409);
    const resolved = await call('PATCH', `/requests/${id}/resolve`, { status: 'RESOLVED', version: 2 });
    expect(resolved.status).toBe(200);
    expect(resolved.body.request.status).toBe('RESOLVED');
    expect((await call('PATCH', `/requests/${id}/resolve`, { status: 'CANCELLED', version: 3 })).status).toBe(409);
    await expect(db.pool.query('DELETE FROM public.taxguard_operations_requests WHERE tenant_id=$1', [T])).rejects.toThrow(/OPS_REQUEST_IMMUTABLE/);
  });
  it('serializes concurrent retries of the same creation key', async () => {
    as('or-mgr');
    const outcomes = await Promise.all(Array.from({length: 5}, () => call('POST', '/requests', { clientId:C,requestType:'CLARIFICATION',title:'Concurrent synthetic operations request' }, {'idempotency-key':'or-race-key-1'})));
    expect(outcomes.every(r => r.status === 201)).toBe(true);
    expect(new Set(outcomes.map(r => r.body.request.requestId)).size).toBe(1);
    expect(outcomes.filter(r => !r.body.replayed)).toHaveLength(1);
  });

});
