#!/usr/bin/env node
// Cooperative machine-wide lock for resource-intensive TaxGuard validation (full unit, browser E2E and
// PostgreSQL suites). Every development agent on this machine shares one lock file, so heavy suites
// run one at a time instead of competing for CPU and disk and failing on timing.
//
//   node scripts/validation-lock.mjs run [--label=<who>] [--wait-ms=<n>] [--no-foreign-check] -- <command> [args...]
//   node scripts/validation-lock.mjs status
//   node scripts/validation-lock.mjs recover      # moves the lock aside only when its owner is provably gone
//
// The lock lives in TAXGUARD_VALIDATION_LOCK_DIR, or the OS temp directory by default. It records
// owner identification (label, pid, host, user, working tree, branch, commit), the command, and
// acquiredAt/heartbeatAt timestamps. The holder refreshes heartbeatAt every 15 s. A lock is stale only
// when its owner process is gone on this host, or its heartbeat is older than the stale threshold
// (default 10 min). Recovery renames a stale lock to `<lock>.stale-<time>` (kept as evidence) and never
// deletes a live owner's lock. Agents that do not use the lock are still detected: before starting,
// `run` waits while other TaxGuard vitest or browser E2E processes are running on the machine.
// It reads no environment secrets and prints no environment values.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { execFileSync, spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';

export const LOCK_NAME = 'taxguard-validation.lock';
export const EXIT_LOCK_TIMEOUT = 75;
export const EXIT_USAGE = 2;
const DEFAULT_STALE_MS = 10 * 60_000;
const HEARTBEAT_MS = 15_000;

export function lockPath(dir = process.env.TAXGUARD_VALIDATION_LOCK_DIR || os.tmpdir()) {
  return path.join(dir, LOCK_NAME);
}

function git(args, cwd) {
  try { return execFileSync('git', args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); } catch { return null; }
}

export function ownerIdentity({ label, cwd = process.cwd(), pid = process.pid } = {}) {
  return {
    label: label || 'unlabelled',
    pid,
    host: os.hostname(),
    user: (() => { try { return os.userInfo().username; } catch { return null; } })(),
    worktree: git(['rev-parse', '--show-toplevel'], cwd) || cwd,
    branch: git(['branch', '--show-current'], cwd),
    commit: git(['rev-parse', 'HEAD'], cwd),
  };
}

export function readLock(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return e.code === 'ENOENT' ? null : { unreadable: true }; }
}

/** Whether a pid is alive on this host. EPERM means it exists but belongs to another user. */
export function pidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
}

/** A lock is stale only when its owner is provably gone. Unknown or unreadable state is never stale. */
export function isStale(lock, { now = Date.now(), staleMs = DEFAULT_STALE_MS, host = os.hostname(), alive = pidAlive } = {}) {
  if (!lock || lock.unreadable) return false;
  const beat = Date.parse(lock.heartbeatAt);
  if (Number.isFinite(beat) && now - beat > staleMs) return true;
  return lock.owner?.host === host && !alive(lock.owner?.pid);
}

