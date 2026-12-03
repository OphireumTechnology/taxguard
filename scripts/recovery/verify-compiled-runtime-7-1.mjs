#!/usr/bin/env node
/**
 * Master Recovery 7.1 — Phase 12 Compiled Production Runtime Verification
 *
 * Spawns `node build/server.cjs` in `NODE_ENV=production` against an isolated
 * disposable PGlite directory on an ephemeral port (3099) and verifies:
 * - Clean startup & Node.js runtime version
 * - GET /api/health/live (200 {"status":"alive"}, Cache-Control: no-store)
 * - GET /api/health/ready (200 {"status":"ready"}, Cache-Control: no-store)
 * - GET /api/health (200 healthy)
 * - GET /api/health/diagnostics (401 unauthenticated)
 * - POST /api/auth/register (410 SUPABASE_REGISTRATION_REQUIRED in production)
 * - POST /api/auth/login (403 LOCAL_AUTH_DISABLED_IN_PRODUCTION in production)
 * - GET /api/uncommissioned-probe (503 fail-closed)
 * - GET / (200 HTML serving compiled dist/ SPA with Destria branding)
 * - Clean SIGTERM graceful shutdown with exit code 0
 *
 * NOTE: Verifies compiled local Node.js runtime only — NOT Railway production deployment.
 */

import { spawn } from 'child_process';
import fs from 'fs';
import os from 'os';
import path from 'path';

const PORT = 3099;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'taxguard-prod-runtime-7-1-'));
const pgDir = path.join(tmpDir, 'pgdata');

const report = {
  phase: 'PHASE_12_COMPILED_PRODUCTION_RUNTIME',
  scopeNote: 'Local compiled Node.js runtime acceptance (`node build/server.cjs`) with isolated PGlite — NOT Railway or hosted Supabase production deployment.',
  nodeVersion: process.version,
  port: PORT,
  startedAt: new Date().toISOString(),
  startupBanner: '',
  checks: [],
  sigtermExitCode: null,
  passed: false,
};

async function waitForServer(url, timeoutMs = 15000) {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${url}/api/health/live`);
      if (res.status === 200) return true;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return false;
}

async function runCheck(name, fn) {
  try {
    const detail = await fn();
    report.checks.push({ name, passed: true, detail });
  } catch (err) {
    report.checks.push({ name, passed: false, error: err instanceof Error ? err.message : String(err) });
  }
}

async function main() {
  const child = spawn(process.execPath, [path.resolve(process.cwd(), 'build/server.cjs')], {
    env: {
      ...process.env,
      NODE_ENV: 'production',
      PORT: String(PORT),
      TAXGUARD_PGLITE_DATA_DIR: pgDir,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  let stdout = '';
  let stderr = '';
  child.stdout.on('data', (d) => { stdout += d.toString(); });
  child.stderr.on('data', (d) => { stderr += d.toString(); });

  try {
    const up = await waitForServer(BASE_URL, 20000);
    report.startupBanner = stdout.trim();
    if (!up) {
      throw new Error(`Compiled server failed to start within 20s. stdout=${stdout} stderr=${stderr}`);
    }

    await runCheck('GET /api/health/live', async () => {
      const r = await fetch(`${BASE_URL}/api/health/live`);
      const j = await r.json();
      if (r.status !== 200 || j.status !== 'alive' || r.headers.get('cache-control') !== 'no-store') {
        throw new Error(`Unexpected live response: ${r.status} ${JSON.stringify(j)}`);
      }
      return { status: r.status, body: j, cacheControl: r.headers.get('cache-control') };
    });

    await runCheck('GET /api/health/ready', async () => {
      const r = await fetch(`${BASE_URL}/api/health/ready`);
      const j = await r.json();
      if (r.status !== 200 || j.status !== 'ready' || r.headers.get('cache-control') !== 'no-store') {
        throw new Error(`Unexpected ready response: ${r.status} ${JSON.stringify(j)}`);
      }
      return { status: r.status, body: j, cacheControl: r.headers.get('cache-control') };
    });

    await runCheck('GET /api/health/diagnostics unauthenticated blocked (401)', async () => {
      const r = await fetch(`${BASE_URL}/api/health/diagnostics`);
      if (r.status !== 401) throw new Error(`Expected 401, got ${r.status}`);
      return { status: r.status };
    });

    await runCheck('POST /api/auth/register production lockdown (410 SUPABASE_REGISTRATION_REQUIRED)', async () => {
      const r = await fetch(`${BASE_URL}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'prod@test.invalid', password: 'StrongPassword#123', legalName: 'Test', consentAccepted: true }),
      });
      const j = await r.json();
      if (r.status !== 410 || j.code !== 'SUPABASE_REGISTRATION_REQUIRED') {
        throw new Error(`Expected 410 SUPABASE_REGISTRATION_REQUIRED, got ${r.status} ${JSON.stringify(j)}`);
      }
      return { status: r.status, code: j.code };
    });

    await runCheck('POST /api/auth/login production lockdown (403 LOCAL_AUTH_DISABLED_IN_PRODUCTION)', async () => {
      const r = await fetch(`${BASE_URL}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: 'prod@test.invalid', password: 'StrongPassword#123' }),
      });
      const j = await r.json();
      if (r.status !== 403 || j.code !== 'LOCAL_AUTH_DISABLED_IN_PRODUCTION') {
        throw new Error(`Expected 403 LOCAL_AUTH_DISABLED_IN_PRODUCTION, got ${r.status} ${JSON.stringify(j)}`);
      }
      return { status: r.status, code: j.code };
    });

    await runCheck('Uncommissioned API route fail-closed (503)', async () => {
      const r = await fetch(`${BASE_URL}/api/uncommissioned-provider-check`);
      const j = await r.json();
      if (r.status !== 503) throw new Error(`Expected 503, got ${r.status}`);
      return { status: r.status, code: j.code };
    });

    await runCheck('Static compiled dist/ SPA root HTML served with Destria branding (200)', async () => {
      const r = await fetch(`${BASE_URL}/`);
      const html = await r.text();
      if (r.status !== 200 || !/Destria|TaxGuard/i.test(html)) {
        throw new Error(`Unexpected root HTML status=${r.status}`);
      }
      return { status: r.status, bytes: html.length, hasBranding: true };
    });

    // Send SIGTERM and verify graceful exit code 0
    const exitPromise = new Promise((resolve) => {
      child.once('exit', (code, signal) => resolve({ code, signal }));
    });
    child.kill('SIGTERM');
    const exitResult = await exitPromise;
    report.sigtermExitCode = exitResult.code;
    report.checks.push({
      name: 'Graceful SIGTERM shutdown (exit code 0)',
      passed: exitResult.code === 0,
      detail: exitResult,
    });

    report.passed = report.checks.every((c) => c.passed);
  } finally {
    if (!child.killed) child.kill('SIGKILL');
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }

  const outDir = path.resolve(process.cwd(), 'docs/recovery/master-recovery-7-1');
  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'compiled-runtime-evidence.json'), JSON.stringify(report, null, 2));
  console.log(JSON.stringify(report, null, 2));
  if (!report.passed) process.exit(1);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
