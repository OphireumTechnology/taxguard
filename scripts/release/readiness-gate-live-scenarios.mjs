#!/usr/bin/env node
// Live acceptance of the release readiness gate (audit finding 3) against a real local backend: the E2E server
// (server.ts with a disposable embedded PostgreSQL and the loopback provider/PostgREST emulation). Development only.
//
//   node scripts/release/readiness-gate-live-scenarios.mjs
//
// Scenarios, each run through the real CLI (scripts/release/readiness-gate.mjs):
//   1. healthy isolated database             -> READY (exit 0)
//   2. commit identity mismatch              -> COMMIT_MISMATCH (exit 1)
//   3. database unavailable (PostgreSQL stopped under the running server) -> NOT_READY (exit 1), liveness still 200
//   4. recovering backend (PostgreSQL restarted while the gate polls)    -> READY (exit 0) after more than one attempt
//   5. unreachable backend (server stopped)  -> UNREACHABLE (exit 1)
// Degraded, timeout and unexpected-response outcomes use controlled fixtures in src/tests/releaseReadinessGate.test.ts.
// Synthetic users only, random credentials for this run, loopback only, everything removed afterwards.
import { execFile, execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';

const results = [];
const record = (name, expected, got) => { const ok = got.result === expected.result && got.code === expected.code; results.push({ scenario: name, expected, got, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${name}: ${JSON.stringify(got)}`); };
const freePort = () => new Promise((resolve, reject) => { const s = net.createServer(); s.on('error', reject); s.listen(0, '127.0.0.1', () => { const p = s.address().port; s.close(() => resolve(p)); }); });
const gate = (origin, extra = []) => new Promise(resolve => execFile(process.execPath, ['scripts/release/readiness-gate.mjs', origin, ...extra], { timeout: 180_000 }, (error, stdout) => {
  let report = {}; try { report = JSON.parse(stdout); } catch { report = { unparsed: stdout.slice(0, 200) }; }
  resolve({ code: error ? error.code : 0, result: report.result, httpStatus: report.httpStatus, attempts: report.attempts, elapsedMs: report.elapsedMs });
}));

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'taxguard-gate-live-'));
const dbRoot = path.join(work, 'db');
const credentials = path.join(work, 'credentials.json');
const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const base32 = buf => { let bits = 0, v = 0, out = ''; for (const b of buf) { v = (v << 8) | b; bits += 8; while (bits >= 5) { out += B32[(v >>> (bits - 5)) & 31]; bits -= 5; } } if (bits) out += B32[(v << (5 - bits)) & 31]; return out; };
fs.writeFileSync(credentials, JSON.stringify({ users: [{ id: 'gate-admin', email: 'gate-admin@example.test', name: 'Synthetic Gate Administrator', role: 'admin', tenantId: 'tenantGate',
  password: randomBytes(18).toString('base64url') + 'aA1!', totp: base32(randomBytes(20)) }] }), { mode: 0o600 });

const port = await freePort();
const origin = `http://127.0.0.1:${port}`;
const env = { ...process.env };
for (const k of Object.keys(env)) if (/SUPABASE|^SEED_|OPENAI|STRIPE|^TAXGUARD_|^VITE_|^DATABASE_URL$/i.test(k)) delete env[k];
Object.assign(env, { NODE_ENV: 'development', DISABLE_HMR: 'true', PORT: String(port), TAXGUARD_LISTEN_HOST: '127.0.0.1', E2E_CREDENTIALS_FILE: credentials,
  E2E_CONTROL_FILE: path.join(work, 'control.json'), E2E_PROFILE: 'default', TAXGUARD_DB_TEST_DIR: dbRoot, TAXGUARD_BUILD_COMMIT: 'abcdef123456' });
const server = spawn(process.execPath, ['node_modules/tsx/dist/cli.mjs', 'scripts/e2e/e2e-server.ts'], { env, stdio: ['ignore', 'pipe', 'pipe', 'ipc'] });
const log = fs.createWriteStream(path.join(work, 'server.log')); server.stdout.pipe(log); server.stderr.pipe(log);
let exited = false; server.on('exit', () => { exited = true; });
const stopServer = async () => { if (exited) return; try { server.send('stop'); } catch { /* ipc closed */ }
  await new Promise(r => { const t = setTimeout(() => { server.kill(); r(); }, 20_000); server.on('exit', () => { clearTimeout(t); r(); }); }); };

const pgBin = path.resolve('node_modules/@embedded-postgres/windows-x64/native/bin', process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');
const pgDir = () => fs.readdirSync(dbRoot).filter(n => n.startsWith('pg-')).map(n => path.join(dbRoot, n))[0];
let exitCode = 1;
try {
  const deadline = Date.now() + 240_000;
  for (;;) {
    if (exited) throw new Error('E2E server exited during start-up');
    try { if ((await fetch(origin + '/')).ok) break; } catch { /* starting */ }
    if (Date.now() > deadline) throw new Error('E2E server did not become ready');
    await new Promise(r => setTimeout(r, 1000));
  }
  const version = await (await fetch(origin + '/api/version')).json().catch(() => ({}));
  console.log(`backend ready at ${origin}; build commit reported: ${version.buildCommit ?? '(none)'}`);

  record('1 healthy isolated database', { result: 'READY', code: 0 }, await gate(origin, ['--timeout-ms=60000', '--interval-ms=1000']));
  record('2 commit identity mismatch', { result: 'COMMIT_MISMATCH', code: 1 }, await gate(origin, ['--expect-commit=0123456789abcdef', '--timeout-ms=10000']));
  const matching = await gate(origin, ['--expect-commit=abcdef1234567890abcdef1234567890abcdef12', '--timeout-ms=10000']);
  record('2b matching commit identity', { result: 'READY', code: 0 }, matching);

  const dir = pgDir();
  const opts = fs.readFileSync(path.join(dir, 'postmaster.opts'), 'utf8').trim();
  execFileSync(pgBin, ['-D', dir, '-m', 'immediate', '-w', 'stop'], { stdio: 'ignore', timeout: 60_000 });
  const live = await fetch(origin + '/api/health').then(r => r.status).catch(() => null);
  console.log(`PostgreSQL stopped; liveness /api/health -> ${live}`);
  const down = await gate(origin, ['--timeout-ms=8000', '--interval-ms=1000', '--request-timeout-ms=6000']);
  record('3 database unavailable', { result: 'NOT_READY', code: 1 }, down);
  results.push({ scenario: '3b liveness while database unavailable', expected: { http: 200 }, got: { http: live }, ok: live === 200 });
  console.log(`${live === 200 ? 'PASS' : 'FAIL'} 3b liveness stays up while readiness fails: ${live}`);

  // Restart PostgreSQL with its original options (port, listen address) two seconds into a polling gate run.
  const args = [...opts.matchAll(/"([^"]*)"/g)].map(m => m[1]).slice(1);
  const recovering = gate(origin, ['--timeout-ms=90000', '--interval-ms=1000', '--request-timeout-ms=6000']);
  await new Promise(r => setTimeout(r, 2000));
  const restarted = spawn(pgBin, ['-D', dir, '-w', 'start', '-o', args.filter(a => a !== '-D' && a !== dir).map(a => (/\s/.test(a) ? `"${a}"` : a)).join(' ')], { stdio: 'ignore', detached: false });
  await new Promise(r => restarted.on('exit', r));
  const rec = await recovering;
  record('4 recovering backend', { result: 'READY', code: 0 }, rec);
  if (!(rec.attempts > 1)) { results.push({ scenario: '4b recovery needed more than one attempt', ok: false, got: rec }); console.log('FAIL 4b expected several attempts'); }

  await stopServer();
  record('5 unreachable backend', { result: 'UNREACHABLE', code: 1 }, await gate(origin, ['--timeout-ms=3000', '--interval-ms=500']));
  exitCode = results.every(r => r.ok) ? 0 : 1;
} catch (e) {
  console.error('scenario run failed:', e.message);
  console.error(fs.existsSync(path.join(work, 'server.log')) ? fs.readFileSync(path.join(work, 'server.log'), 'utf8').slice(-2000) : '');
} finally {
  await stopServer();
  const dir = fs.existsSync(dbRoot) ? pgDir() : null;
  if (dir && fs.existsSync(path.join(dir, 'postmaster.pid'))) { try { execFileSync(pgBin, ['-D', dir, '-m', 'fast', '-w', 'stop'], { stdio: 'ignore', timeout: 60_000 }); } catch { /* already stopped */ } }
  fs.rmSync(work, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
}
console.log(JSON.stringify({ passed: results.filter(r => r.ok).length, total: results.length }));
process.exit(exitCode);
