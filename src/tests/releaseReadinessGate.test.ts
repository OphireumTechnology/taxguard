import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { spawnSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { checkReadiness, parseTarget, UsageError } from '../../scripts/release/readiness-gate.mjs';

// Audit finding 3: the release readiness gate against local fixture servers (loopback only, synthetic answers).
const servers: Server[] = [];
afterEach(async () => { for (const s of servers.splice(0)) { s.closeAllConnections(); await new Promise<void>(r => s.close(() => r())); } });

async function fixture(handler: (path: string, n: number) => { status: number; body: string } | 'hang', commit = 'abcdef123456') {
  let n = 0;
  const server = createServer((req, res) => {
    if (req.url === '/api/version') { res.writeHead(200, { 'content-type': 'application/json' }); return res.end(JSON.stringify({ buildCommit: commit })); }
    const answer = handler(req.url || '', ++n);
    if (answer === 'hang') return; // never responds
    res.writeHead(answer.status, { 'content-type': 'application/json' }); res.end(answer.body);
  });
  servers.push(server);
  await new Promise<void>(r => server.listen(0, '127.0.0.1', r));
  return { base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`, calls: () => n };
}
const fast = { timeoutMs: 1500, requestTimeoutMs: 500, intervalMs: 100 };

describe('release readiness gate', () => {
  it('passes when /api/ready reports ready', async () => {
    const f = await fixture(() => ({ status: 200, body: '{"status":"ready"}' }));
    const r = await checkReadiness(f.base, fast);
    expect(r).toMatchObject({ result: 'READY', httpStatus: 200, attempts: 1, endpoint: f.base + '/api/ready' });
  });

  it('fails NOT_READY while dependencies stay degraded, polling within the deadline', async () => {
    const f = await fixture(() => ({ status: 503, body: '{"status":"not_ready"}' }));
    const r = await checkReadiness(f.base, fast);
    expect(r.result).toBe('NOT_READY');
    expect(r.httpStatus).toBe(503);
    expect(r.attempts).toBeGreaterThan(1);
    expect(r.elapsedMs).toBeLessThan(fast.timeoutMs + fast.requestTimeoutMs);
  });

  it('waits for dependencies that become ready before the deadline', async () => {
    const f = await fixture((_p, n) => (n < 3 ? { status: 503, body: '{"status":"not_ready"}' } : { status: 200, body: '{"status":"ready"}' }));
    expect(await checkReadiness(f.base, fast)).toMatchObject({ result: 'READY', attempts: 3 });
  });

  it('reports TIMEOUT within the bound when the endpoint never answers', async () => {
    const f = await fixture(() => 'hang');
    const started = Date.now();
    const r = await checkReadiness(f.base, { timeoutMs: 1200, requestTimeoutMs: 500, intervalMs: 100 });
    expect(r.result).toBe('TIMEOUT');
    expect(r.httpStatus).toBeNull();
    expect(Date.now() - started).toBeLessThan(2500);
  });

  it('never treats liveness-style or unexpected answers as ready', async () => {
    for (const answer of [{ status: 200, body: '{"status":"available"}' }, { status: 200, body: 'ok' }, { status: 500, body: '{"status":"ready"}' },
      { status: 200, body: '{"status":"ready"' }]) {
      const f = await fixture(() => answer);
      expect((await checkReadiness(f.base, { ...fast, timeoutMs: 1000 })).result, answer.body).toBe('INVALID_RESPONSE');
    }
  });

  it('a final request clipped by the deadline does not replace the last real answer with TIMEOUT', async () => {
    let t = 0; let calls = 0;
    const deps = {
      now: () => t,
      sleep: async (ms: number) => { t += ms; },
      fetch: async () => {
        calls += 1;
        if (calls === 1) { t += 50; return new Response('{"status":"not_ready"}', { status: 503 }); }
        t = 10_000; // the clipped request runs into the overall deadline
        throw Object.assign(new Error('timed out'), { name: 'TimeoutError' });
      },
    };
    const r = await checkReadiness('http://127.0.0.1:9', { timeoutMs: 1000, requestTimeoutMs: 5000, intervalMs: 100 }, deps);
    expect(calls).toBe(2);
    expect(r).toMatchObject({ result: 'NOT_READY', httpStatus: 503, attempts: 2 });
    // An unclipped timeout is still reported as TIMEOUT.
    t = 0; calls = 1;
    expect((await checkReadiness('http://127.0.0.1:9', { timeoutMs: 1000, requestTimeoutMs: 500, intervalMs: 100 }, deps)).result).toBe('TIMEOUT');
  });

  it('reports UNREACHABLE for a closed port', async () => {
    const f = await fixture(() => ({ status: 200, body: '{"status":"ready"}' }));
    const s = servers.pop()!; s.closeAllConnections(); await new Promise<void>(r => s.close(() => r()));
    expect((await checkReadiness(f.base, { ...fast, timeoutMs: 1000 })).result).toBe('UNREACHABLE');
  });

  it('can require the deployed build commit', async () => {
    const f = await fixture(() => ({ status: 200, body: '{"status":"ready"}' }), 'abcdef123456');
    expect((await checkReadiness(f.base, { ...fast, expectCommit: 'abcdef1234567890abcdef1234567890abcdef12' })).result).toBe('READY');
    expect((await checkReadiness(f.base, { ...fast, expectCommit: '0123456789abcdef' })).result).toBe('COMMIT_MISMATCH');
  });

  it('accepts only https or loopback http targets and bounded timeouts', async () => {
    expect(parseTarget('https://api.example.test/anything').href).toBe('https://api.example.test/api/ready');
    for (const bad of ['http://api.example.test', 'ftp://127.0.0.1', 'https://user:pw@api.example.test', 'not a url'])
      expect(() => parseTarget(bad), bad).toThrow(UsageError);
    await expect(checkReadiness('https://api.example.test', { timeoutMs: 999_999 })).rejects.toThrow(UsageError);
    await expect(checkReadiness('https://api.example.test', { requestTimeoutMs: 10 })).rejects.toThrow(UsageError);
  });

  it('CLI prints only the safe report and exits 0 on ready, 1 otherwise', async () => {
    const ready = await fixture(() => ({ status: 200, body: '{"status":"ready","secretish":"do-not-print"}' }));
    const down = await fixture(() => ({ status: 503, body: '{"status":"not_ready","database":"details"}' }));
    const run = (base: string) => new Promise<{ status: number | null; out: string }>(resolve => {
      // spawnSync would block this process's fixture servers; run the CLI asynchronously.
      import('node:child_process').then(({ execFile }) => execFile(process.execPath, ['scripts/release/readiness-gate.mjs', base, '--timeout-ms=1000', '--interval-ms=100', '--request-timeout-ms=500'],
        (error, stdout) => resolve({ status: error ? (error as any).code : 0, out: stdout })));
    });
    const ok = await run(ready.base);
    expect(ok.status).toBe(0);
    expect(JSON.parse(ok.out)).toMatchObject({ result: 'READY', httpStatus: 200 });
    expect(ok.out).not.toContain('do-not-print');
    const bad = await run(down.base);
    expect(bad.status).toBe(1);
    expect(JSON.parse(bad.out)).toMatchObject({ result: 'NOT_READY', httpStatus: 503 });
    expect(bad.out).not.toContain('details');
    expect(spawnSync(process.execPath, ['scripts/release/readiness-gate.mjs']).status).toBe(2);
  });
});