function writeAtomic(file, data) {
  const tmp = `${file}.${process.pid}.${randomBytes(4).toString('hex')}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n');
  fs.renameSync(tmp, file);
}

/** Try once to take the lock. Returns the held lock record, or null when someone else holds it. */
export function tryAcquire(file, owner, command, { now = () => new Date() } = {}) {
  const record = { version: 1, token: randomBytes(12).toString('hex'), owner, command, acquiredAt: now().toISOString(), heartbeatAt: now().toISOString() };
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let fd;
  try { fd = fs.openSync(file, 'wx'); } catch (e) { if (e.code === 'EEXIST') return null; throw e; }
  try { fs.writeSync(fd, JSON.stringify(record, null, 2) + '\n'); } finally { fs.closeSync(fd); }
  return record;
}

/** Move a stale lock aside, keeping it as evidence. Returns the evidence path, or null if not stale. */
export function recoverStale(file, opts = {}) {
  const lock = readLock(file);
  if (!isStale(lock, opts)) return null;
  const evidence = `${file}.stale-${new Date().toISOString().replace(/[:.]/g, '')}-${process.pid}`;
  try { fs.renameSync(file, evidence); } catch (e) { if (e.code === 'ENOENT') return null; throw e; }
  // Another process may have replaced the stale lock between our read and the rename. If the moved
  // record is not the one judged stale, put it back untouched.
  const moved = readLock(evidence);
  if (moved?.token !== lock.token) {
    try { fs.linkSync(evidence, file); fs.unlinkSync(evidence); } catch { /* a newer lock now exists; keep evidence */ }
    return null;
  }
  return evidence;
}

export function heartbeat(file, record, now = () => new Date()) {
  const current = readLock(file);
  if (current?.token !== record.token) return false; // lost the lock: never overwrite another owner
  record.heartbeatAt = now().toISOString();
  writeAtomic(file, record);
  return true;
}

/** Release only our own lock. */
export function release(file, record) {
  const current = readLock(file);
  if (current?.token !== record.token) return false;
  fs.unlinkSync(file);
  return true;
}

const HEAVY = [/[\\/]run-e2e\.mjs\b/, /\brun-e2e\.mjs\b/, /vitest(?:\.mjs)?["']?\s+run\b/, /\bvitest\.(?:db|e2e)\.config\b/];

/**
 * Heavy TaxGuard validation processes not belonging to us: any vitest run or browser E2E runner
 * whose pid is not ours or one of our ancestors.
 */
export function foreignHeavy(processes, selfPid = process.pid) {
  const byPid = new Map(processes.map(p => [p.pid, p]));
  const ancestors = new Set();
  for (let p = byPid.get(selfPid), guard = 0; p && guard < 64; p = byPid.get(p.ppid), guard++) ancestors.add(p.pid);
  ancestors.add(selfPid);
  const descendants = new Set([selfPid]);
  for (let grew = true; grew;) {
    grew = false;
    for (const p of processes) if (descendants.has(p.ppid) && !descendants.has(p.pid)) { descendants.add(p.pid); grew = true; }
  }
  return processes.filter(p => !ancestors.has(p.pid) && !descendants.has(p.pid) && p.cmd && HEAVY.some(re => re.test(p.cmd))
    && !/validation-lock\.mjs/.test(p.cmd));
}

export function listProcesses() {
  try {
    if (process.platform === 'win32') {
      const out = execFileSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command',
        'Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,CommandLine | ConvertTo-Json -Compress'],
      { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
      return [].concat(JSON.parse(out) || []).map(p => ({ pid: p.ProcessId, ppid: p.ParentProcessId, cmd: p.CommandLine || '' }));
    }
    const out = execFileSync('ps', ['-eo', 'pid=,ppid=,args='], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
    return out.split('\n').map(l => l.trim().match(/^(\d+)\s+(\d+)\s+(.*)$/)).filter(Boolean).map(m => ({ pid: +m[1], ppid: +m[2], cmd: m[3] }));
  } catch { return []; }
}

const sleep = ms => new Promise(r => setTimeout(r, ms));
const log = msg => process.stderr.write(`[validation-lock] ${msg}\n`);
const summary = r => r && !r.unreadable ? `${r.owner?.label} pid ${r.owner?.pid} on ${r.owner?.host} (${r.owner?.branch || '?'} @ ${(r.owner?.commit || '?').slice(0, 8)}) since ${r.acquiredAt}, heartbeat ${r.heartbeatAt}` : 'unreadable lock record';

function parseArgs(argv) {
  const sep = argv.indexOf('--');
  const opts = sep === -1 ? argv : argv.slice(0, sep);
  const command = sep === -1 ? [] : argv.slice(sep + 1);
  const get = name => opts.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const waitMs = get('wait-ms') === undefined ? 4 * 60 * 60_000 : Number(get('wait-ms'));
  const staleMs = get('stale-ms') === undefined ? DEFAULT_STALE_MS : Number(get('stale-ms'));
  if (!Number.isFinite(waitMs) || waitMs < 0 || !Number.isFinite(staleMs) || staleMs < 60_000) throw new Error('USAGE');
  return { action: opts[0], label: get('label'), waitMs, staleMs, foreignCheck: !opts.includes('--no-foreign-check'), command };
}

async function main(argv) {
  const usage = () => { log('usage: run [--label=] [--wait-ms=] [--stale-ms=>=60000] [--no-foreign-check] -- <command...> | status | recover'); return EXIT_USAGE; };
  let args;
  try { args = parseArgs(argv); } catch { return usage(); }
  const file = lockPath();
  if (args.action === 'status') {
    const lock = readLock(file);
    const foreign = foreignHeavy(listProcesses());
    process.stdout.write(JSON.stringify({ lock: file, held: Boolean(lock), stale: isStale(lock, { staleMs: args.staleMs }), owner: lock?.owner ?? null, command: lock?.command ?? null,
      acquiredAt: lock?.acquiredAt ?? null, heartbeatAt: lock?.heartbeatAt ?? null, otherHeavyProcesses: foreign.map(p => ({ pid: p.pid, cmd: p.cmd.slice(0, 160) })) }, null, 2) + '\n');
    return 0;
  }
  if (args.action === 'recover') {
    const evidence = recoverStale(file, { staleMs: args.staleMs });
    log(evidence ? `stale lock moved to ${evidence}` : 'no stale lock: nothing changed');
    return 0;
  }
  if (args.action !== 'run' || args.command.length === 0) return usage();

  const owner = ownerIdentity({ label: args.label });
  const deadline = Date.now() + args.waitMs;
  let record = null, lastNote = '';
  while (!record) {
    const evidence = recoverStale(file, { staleMs: args.staleMs });
    if (evidence) log(`recovered stale lock (kept as ${evidence})`);
    record = tryAcquire(file, owner, args.command.join(' '));
    if (record && args.foreignCheck) {
      const foreign = foreignHeavy(listProcesses());
      if (foreign.length) {
        release(file, record); record = null;
        const note = `waiting: ${foreign.length} heavy validation process(es) from another agent are running (pids ${foreign.map(p => p.pid).slice(0, 8).join(', ')})`;
        if (note !== lastNote) { log(note); lastNote = note; }
      }
    } else if (!record) {
      const note = `waiting for lock held by ${summary(readLock(file))}`;
      if (note !== lastNote) { log(note); lastNote = note; }
    }
    if (record) break;
    if (Date.now() >= deadline) { log('gave up waiting for the validation lock'); return EXIT_LOCK_TIMEOUT; }
    await sleep(Math.min(15_000, Math.max(0, deadline - Date.now())) || 1);
  }
  log(`acquired ${file} for ${owner.label} (${owner.branch || '?'} @ ${(owner.commit || '?').slice(0, 8)})`);
  const timer = setInterval(() => { if (!heartbeat(file, record)) log('WARNING: lock record changed under us; another agent recovered it'); }, HEARTBEAT_MS);
  const child = spawn(args.command[0], args.command.slice(1), { stdio: 'inherit', shell: process.platform === 'win32' });
  const forward = sig => { try { child.kill(sig); } catch { /* already gone */ } };
  process.on('SIGINT', forward); process.on('SIGTERM', forward);
  const code = await new Promise(resolve => {
    child.on('error', () => resolve(127));
    child.on('exit', (c, sig) => resolve(c ?? (sig ? 1 : 0)));
  });
  clearInterval(timer);
  log(release(file, record) ? 'released' : 'lock was no longer ours at exit; left untouched');
  return code;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  main(process.argv.slice(2)).then(code => process.exit(code), () => process.exit(1));
}
