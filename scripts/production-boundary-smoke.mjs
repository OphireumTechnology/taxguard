// Local regression check of the compiled production server (build/server.cjs). Run after `npm run build`.
//
// 1. Runtime mode (audit finding 2): the artifact starts as production with NODE_ENV unset or =production, and refuses
//    any other explicit NODE_ENV with a clear, non-sensitive error before development initialization.
// 2. Routing boundary (audit finding 1): path casing never changes which application answers. Every casing variant of
//    an API, webhook or liveness path gets the production application's answer for the canonical lowercase path, and
//    unreleased API paths stay closed (503 API_NOT_RELEASED) in every casing.
// 3. Edge cases: dot segments, absolute-form targets, encoded and doubled separators, malformed percent-encoding,
//    HEAD, webhook traversal, malformed and oversized bodies, foreign origins, static assets and the legacy /taxguard
//    route. None reaches a development router, leaks internals or bypasses origin validation.
//
// Loopback only, synthetic requests, no credentials; no hosted service is contacted. Exits non-zero on any failure.
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import net from 'node:net';
import http from 'node:http';
import { access, copyFile, rm } from 'node:fs/promises';
import path from 'node:path';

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
function start(nodeEnv, extra = {}, artifact = ARTIFACT) {
  return freePort().then(port => {
    const env = baseEnv({ PORT: String(port), ...extra });
    if (nodeEnv !== undefined) env.NODE_ENV = nodeEnv;
    const child = spawn(process.execPath, [artifact], { env, stdio: ['ignore', 'pipe', 'pipe'] });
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

// Refuse copied development or incomplete staging configuration before listening, without echoing values.
for (const [label, extra, expected] of [
  ['development password', { SEED_STAFF_PASSWORD: 'synthetic-secret-not-for-output' }, 'SEED_STAFF_PASSWORD:DEVELOPMENT_SHORTCUT_DENIED'],
  ['sandbox provider', { TAXGUARD_INTEGRATIONS_MODE: 'sandbox' }, 'TAXGUARD_INTEGRATIONS_MODE:LOCAL_TEST_DOUBLE_REFUSED'],
  ['incomplete staging config', { TAXGUARD_DEPLOYMENT_ENVIRONMENT: 'staging' }, 'TAXGUARD_STAGING_PROJECT_REF:STAGING_PROJECT_CONFIRMATION_REQUIRED'],
]) {
  const s = await start('production', extra);
  const exited = await Promise.race([once(s.child, 'exit').then(([code]) => code), new Promise(r => setTimeout(() => r('timeout'), 20000))]);
  const { out, err } = s.output();
  check(exited === 1 && err.includes(expected), `${label}: startup fails closed`);
  check(!out && !err.includes('synthetic-secret-not-for-output'), `${label}: no initialization or secret output`);
  await stop(s);
}

// The mode does not depend on the file name: a renamed copy started as the development server before MR41.
const renamed = path.join(path.dirname(ARTIFACT), `renamed-${process.pid}.cjs`);
await copyFile(ARTIFACT, renamed);
try {
  const s = await start(undefined, {}, renamed);
  const health = await waitHealthy(s) ? await answer(s.port, 'GET', '/api/health') : null;
  check(health?.status === 'available', 'a renamed copy, NODE_ENV unset: serves the production application');
  await stop(s);
  const d = await start('development', {}, renamed);
  const exited = await Promise.race([once(d.child, 'exit').then(([code]) => code), new Promise(r => setTimeout(() => r('timeout'), 20000))]);
  check(exited === 1, `a renamed copy, NODE_ENV=development: exits with status 1 (got ${exited})`);
  await stop(d);
} finally { await rm(renamed, { force: true }); }

// ---- 2. Routing boundary -----------------------------------------------------------------------------------------
const s = await start(undefined);
const started = await waitHealthy(s);
check(started, 'production server started for routing checks');
if (!started) {
  await stop(s);
  console.log(`\n${failures.length} check(s) failed; routing checks skipped because the production server did not start.`);
  process.exit(1);
}
const cases = [
  // [method, canonical path, casing variants, expected production answer for the canonical path (or null = compare only)]
  ['GET', '/api/practice/clients', ['/API/practice/clients', '/Api/Practice/Clients', '/api/PRACTICE/clients'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/api/cases', ['/API/CASES', '/api/Cases'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/api/live-workflow/state', ['/API/live-workflow/state', '/api/LIVE-WORKFLOW/state'], { http: 401 }], // released read route: sign-in required
  ['GET', '/api/staging/status', ['/API/STAGING/status'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/api/super-admin/status', ['/Api/Super-Admin/status'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/api/does-not-exist', ['/API/DOES-NOT-EXIST'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['POST', '/api/auth/login', ['/API/AUTH/LOGIN', '/Api/Auth/Login'], null],
  ['GET', '/api/health', ['/API/HEALTH', '/Api/Health'], { http: 200, status: 'available' }],
  ['GET', '/api/ready', ['/API/READY'], null],
  ['GET', '/api', ['/API'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['GET', '/healthz', ['/HEALTHZ', '/HealthZ'], null],
  ['POST', '/webhooks/stripe', ['/WEBHOOKS/stripe', '/Webhooks/Stripe'], { http: 404, code: 'WEBHOOK_NOT_FOUND' }],
  // MR34 signature and e-file contracts exist only in the local application; production must not serve them.
  ['POST', '/api/integrations/signature/callback', ['/API/INTEGRATIONS/signature/callback'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['POST', '/api/integrations/filing/acknowledgement', ['/Api/Integrations/Filing/Acknowledgement'], { http: 503, code: 'API_NOT_RELEASED' }],
  ['POST', '/api/filing/clients/CLIENT-1001/transmit', ['/API/FILING/clients/CLIENT-1001/transmit'], { http: 503, code: 'API_NOT_RELEASED' }],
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

// ---- 3. Edge cases (raw HTTP, so the client cannot normalise the request target) ----------------------------------
// Invariant: a request either reaches the production application (and gets the same answer as its canonical path), or
// it is not an API/webhook path at all and gets the frontend. No variant reaches a development router, leaks a stack
// trace, or bypasses origin validation.
const PRODUCTION_CODES = new Set(['API_NOT_RELEASED', 'WEBHOOK_NOT_FOUND', 'NOT_FOUND', 'ORIGIN_DENIED', 'REQUEST_FAILED', 'PRODUCTION_RUNTIME_REQUIRED']);
function raw(port, method, target, { headers = {}, body } = {}) {
  return new Promise((resolve, reject) => {
    const req = http.request({ host: '127.0.0.1', port, method, path: target, headers: { ...headers, ...(body !== undefined ? { 'content-length': Buffer.byteLength(body) } : {}) }, timeout: 5000 }, res => {
      let text = ''; res.setEncoding('utf8'); res.on('data', d => { text += d; });
      res.on('end', () => {
        const type = res.headers['content-type'] || '';
        let code = null; if (type.includes('json')) { try { code = JSON.parse(text).code ?? null; } catch { code = 'UNPARSEABLE_JSON'; } }
        resolve({ http: res.statusCode, kind: type.includes('json') ? 'json' : type.includes('html') ? 'html' : type.split(';')[0], code, location: res.headers.location ?? null, text });
      });
    });
    req.on('timeout', () => req.destroy(new Error('timeout'))); req.on('error', reject);
    if (body !== undefined) req.write(body);
    req.end();
  });
}
const leaks = r => /\bat \S+ \(|node_modules|SyntaxError|Unexpected token|stack/i.test(r.text);
const short = r => JSON.stringify({ http: r.http, kind: r.kind, code: r.code });
const same = (a, b) => a.http === b.http && a.kind === b.kind && a.code === b.code;
const closed = await raw(s.port, 'GET', '/api/cases');
check(closed.http === 503 && closed.code === 'API_NOT_RELEASED', `raw GET /api/cases is closed ${short(closed)}`);
// Dot segments and absolute-form targets that still name an API path reach the production application.
for (const target of ['/api/../api/cases', '/API/./CASES', '/api/cases/', '/api/cases%00', '/api//cases', `http://127.0.0.1:${s.port}/API/CASES`]) {
  const r = await raw(s.port, 'GET', target);
  check(r.kind === 'json' && PRODUCTION_CODES.has(r.code) && r.code === 'API_NOT_RELEASED' && !leaks(r), `GET ${target} stays closed in the production application ${short(r)}`);
}
// Undecodable percent-encoding is refused before any routing by protectServerBuildArtifacts (staticAssetPolicy.ts):
// a bare 400, identical for API, webhook and frontend paths in every casing.
for (const target of ['/api/%E0%A4%A', '/API/CASES/%E0%A4%A', '/webhooks/%E0%A4%A', '/portal/%E0%A4%A']) {
  const r = await raw(s.port, 'GET', target);
  check(r.http === 400 && r.text === 'Bad Request', `GET ${target} -> bare 400 before routing ${short(r)}`);
}
// Server bundles, source maps and environment files are never served, whatever the casing or encoding.
for (const target of ['/server.cjs', '/SERVER.CJS', '/build/server.cjs', '/assets/app.js.map', '/.env', '/%2Eenv', '/.ENV.local']) {
  const r = await raw(s.port, 'GET', target);
  check(r.http === 404 && !/require\(|sourceMappingURL|"mappings"|=/.test(r.kind === 'html' ? '' : r.text), `GET ${target} is not served ${short(r)}`);
}
// Encoded or doubled separators are not API paths to Express either: they get the frontend, never an API router.
for (const target of ['/%61pi/cases', '/%41PI/CASES', '/api%2Fcases', '/API%2fCASES', '//api/cases', '/api;x/cases']) {
  const r = await raw(s.port, 'GET', target);
  check((r.kind === 'html' && r.http === 200) || (r.kind === 'json' && PRODUCTION_CODES.has(r.code)), `GET ${target} never reaches an API router ${short(r)}`);
  check(!leaks(r) || r.kind === 'html', `GET ${target} leaks no internals`);
}
// HEAD and webhook traversal follow the same boundary.
check(same(await raw(s.port, 'HEAD', '/API/CASES'), await raw(s.port, 'HEAD', '/api/cases')), 'HEAD /API/CASES answered like HEAD /api/cases');
const hook = await raw(s.port, 'POST', '/WEBHOOKS/%2e%2e/api/cases', { headers: { 'content-type': 'application/json' }, body: '{}' });
check(hook.http === 404 && hook.code === 'WEBHOOK_NOT_FOUND', `POST /WEBHOOKS/%2e%2e/api/cases stays a webhook miss ${short(hook)}`);
// Malformed and oversized request bodies fail in a controlled way, without internals, in every casing.
for (const target of ['/api/public/consultation-requests', '/API/PUBLIC/CONSULTATION-REQUESTS']) {
  const bad = await raw(s.port, 'POST', target, { headers: { 'content-type': 'application/json' }, body: '{"fullName":' });
  check(bad.http === 400 && bad.code === 'REQUEST_FAILED' && !leaks(bad), `POST ${target} with malformed JSON -> controlled 400 ${short(bad)}`);
}
const big = await raw(s.port, 'POST', '/API/AUTH/LOGIN', { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ x: 'y'.repeat(300 * 1024) }) });
check(big.http === 413 && big.code === 'REQUEST_FAILED' && !leaks(big), `oversized POST /API/AUTH/LOGIN -> controlled 413 ${short(big)}`);
// A page address has no body: the server must not read one there (it read up to 50 MB before MR41).
for (const target of ['/', '/about', '/anything']) {
  const page = await raw(s.port, 'POST', target, { headers: { 'content-type': 'application/json' }, body: '{"broken":' });
  check(page.http !== 400 && page.http !== 413 && !leaks(page), `POST ${target} does not read a body ${short(page)}`);
}
for (const target of ['/', '/api/health', '/api/cases']) {
  const r = await fetch(`http://127.0.0.1:${s.port}${target}`);
  check(!r.headers.get('x-powered-by') && r.headers.get('x-frame-options') === 'DENY' && r.headers.get('x-content-type-options') === 'nosniff', `GET ${target} sends the security headers and does not name the server software`);
}
// Origin validation is applied identically whatever the casing.
for (const [method, target] of [['GET', '/API/CASES'], ['OPTIONS', '/Api/Cases'], ['POST', '/API/AUTH/LOGIN']]) {
  const headers = { origin: 'https://attacker.example', 'content-type': 'application/json' };
  const variant = await raw(s.port, method, target, { headers, body: method === 'POST' ? '{}' : undefined });
  const canonical = await raw(s.port, method, target.toLowerCase(), { headers, body: method === 'POST' ? '{}' : undefined });
  check(same(variant, canonical) && variant.http >= 400, `${method} ${target} from a foreign origin answered like the canonical path ${short(variant)}`);
}
// Static assets stay reachable; legacy /taxguard keeps its unauthenticated 401 in every casing, even with a forged token.
const entry = (await (await fetch(`http://127.0.0.1:${s.port}/`)).text()).match(/src="(\/assets\/[^"]+\.js)"/)?.[1];
const asset = entry ? await raw(s.port, 'GET', entry) : null;
check(Boolean(asset) && asset.http === 200 && /javascript/.test(asset.kind), `static entry asset ${entry} is served (${asset && short(asset)})`);
for (const [target, headers] of [['/taxguard', {}], ['/TAXGUARD/dashboard', {}], ['/taxguard', { authorization: 'Bearer forged-synthetic-token' }]]) {
  const r = await raw(s.port, 'GET', target, { headers });
  check(r.http === 401 && r.code === 'AUTH_REQUIRED' && r.location === null, `GET ${target}${headers.authorization ? ' (forged token)' : ''} -> 401 AUTH_REQUIRED, no redirect ${short(r)}`);
}
await stop(s);

console.log(failures.length ? `\n${failures.length} check(s) failed.` : '\nAll production boundary checks passed.');
process.exit(failures.length ? 1 : 0);
