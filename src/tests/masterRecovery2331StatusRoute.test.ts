import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createOnboardingStatusRouter } from '../server/routes/onboarding-status.routes';

let server: Server, origin: string;
const state = {
  principal: { id: 'synthetic-uid', tenantId: 'tenant-test', clientId: '001',
    role: 'client', status: 'active' } as any,
};
const rpc = vi.fn();
beforeAll(async () => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('TAXGUARD_TENANT_ID', 'tenant-test');
  const app = express();
  app.use('/api/portal/onboarding', createOnboardingStatusRouter({
    authenticate: ((req: any, _res: any, next: any) => { req.user = state.principal; next(); }) as any,
    client: () => ({ rpc }),
  }));
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.closeAllConnections();
  await new Promise<void>(resolve => server.close(() => resolve()));
  vi.unstubAllEnvs();
});
beforeEach(() => {
  state.principal = { id: 'synthetic-uid', tenantId: 'tenant-test',
    clientId: '001', role: 'client', status: 'active' };
  rpc.mockReset().mockResolvedValue({
    data: { clientId: '001', status: 'DRAFT', revision: 1,
      updatedAt: '2026-12-05T00:00:00.000Z', internalNote: 'NEVER EXPOSE' },
    error: null,
  });
});
const request = () => fetch(origin + '/api/portal/onboarding/status?clientId=another&tenantId=forged');
describe('recovery 23.3.1 production route security', () => {
  it('uses the verified session scope and projects only client-safe status fields', async () => {
    const res = await request();
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({
      clientId: '001', status: 'DRAFT', revision: 1, updatedAt: '2026-12-05T00:00:00.000Z',
    });
    expect(rpc).toHaveBeenCalledWith('taxguard_portal_onboarding_status', {
      p_tenant: 'tenant-test', p_client: '001', p_actor: 'synthetic-uid',
    });
  });
  it.each([
    ['suspended', 'client', 'tenant-test'],
    ['active', 'admin', 'tenant-test'],
    ['active', 'client', 'foreign-tenant'],
  ])('rejects invalid session authority without querying the database', async (status, role, tenantId) => {
    state.principal = { ...state.principal, status, role, tenantId };
    expect((await request()).status).toBe(403);
    expect(rpc).not.toHaveBeenCalled();
  });
  it('fails closed and conceals database details on unavailable or malformed records', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: { code: '08006', message: 'PRIVATE DB CONNECTION' } });
    const down = await request();
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ code: 'ONBOARDING_STATUS_UNAVAILABLE' });
    rpc.mockResolvedValueOnce({ data: { clientId: 'other', status: 'APPROVED', revision: 999 }, error: null });
    const wrong = await request();
    expect(wrong.status).toBe(503);
    expect(await wrong.json()).toEqual({ code: 'ONBOARDING_STATUS_UNAVAILABLE' });
  });
});
