import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import os from 'node:os';
import path from 'node:path';
import express from 'express';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createProductionApp } from '../server/productionApp';

// The staging acceptance command (scripts/production-smoke-test.mjs) against the real production application, and
// against a server that gives operational details to anybody.
const servers: Server[] = [];
const serve = async (app: express.Express) => { const s = createServer(app); servers.push(s); await new Promise<void>(r => s.listen(0, '127.0.0.1', r)); return 'http://127.0.0.1:' + (s.address() as AddressInfo).port; };
const smoke = (origin: string) => new Promise<{ code: number; out: string }>(resolve =>
  execFile(process.execPath, ['scripts/production-smoke-test.mjs', origin], (error, stdout, stderr) => resolve({ code: error ? Number(error.code) : 0, out: stdout + stderr })));
const previous = process.env.NODE_ENV;
beforeAll(() => { process.env.NODE_ENV = 'production'; });
afterAll(async () => { process.env.NODE_ENV = previous; for (const s of servers) { s.closeAllConnections(); await new Promise(r => s.close(r)); } });

describe('production smoke test command', () => {
  it('passes against the production application', async () => {
    const dist = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-smoke-'));
    fs.writeFileSync(path.join(dist, 'index.html'), '<!doctype html><html><body><div id="root"></div></body></html>');
    const result = await smoke(await serve(createProductionApp({ distPath: dist, publicPath: dist })));
    expect(result.out).toContain('6/6 checks passed');
    expect(result.code).toBe(0);
  }, 30_000);
  it('fails when readiness details are public', async () => {
    const app = express();
    app.get('/', (_q, r) => { r.send('<html></html>'); }); app.get('/api/health', (_q, r) => { r.json({ status: 'available' }); });
    app.get(['/api/readiness', '/api/provider-readiness'], (_q, r) => { r.json({ status: 'READY', dependencies: {}, providers: [] }); });
    app.use((_q, r) => { r.status(401).json({ code: 'AUTH_REQUIRED' }); });
    const result = await smoke(await serve(app));
    expect(result.out).toContain('4/6 checks passed');
    expect(result.code).toBe(1);
  }, 30_000);
});
