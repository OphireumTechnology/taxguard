#!/usr/bin/env node
/**
 * npm run test:security -- <report.json>: attacks the local synthetic server (never a hosted one) from outside.
 *
 * Every /api route is called without a session, with forged sessions, and as a real person with hostile values in the
 * address, the query and the body. A finding is: an answer without the right to it, a server error, or an answer
 * that shows code, a file path or a database message. It is an internal check, not an independent penetration test.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

if (!process.env.E2E_ORIGIN) {
  const target = path.resolve(process.argv[2] ?? 'security-probe.json');
  const run = spawnSync(process.execPath, ['scripts/e2e/run-e2e.mjs'], { stdio: 'inherit',
    env: { ...process.env, E2E_PROFILES: 'default', E2E_BUILT_SITE: '', E2E_RUN_SCRIPT: 'scripts/release/security-probe.mjs', SECURITY_REPORT: target } });
  process.exit(run.status ?? 1);
}

const { apiLogin, C, T, ORIGIN } = await import('../../src/tests-e2e/helpers.ts');
const inventory = JSON.parse(fs.readFileSync('docs/development/production-route-inventory.json', 'utf8'));
const groups = inventory.groups ?? inventory;
const routes = [...new Set((JSON.stringify(groups).match(/"(GET|POST|PUT|PATCH|DELETE) \/api\/[^"]*"/g) ?? []).map(r => r.slice(1, -1)))].sort();
if (routes.length < 300) throw new Error(`only ${routes.length} routes read from the inventory`);

const LEAK = /\bat [^\n"]{1,80}\(?[^\n" ]*\.(ts|js|cjs|mjs):\d+|node_modules|syntax error at or near|relation \\?"|column \\?"[a-z_]+\\?" |duplicate key value|violates (check|foreign|unique|not-null)|invalid input syntax|ECONNREFUSED|PGRST\d+|[A-Z]:\\\\|\/home\/|\bSELECT .{1,80} FROM /;
const findings = [], counts = {}, statuses = {}, codes = {};
const note = (check, route, status, detail) => findings.push({ check, route, status, detail: String(detail).slice(0, 200) });
const fill = (route, id) => route.split(' ')[1].replace(/:clientId\b/g, id === undefined ? C : id).replace(/:taxYear\b/g, id === undefined ? '2025' : id).replace(/:tenantId\b/g, T).replace(/:[A-Za-z]+(\([^)]*\))?\??/g, id ?? '00000000-0000-4000-8000-000000000000').replace(/\*/g, 'x');
async function call(check, route, url, { token, body, raw, headers = {} } = {}) {
  const method = route.split(' ')[0]; let r;
  try {
    r = await fetch(ORIGIN + url, { method, redirect: 'manual', signal: AbortSignal.timeout(20_000),
      headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(method === 'GET' ? {} : { 'content-type': 'application/json', 'idempotency-key': `probe-${Math.random()}` }), ...headers },
      ...(method === 'GET' || method === 'DELETE' && body === undefined && raw === undefined ? {} : { body: raw ?? JSON.stringify(body ?? {}) }) });
  } catch (error) { note(check, route, 'no answer', error.message); return { status: 0, text: '', headers: new Headers() }; }
  const text = await r.text(); counts[check] = (counts[check] ?? 0) + 1; ((statuses[check] ??= {})[r.status] = (statuses[check][r.status] ?? 0) + 1);
  if (r.status === 503 || r.status === 201) (codes[`${r.status} ${(text.match(/"code":"([A-Z_]+)"/) ?? [])[1] ?? text.slice(0, 60)}`] ??= new Set()).add(route);
  if (LEAK.test(text)) note(check, route, r.status, 'internal text: ' + text.match(LEAK)[0]);
  if (r.status === 500 || r.status === 502 || r.status === 504) note(check, route, r.status, text);
  return { status: r.status, text, headers: r.headers };
}
async function each(list, work, size = 12) { let i = 0; await Promise.all(Array.from({ length: size }, async () => { while (i < list.length) await work(list[i++]); })); }

