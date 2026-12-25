// @vitest-environment node
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { afterEach, expect, it } from 'vitest';
import { slowRequests } from '../server/middleware/slowRequests';

let server: http.Server | undefined;
afterEach(async () => { server?.closeAllConnections(); await new Promise(done => server ? server.close(done) : done(null)); server = undefined; });
async function start() {
  const lines: string[] = [], app = express(), held: express.Response[] = [];
  app.use('/api', slowRequests({ afterMs: 40, write: line => lines.push(line) }));
  app.get('/api/audit-center/events/:id', (_req, res) => { held.push(res); });
  app.get('/api/quick', (_req, res) => { res.json({}); });
  server = app.listen(0, '127.0.0.1'); await new Promise(r => server!.once('listening', r));
  const said = async (n: number) => { while (lines.length < n) await new Promise(r => setTimeout(r, 5)); return lines.map(l => JSON.parse(l.replace('[slow-request] ', ''))); };
  return { origin: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, lines, held, said };
}
it('says that a request waits and when it was answered, without any detail of it', async () => {
  const s = await start(), asked = fetch(`${s.origin}/api/audit-center/events/client-123?actorUid=person-1`);
  expect(await s.said(1)).toEqual([{ method: 'GET', area: 'audit-center', state: 'WAITING', ms: expect.any(Number) }]);
  s.held[0].status(503).end(); await asked;
  expect((await s.said(2))[1]).toMatchObject({ state: 'ANSWERED', status: 503 });
  expect(s.lines.join()).not.toMatch(/client-123|person-1|actorUid/);
});
it('tells an asker who gave up from an answer', async () => {
  const s = await start(), c = new AbortController(), asked = fetch(`${s.origin}/api/audit-center/events/x`, { signal: c.signal }).catch(() => undefined);
  await s.said(1); c.abort(); await asked;
  expect((await s.said(2))[1]).toMatchObject({ state: 'GIVEN_UP' });
});
it('is silent about quick requests', async () => {
  const s = await start(); await (await fetch(`${s.origin}/api/quick`)).json();
  await new Promise(r => setTimeout(r, 80)); expect(s.lines).toEqual([]);
});
