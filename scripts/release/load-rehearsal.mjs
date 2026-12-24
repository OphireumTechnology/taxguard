#!/usr/bin/env node
/**
 * npm run test:load -- <report.json>: measures the local synthetic server (never a hosted one) for about a minute.
 *
 * The first call starts scripts/e2e/run-e2e.mjs, which starts the real server with a throw-away PostgreSQL on this
 * computer and then runs this file again against it. Server, load and database share one computer and PostgreSQL runs
 * without fsync, so the numbers compare versions and find limits; they do not predict a hosted environment.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (!process.env.E2E_ORIGIN) {
  const target = path.resolve(process.argv[2] ?? 'load-report.json');
  const run = spawnSync(process.execPath, ['scripts/e2e/run-e2e.mjs'], { stdio: 'inherit',
    env: { ...process.env, E2E_PROFILES: 'default', E2E_BUILT_SITE: '', E2E_RUN_SCRIPT: 'scripts/release/load-rehearsal.mjs', LOAD_REPORT: target } });
  process.exit(run.status ?? 1);
}

const { api, apiLogin, control, C, T, ORIGIN } = await import('../../src/tests-e2e/helpers.ts');
const c = control();
const hook = (name, body = {}) => fetch(`${c.origin}/e2e/${name}`, { method: 'POST', headers: { apikey: c.key, 'content-type': 'application/json' }, body: JSON.stringify(body) }).then(r => r.json());
const rpc = async (name, args) => { const r = await fetch(`${c.origin}/rest/v1/rpc/${name}`, { method: 'POST', headers: { apikey: c.key, 'content-type': 'application/json' }, body: JSON.stringify(args) }); const body = await r.json(); if (!r.ok) throw new Error(`${name}: ${body.message}`); return body; };
const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
const percentile = (sorted, p) => sorted.length ? Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))]) : null;
const summary = (times, statuses) => { const s = [...times].sort((a, b) => a - b); return { requests: s.length, p50Ms: percentile(s, .5), p95Ms: percentile(s, .95), p99Ms: percentile(s, .99), maxMs: Math.round(s.at(-1) ?? 0), statuses }; };
const count = (statuses, status) => { statuses[status] = (statuses[status] ?? 0) + 1; };

const names = ['e2e-mgr', 'e2e-acct', 'e2e-client', 'e2e-admin'];
const [mgr, acct, client, admin] = await Promise.all(names.map(apiLogin));
const reads = [[mgr, '/api/practice/clients'], [mgr, '/api/practice/summary'], [mgr, '/api/cases'], [mgr, '/api/practice/notifications'], [acct, '/api/practice/my-work'],
  [mgr, `/api/practice/clients/${C}`], [mgr, `/api/vault/clients/${C}/documents`], [client, `/api/vault/clients/${C}/documents`], [client, `/api/billing/clients/${C}/invoices`]];
for (const [token, url] of reads) { const r = await api(token, 'GET', url); if (r.status !== 200) throw new Error(`${url} answered ${r.status}`); } // measure working routes only

const report = { startedAt: new Date().toISOString(), computer: { cpu: os.cpus()[0].model.trim(), threads: os.cpus().length, memoryGb: Math.round(os.totalmem() / 2 ** 30), node: process.version }, steps: {} };
const problems = [];
const expect = (ok, text) => { if (!ok) problems.push(text); };

/** `users` clients send one request after the other for `ms` milliseconds. */
async function load(users, ms, during) {
  const times = [], statuses = {}, byRoute = {}, before = await hook('usage'), started = performance.now(); let n = 0;
  const one = async () => { while (performance.now() - started < ms) {
    const [token, url] = reads[n++ % reads.length], t0 = performance.now(); let status;
    try { status = (await api(token, 'GET', url)).status; } catch { status = 'no answer'; }
    const took = performance.now() - t0; times.push(took); count(statuses, status); (byRoute[url.replace(C, ':client')] ??= []).push(took);
  } };
  const extra = during?.(); await Promise.all(Array.from({ length: users }, one)); const result = await extra;
  const seconds = (performance.now() - started) / 1000, after = await hook('usage');
  return { users, seconds: +seconds.toFixed(1), perSecond: Math.round(times.length / seconds), ...summary(times, statuses), serverCpuPercent: Math.round((after.cpuMs - before.cpuMs) / seconds / 10),
    rssMb: after.rssMb, heapMb: after.heapMb, connections: after.connections, slowestRoutes: Object.entries(byRoute).map(([route, v]) => ({ route, p95Ms: percentile(v.sort((a, b) => a - b), .95) })).sort((a, b) => b.p95Ms - a.p95Ms).slice(0, 3), ...(result ? { result } : {}) };
}

