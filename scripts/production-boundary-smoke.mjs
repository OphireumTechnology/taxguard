// Local regression check of the compiled production server (build/server.cjs). Run after `npm run build`.
//
// 1. Runtime mode (audit finding 2): the artifact starts as production with NODE_ENV unset or =production, and refuses
//    any other explicit NODE_ENV with a clear, non-sensitive error before development initialization.
// 2. Routing boundary (audit finding 1): path casing never changes which application answers. Every casing variant of
//    an API, webhook or liveness path gets the production application's answer for the canonical lowercase path, and
//    unreleased API paths stay closed (503 API_NOT_RELEASED) in every casing.
//
// Loopback only, synthetic requests, no credentials; no hosted service is contacted. Exits non-zero on any failure.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import { access } from 'node:fs/promises';

const ARTIFACT = process.argv[2] || 'build/server.cjs';
await access(ARTIFACT).catch(() => { console.error('Missing ' + ARTIFACT + ': run `npm run build` first.'); process.exit(2); });

const REFUSAL = '[startup] Refusing to start: the compiled production server (build/server.cjs) requires NODE_ENV=production or no NODE_ENV. ' +
  'Use `npm run dev` for local development.';
const failures = [];
const check = (ok, label) => { console.log((ok ? 'PASS ' : 'FAIL ') + label); if (!ok) failures.push(label); };

function baseEnv(extra) {
  // Minimal environment, as the hosted start command: no database, provider or secret variables.
  const env = { PATH: process.env.PATH, HOME: process.env.HOME || process.env.USERPROFILE || '', CI: 'true', ...extra };
  for (const k of ['SystemRoot', 'TEMP', 'TMP', 'USERPROFILE']) if (process.env[k]) env[k] = process.env[k];
  return env;
}
async function freePort() {
  const s = net.createServer();
  await new Promise((resolve, reject) => { s.once('error', reject); s.listen(0, '127.0.0.1', resolve); });
  const { port } = s.address();
  await new Promise(resolve => s.close(resolve));
  return port;
}
function start(nodeEnv) {
  return freePort().then(port => {
    const env = baseEnv({ PORT: String(port) });
    if (nodeEnv !== undefined) env.NODE_ENV = nodeEnv;
    const child = spawn(process.execPath, [ARTIFACT], { env, stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', d => { out += d; });
    child.stderr.on('data', d => { err += d; });
    return { child, port, output: () => ({ out, err }) };
  });
}
async function waitHealthy(server) {
  for (let i = 0; i < 60; i++) {
    if (server.child.exitCode !== null) return false;
    try {
      const r = await fetch(`http://127.0.0.1:${server.port}/api/health`, { signal: AbortSignal.timeout(1000) });
      if (r.ok) return true;
    } catch { /* not listening yet */ }
    await new Promise(r => setTimeout(r, 500));
  }
  return false;
}
async function stop(server) {
  if (server.child.exitCode === null && server.child.signalCode === null) { const e = once(server.child, 'exit'); server.child.kill('SIGKILL'); await e; }
}
async function answer(port, method, path) {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, { method, redirect: 'manual', headers: method === 'POST' ? { 'content-type': 'application/json' } : {},
    body: method === 'POST' ? '{}' : undefined, signal: AbortSignal.timeout(5000) });
  const type = r.headers.get('content-type') || '';
  const text = await r.text();
  let code = null; let status = null;
  if (type.includes('json')) { try { const j = JSON.parse(text); code = j.code ?? null; status = j.status ?? null; } catch { /* not json */ } }
  return { http: r.status, kind: type.includes('json') ? 'json' : type.includes('html') ? 'html' : type, code, status };
}

// ---- 1. Runtime mode ---------------------------------------------------------------------------------------------
for (const [label, mode] of [['NODE_ENV unset', undefined], ['NODE_ENV=production', 'production']]) {
  const s = await start(mode);
  const healthy = await waitHealthy(s);
  const health = healthy ? await answer(s.port, 'GET', '/api/health') : null;
  // The production application answers {status:'available'}; the development stack answers {status:'healthy', ...}.
  check(healthy && health.status === 'available', `${label}: starts and serves the production application`);
  check(!/Local super administrator|\[vite\]/i.test(s.output().out), `${label}: no development initialization output`);
  await stop(s);
}
for (const conflicting of ['development', 'test', 'staging']) {
  const s = await start(conflicting);
  const exited = await Promise.race([once(s.child, 'exit').then(([code]) => code), new Promise(r => setTimeout(() => r('timeout'), 20000))]);
  const { out, err } = s.output();
  check(exited === 1, `NODE_ENV=${conflicting}: exits with status 1 (got ${exited})`);
  check(/Refusing to start: the compiled production server/.test(err), `NODE_ENV=${conflicting}: clear refusal message`);
  // stderr is exactly the fixed refusal text (src/server/runtimeModeGuard.ts): the environment value is never echoed.
  check(err.trim() === REFUSAL && out.trim() === '', `NODE_ENV=${conflicting}: only the fixed message, no environment value`);
  check(!/successfully initialized|super administrator|vite/i.test(out + err), `NODE_ENV=${conflicting}: nothing initialized or listening`);
  await stop(s);
}

// ---- 2. Routing boundary -----------------------------------------------------------------------------------------
const s = await start(undefined);
check(await waitHealthy(s), 'production server started for routing checks');
const cases = [
  // [method, canonical path, casing variants, expected production answer for the canonical path (or null = compare only)]
  ['GET', '/api/practice/clients', ['/API/practice/clients', '/Api/Practice/Clients', '/api/PRACTICE/clients'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/api/cases', ['/API/CASES', '/api/Cases'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/api/live-workflow/state', ['/API/live-workflow/state', '/api/LIVE-WORKFLOW/state'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/api/staging/status', ['/API/STAGING/status'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/api/super-admin/status', ['/Api/Super-Admin/status'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/api/does-not-exist', ['/API/DOES-NOT-EXIST'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['POST', '/api/auth/login', ['/API/AUTH/LOGIN', '/Api/Auth/Login'], null],
  ['GET', '/api/health', ['/API/HEALTH', '/Api/Health'], { http: 200, status: 'available' }],
  ['GET', '/api/ready', ['/API/READY'], null],
  ['GET', '/api', ['/API'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/healthz', ['/HEALTHZ', '/HealthZ'], null],
  ['POST', '/webhooks/stripe', ['/WEBHOOKS/stripe', '/Webhooks/Stripe'], { http: 404, code: 'WEBHOOK_NOT_FOUND' }],
];
for (const [method, canonical, variants, expected] of cases) {
  const base = await answer(s.port, method, canonical);
  if (expected) check(Object.entries(expected).every(([k, v]) => base[k] === v), `${method} ${canonical} -> ${JSON.stringify(base)}`);
  for (const v of variants) {
    const got = await answer(s.port, method, v);
    check(got.http === base.http && got.code === base.code && got.status === base.status && got.kind === base.kind,
      `${method} ${v} answered like ${canonical} (${JSON.stringify(got)})`);
  }
}
// Frontend routing is unchanged: the SPA is still served for clean frontend routes.
for (const path of ['/', '/portal', '/book-consultation']) {
  const r = await answer(s.port, 'GET', path);
  check(r.http === 200 && r.kind === 'html', `GET ${path} serves the SPA (${r.http} ${r.kind})`);
}
await stop(s);

console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll production boundary checks passed.');
process.exit(failures.length ? 1 : 0);
