// Release readiness gate (audit finding 3).
//
// Railway's healthcheckPath stays /api/health: a lightweight liveness check that must not depend on the database, so a
// dependency outage never blocks a restart. Promotion of a deployed revision is a separate decision: it must require
// the readiness endpoint, /api/ready, which answers 200 {"status":"ready"} only when the mandatory dependencies
// (database connectivity, schema readiness including the registration schema, and the identity provider) are ready
// (src/server/observability/health.ts isReady). This gate polls /api/ready until it is ready or a bounded deadline
// passes.
//
// Safe output only: the result, the HTTP status, attempt count and elapsed time, and the endpoint's origin and path.
// The response body is never printed (only its "status" field is read), no headers or credentials are sent.
//
// Usage: node scripts/release/readiness-gate.mjs <base-url> [--timeout-ms=60000] [--request-timeout-ms=5000]
//        [--interval-ms=2000] [--expect-commit=<sha>]
//   exit 0 READY; exit 1 NOT_READY | TIMEOUT | UNREACHABLE | INVALID_RESPONSE | COMMIT_MISMATCH; exit 2 usage error.
// Only https:// URLs, or http:// on a loopback host for local testing, are accepted.

import { pathToFileURL } from 'node:url';

const LIMITS = { timeoutMs: [1000, 600000], requestTimeoutMs: [500, 30000], intervalMs: [100, 60000] };
const DEFAULTS = { timeoutMs: 60000, requestTimeoutMs: 5000, intervalMs: 2000 };

export class UsageError extends Error {}

export function parseTarget(raw) {
  let url;
  try { url = new URL(raw); } catch { throw new UsageError('A base URL is required, for example https://api.example.com'); }
  const loopback = ['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname);
  if (url.protocol !== 'https:' && !(url.protocol === 'http:' && loopback)) throw new UsageError('Only https URLs (or http on a loopback host) are accepted.');
  if (url.username || url.password) throw new UsageError('Credentials in the URL are not accepted.');
  return new URL('/api/ready', url.origin);
}

function bounded(name, value) {
  const [min, max] = LIMITS[name];
  if (!Number.isInteger(value) || value < min || value > max) throw new UsageError(`${name} must be an integer between ${min} and ${max}.`);
  return value;
}

/** One request to /api/ready. Returns a classification only. */
async function probeOnce(readyUrl, requestTimeoutMs, fetchImpl) {
  let response;
  try {
    response = await fetchImpl(readyUrl, { method: 'GET', redirect: 'manual', headers: { accept: 'application/json' }, signal: AbortSignal.timeout(requestTimeoutMs) });
  } catch (error) {
    return { result: error?.name === 'TimeoutError' || error?.name === 'AbortError' ? 'TIMEOUT' : 'UNREACHABLE', httpStatus: null };
  }
  let status = null;
  try {
    const text = await response.text();
    if (text.length <= 4096) { const body = JSON.parse(text); status = typeof body?.status === 'string' ? body.status : null; }
  } catch { status = null; }
  if (response.status === 200 && status === 'ready') return { result: 'READY', httpStatus: 200 };
  if (response.status === 503 && (status === 'not_ready' || status === 'degraded')) return { result: 'NOT_READY', httpStatus: 503 };
  return { result: 'INVALID_RESPONSE', httpStatus: response.status };
}

async function commitMatches(readyUrl, expected, requestTimeoutMs, fetchImpl) {
  try {
    const r = await fetchImpl(new URL('/api/version', readyUrl.origin), { redirect: 'manual', signal: AbortSignal.timeout(requestTimeoutMs) });
    const text = await r.text();
    const commit = text.length <= 4096 ? JSON.parse(text)?.buildCommit : null;
    return typeof commit === 'string' && commit.length >= 7 && expected.toLowerCase().startsWith(commit.toLowerCase());
  } catch { return false; }
}

/**
 * Polls /api/ready until READY or the overall deadline. The last non-ready classification is reported on failure.
 * fetchImpl and now/sleep are injectable for tests.
 */
export async function checkReadiness(baseUrl, options = {}, deps = {}) {
  const fetchImpl = deps.fetch ?? fetch;
  const now = deps.now ?? (() => Date.now());
  const sleep = deps.sleep ?? (ms => new Promise(r => setTimeout(r, ms)));
  const readyUrl = parseTarget(baseUrl);
  const timeoutMs = bounded('timeoutMs', options.timeoutMs ?? DEFAULTS.timeoutMs);
  const requestTimeoutMs = bounded('requestTimeoutMs', options.requestTimeoutMs ?? DEFAULTS.requestTimeoutMs);
  const intervalMs = bounded('intervalMs', options.intervalMs ?? DEFAULTS.intervalMs);
  if (options.expectCommit !== undefined && !/^[0-9a-f]{7,40}$/i.test(options.expectCommit)) throw new UsageError('expect-commit must be a 7-40 character hex commit.');
  const started = now();
  let attempts = 0; let last = { result: 'TIMEOUT', httpStatus: null };
  while (true) {
    const remaining = timeoutMs - (now() - started);
    if (remaining <= 0) break;
    attempts += 1;
    const clipped = remaining < requestTimeoutMs;
    const probe = await probeOnce(readyUrl, Math.min(requestTimeoutMs, Math.max(remaining, 1)), fetchImpl);
    // A request cut short by the overall deadline that then times out says nothing new about the service: keep the
    // last answer it actually gave (NOT_READY, INVALID_RESPONSE, ...) instead of reporting TIMEOUT. Never upgrades.
    if (!(clipped && probe.result === 'TIMEOUT' && attempts > 1)) last = probe;
    if (last.result === 'READY') break;
    if (timeoutMs - (now() - started) <= intervalMs) break;
    await sleep(intervalMs);
  }
  let result = last.result;
  if (result === 'READY' && options.expectCommit && !(await commitMatches(readyUrl, options.expectCommit, requestTimeoutMs, fetchImpl))) result = 'COMMIT_MISMATCH';
  return { result, httpStatus: last.httpStatus, attempts, elapsedMs: now() - started, endpoint: readyUrl.origin + readyUrl.pathname };
}

function parseArgs(argv) {
  const out = { options: {} };
  for (const a of argv) {
    const m = /^--(timeout-ms|request-timeout-ms|interval-ms|expect-commit)=(.+)$/.exec(a);
    if (m) {
      const key = { 'timeout-ms': 'timeoutMs', 'request-timeout-ms': 'requestTimeoutMs', 'interval-ms': 'intervalMs', 'expect-commit': 'expectCommit' }[m[1]];
      out.options[key] = key === 'expectCommit' ? m[2] : Number(m[2]);
    } else if (!a.startsWith('--') && !out.base) out.base = a;
    else throw new UsageError('Unknown argument.');
  }
  if (!out.base) throw new UsageError('A base URL is required.');
  return out;
}

const invokedDirectly = Boolean(process.argv[1]) && import.meta.url === pathToFileURL(process.argv[1]).href;
if (invokedDirectly) {
  try {
    const { base, options } = parseArgs(process.argv.slice(2));
    const report = await checkReadiness(base, options);
    console.log(JSON.stringify(report));
    process.exit(report.result === 'READY' ? 0 : 1);
  } catch (error) {
    console.error(JSON.stringify({ result: 'USAGE_ERROR', message: error instanceof UsageError ? error.message : 'Unexpected error.' }));
    process.exit(2);
  }
}
