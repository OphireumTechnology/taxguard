import express from 'express';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createDurableLiveWorkflowRouter } from '../server/routes/durable-live-workflow.routes';

const principal = { id: 'owner', tenantId: 'tenant', clientId: 'client', role: 'client', status: 'active' };
const query = vi.fn();
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'production');
  vi.stubEnv('TAXGUARD_TENANT_ID', 'tenant');
  query.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

async function read(path: string, actor = principal) {
  const app = express();
  app.use(createDurableLiveWorkflowRouter({
    authenticate: (req, _res, next) => { Object.assign(req, { user: actor }); next(); },
    transactions: { run: (scope, work) => work({ scope, query }) },
  }));
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const response = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}${path}`);
    return { status: response.status, body: await response.json() };
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

it('returns a scoped workflow and eligibility from the same durable snapshot', async () => {
  query.mockResolvedValueOnce({ rows: [{ client_id: 'client' }] })
    .mockResolvedValueOnce({ rows: [{ case_id: 'case', engagement_id: 'engagement', revision: 7,
      active_stage: 2, status: 'ACTIVE' }] })
    .mockResolvedValueOnce({ rows: ['COMPLETED', 'IN_PROGRESS', 'LOCKED'].map((status, index) => ({
      stage_number: index + 1, status,
    })) });
  expect(await read('/workflow?taxYear=2026&clientId=foreign&tenantId=foreign')).toMatchObject({
    status: 200, body: { clientId: 'client', workflow: { revision: 7 },
      eligibility: { revision: 7, eligibility: { stage2: true, stage3: false } } },
  });
  expect(query.mock.calls[1][1]).toEqual(['tenant', 'client', 'owner', 2026]);
});

it('refuses cross-tenant identities before querying', async () => {
  expect(await read('/state?taxYear=2026', { ...principal, tenantId: 'foreign' })).toMatchObject({ status: 403 });
  expect(query).not.toHaveBeenCalled();
});

it('refuses a client identity without durable ownership', async () => {
  query.mockResolvedValueOnce({ rows: [] });
  expect(await read('/eligibility?taxYear=2026')).toMatchObject({ status: 403 });
  expect(query).toHaveBeenCalledTimes(1);
});

it('returns a bounded upstream failure without leaking details', async () => {
  query.mockRejectedValueOnce(new Error('internal connection detail'));
  expect(await read('/workflow?taxYear=2026')).toEqual({
    status: 503, body: { code: 'LIVE_WORKFLOW_UNAVAILABLE' },
  });
});