for (const users of [1, 10, 50, 150]) {
  const step = report.steps[`concurrentUsers${users}`] = await load(users, 6000);
  expect(Object.keys(step.statuses).join() === '200', `${users} users: answers other than 200: ${JSON.stringify(step.statuses)}`);
}

// The same request sent 40 times at once creates one invoice.
{
  const before = (await api(mgr, 'GET', `/api/billing/clients/${C}/invoices`)).body.items.length, statuses = {}, ids = new Set(), t0 = performance.now();
  await Promise.all(Array.from({ length: 40 }, async () => { const r = await api(mgr, 'POST', `/api/billing/clients/${C}/invoices`, { dueDate: '2026-12-31' }, 'load-duplicate-invoice'); count(statuses, r.status); if (r.body?.invoiceId) ids.add(r.body.invoiceId); }));
  const created = (await api(mgr, 'GET', `/api/billing/clients/${C}/invoices`)).body.items.length - before;
  report.steps.duplicateSubmissions = { sent: 40, created, distinctIds: ids.size, ms: Math.round(performance.now() - t0), statuses };
  expect(created === 1 && ids.size === 1, `duplicate submissions created ${created} invoices`);
}

// Six uploads just below the 25 MB limit at once, then one above it.
{
  const created = (await api(mgr, 'POST', `/api/practice/clients/${C}/engagements`, { title: 'Synthetic load engagement', type: 'tax_preparation', taxYears: [2025] })).body;
  await api(mgr, 'POST', `/api/practice/clients/${C}/engagements/${created.engagementId}/status`, { status: 'active', version: 1 });
  const targets = (await api(client, 'GET', `/api/vault/clients/${C}/upload-targets`)).body.items; const target = targets[0]; if (!target) throw new Error('no engagement accepts uploads');
  const send = async (bytes, key) => { const body = Buffer.alloc(bytes, 32); body.write('%PDF-1.4\n'); body.write(key, 20); body.write('\n%%EOF', bytes - 6); const t0 = performance.now();
    const query = new URLSearchParams({ engagementId: target.engagementId, taxYear: String(target.taxYear ?? target.taxYears?.[0] ?? 2025), category: 'income', fileName: key + '.pdf' });
    const r = await fetch(`${ORIGIN}/api/vault/clients/${C}/documents?${query}`, { method: 'POST', headers: { authorization: `Bearer ${client}`, 'content-type': 'application/pdf', 'idempotency-key': key }, body });
    await r.text(); return [r.status, performance.now() - t0]; };
  const before = await hook('usage'), done = await Promise.all(Array.from({ length: 6 }, (_, i) => send(24 * 1048576, `load-upload-${i}`))), after = await hook('usage'), statuses = {};
  for (const [status] of done) count(statuses, status);
  const [tooLarge] = await send(26 * 1048576, 'load-upload-too-large');
  report.steps.largeUploads = { files: 6, megabytesEach: 24, ...summary(done.map(d => d[1]), statuses), rssBeforeMb: before.rssMb, rssAfterMb: after.rssMb, above25Mb: tooLarge };
  expect(Object.keys(statuses).join() === '201', `large uploads: ${JSON.stringify(statuses)}`); expect(tooLarge === 413, `a 26 MB upload answered ${tooLarge}`);
}