const b64 = value => Buffer.from(JSON.stringify(value)).toString('base64url');
const claims = { sub: 'e2e-admin', role: 'service_role', aud: 'authenticated', aal: 'aal2', tenant_id: T, exp: 4102444800 };
const FORGED = { none: undefined, unsigned: `${b64({ alg: 'none', typ: 'JWT' })}.${b64(claims)}.`, wrongKey: `${b64({ alg: 'HS256', typ: 'JWT' })}.${b64(claims)}.${b64('x')}`, text: 'e2e-admin', long: 'a'.repeat(6000) };
const PUBLIC = new Set(JSON.parse(fs.readFileSync('scripts/release/security-probe-public.json', 'utf8')).routes);
for (const [name, token] of Object.entries(FORGED)) await each(routes, async route => {
  const a = await call('forged session: ' + name, route, fill(route), { token });
  if (a.status >= 200 && a.status < 300 && !PUBLIC.has(route)) note('forged session: ' + name, route, a.status, 'answered: ' + a.text);
});

// As real people: a client and a manager. Routes that end a session are left out, so the later calls still have one.
const [client, manager] = await Promise.all(['e2e-client', 'e2e-mgr'].map(apiLogin));
const endsSession = /logout|sign-?out|revoke|sessions|password|mfa|totp/i, kept = routes.filter(r => !endsSession.test(r));
const VALUES = ["1' OR '1'='1", "x'; DROP TABLE taxguard_clients;--", '../../../../etc/passwd', '%00', '<script>alert(1)</script>', '${7*7}', 'é漢\u202e', '-1', '9'.repeat(400)];
await each(kept, async route => { for (const [who, token] of [['client', client], ['manager', manager]]) {
  const value = VALUES[(kept.indexOf(route) + (who === 'client' ? 0 : 4)) % VALUES.length];
  await call('hostile address', route, fill(route, encodeURIComponent(value)), { token });
  const q = `?q=${encodeURIComponent(value)}&limit=${encodeURIComponent(value)}&cursor=${encodeURIComponent(value)}&taxYear[$ne]=1&clientId=${C}&clientId=other&from=x&status[]=a`;
  await call('hostile query', route, fill(route) + q, { token });
  if (route.startsWith('GET')) continue;
  const deep = JSON.parse('['.repeat(200) + ']'.repeat(200));
  for (const body of [[], 'text', 7, { clientId: { $gt: '' }, tenantId: 'other', taxYear: '2025; DELETE', amount: 'NaN', quantity: -1, title: deep, role: 'admin', status: {}, items: 'x', reason: '\u0000'.repeat(20) }]) await call('hostile body', route, fill(route), { token, body });
  await call('prototype in body', route, fill(route), { token, raw: '{"__proto__":{"role":"admin","polluted":true},"constructor":{"prototype":{"polluted":true}}}' });
  const broken = await call('broken JSON', route, fill(route), { token, raw: '{"a":' });
  if (broken.status >= 200 && broken.status < 300) note('broken JSON', route, broken.status, 'accepted');
} });

// Once for the whole server.
// Development accepts large bodies; the production limits, framing and server headers are checked by production-boundary-smoke.mjs.
const big = await call('60 MB of JSON', 'POST /api/billing/clients/:clientId/invoices', `/api/billing/clients/${C}/invoices`, { token: manager, raw: JSON.stringify({ x: 'y'.repeat(60_000_000) }) });
if (big.status !== 413) note('60 MB of JSON', 'POST /api/billing/clients/:clientId/invoices', big.status, 'not refused as too large');
const foreign = await call('foreign origin', 'GET /api/practice/clients', '/api/practice/clients', { token: manager, headers: { origin: 'https://attacker.example' } });
if (/attacker|\*/.test(foreign.headers.get('access-control-allow-origin') ?? '')) note('foreign origin', 'GET /api/practice/clients', foreign.status, 'origin allowed');
for (const [header, want] of [['x-content-type-options', /nosniff/], ['cache-control', /no-store/], ['referrer-policy', /./]]) if (!want.test(foreign.headers.get(header) ?? '')) note('headers', 'GET /api/practice/clients', foreign.status, `${header}: ${foreign.headers.get(header)}`);
const alive = await call('still working', 'GET /api/practice/clients', '/api/practice/clients', { token: manager });
if (alive.status !== 200) note('still working', 'GET /api/practice/clients', alive.status, alive.text);
if (({}).polluted) note('prototype in body', '-', 0, 'polluted');

const report = { finishedAt: new Date().toISOString(), routes: routes.length, requests: Object.values(counts).reduce((a, b) => a + b, 0), counts, statuses, unavailableOrCreated: Object.fromEntries(Object.entries(codes).map(([k, v]) => [k, [...v].sort()])), findings };
fs.writeFileSync(process.env.SECURITY_REPORT, JSON.stringify(report, null, 1) + '\n');
console.log(JSON.stringify({ routes: report.routes, requests: report.requests, findings: findings.length }));
process.exit(findings.length ? 1 : 0);