// 300 jobs, eight workers: every job is finished once.
{
  const jobs = 300, statuses = {}, t0 = performance.now(); let next = 0;
  await Promise.all(Array.from({ length: 10 }, async () => { while (next < jobs) { const i = next++; count(statuses, (await api(admin, 'POST', '/api/jobs', { jobType: 'REPORT_GENERATION', payload: { report: 'load-' + i } }, 'load-job-key-' + i)).status); } }));
  const queued = performance.now(), finished = [];
  await Promise.all(Array.from({ length: 8 }, async (_, w) => { for (;;) { const job = await rpc('taxguard_job_claim', { p_tenant: T, p_worker: 'load-' + w, p_lease_seconds: 60 }); if (!job) return;
    await rpc('taxguard_job_complete', { p_tenant: T, p_job: job.id, p_worker: 'load-' + w, p_lease_token: job.leaseToken }); finished.push(job.id); } }));
  const seconds = (performance.now() - queued) / 1000;
  report.steps.queue = { jobs, statuses, enqueuePerSecond: Math.round(jobs / ((queued - t0) / 1000)), workers: 8, completed: finished.length, distinct: new Set(finished).size, completedPerSecond: Math.round(finished.length / seconds) };
  expect(finished.length === jobs && new Set(finished).size === jobs, `queue finished ${finished.length} of ${jobs}`);
}

// Every database connection taken for two seconds: requests wait and then succeed.
{
  const step = report.steps.connectionsExhausted = await load(30, 5000, async () => { await wait(1000); return hook('hold-connections', { ms: 2000 }); });
  expect(Object.keys(step.statuses).join() === '200', `connections exhausted: ${JSON.stringify(step.statuses)}`);
}

// Every database connection cut while requests run: how many fail, and how soon do answers return?
{
  let cutAt = 0, firstGood = 0, lastBad = 0;
  const step = report.steps.databaseInterruption = await load(20, 6000, async () => { await wait(2000); const r = await hook('cut-connections'); cutAt = performance.now();
    while (performance.now() - cutAt < 3500) { let ok = false; try { ok = (await api(mgr, 'GET', '/api/practice/clients')).status === 200; } catch {} if (ok) firstGood ||= performance.now(); else lastBad = performance.now(); await wait(25); }
    return { ...r, answersAgainAfterMs: firstGood ? Math.round(firstGood - cutAt) : null, lastFailureAfterMs: lastBad ? Math.round(lastBad - cutAt) : 0 }; });
  expect(step.result.answersAgainAfterMs !== null, 'no answers after the interruption');
  const after = await load(20, 2000); expect(Object.keys(after.statuses).join() === '200', `after the interruption: ${JSON.stringify(after.statuses)}`);
  step.afterwards = { requests: after.requests, statuses: after.statuses };
}

// Four equal rounds of work: memory in use after each. A leak would add about the same amount every round.
{
  const heapAfterRoundMb = []; let requests = 0;
  for (let round = 0; round < 4; round++) { const r = await load(50, 6000); requests += r.requests; expect(Object.keys(r.statuses).join() === '200', `memory round: ${JSON.stringify(r.statuses)}`); heapAfterRoundMb.push((await hook('usage', { collect: true })).heapMb); }
  const growthMb = heapAfterRoundMb[3] - heapAfterRoundMb[0]; report.steps.memory = { rounds: 4, requests, heapAfterRoundMb, growthMb };
  expect(growthMb < 30, `memory in use grew by ${growthMb} MB over three rounds`);
}

report.finishedAt = new Date().toISOString(); report.problems = problems;
fs.writeFileSync(process.env.LOAD_REPORT, JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify(report, null, 1));
process.exit(problems.length ? 1 : 0);
