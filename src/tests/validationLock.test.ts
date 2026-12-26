import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { foreignHeavy, heartbeat, isStale, lockPath, readLock, recoverStale, release, tryAcquire } from '../../scripts/validation-lock.mjs';

// Cooperative validation lock (Master Recovery 31.0 phase 01). Temporary lock directories only.
const dirs: string[] = [];
afterEach(() => { for (const d of dirs.splice(0)) fs.rmSync(d, { recursive: true, force: true }); });
const tempLock = () => { const d = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-lock-test-')); dirs.push(d); return lockPath(d); };
const owner = (pid: number, host = os.hostname()) => ({ label: 'test', pid, host, user: 'synthetic', worktree: '/w', branch: 'b', commit: 'c'.repeat(40) });

describe('validation lock', () => {
  it('admits one holder at a time and records owner identification and timestamps', () => {
    const file = tempLock();
    const a = tryAcquire(file, owner(process.pid), 'npm run test:e2e');
    expect(a).not.toBeNull();
    expect(tryAcquire(file, owner(process.pid), 'npm run test:db')).toBeNull();
    const held = readLock(file);
    expect(held).toMatchObject({ version: 1, owner: { label: 'test', pid: process.pid, branch: 'b' }, command: 'npm run test:e2e' });
    expect(Date.parse(held.acquiredAt)).not.toBeNaN();
    expect(Date.parse(held.heartbeatAt)).not.toBeNaN();
  });

  it('releases and refreshes only its own lock', () => {
    const file = tempLock();
    const a = tryAcquire(file, owner(process.pid), 'x')!;
    const impostor = { ...a, token: 'not-the-owner' };
    expect(heartbeat(file, impostor)).toBe(false);
    expect(release(file, impostor)).toBe(false);
    expect(fs.existsSync(file)).toBe(true);
    const later = new Date(Date.now() + 5000);
    expect(heartbeat(file, a, () => later)).toBe(true);
    expect(readLock(file).heartbeatAt).toBe(later.toISOString());
    expect(release(file, a)).toBe(true);
    expect(fs.existsSync(file)).toBe(false);
  });

  it('treats a live owner as held, and a dead owner or expired heartbeat as stale', () => {
    const now = Date.parse('2026-12-06T12:00:00Z');
    const fresh = { owner: owner(4242), heartbeatAt: new Date(now - 30_000).toISOString() };
    expect(isStale(fresh, { now, alive: () => true })).toBe(false);
    expect(isStale(fresh, { now, alive: () => false })).toBe(true);
    // Another host's pid cannot be checked here: only the heartbeat can make it stale.
    expect(isStale({ ...fresh, owner: owner(4242, 'other-host') }, { now, alive: () => false })).toBe(false);
    expect(isStale({ ...fresh, heartbeatAt: new Date(now - 11 * 60_000).toISOString() }, { now, alive: () => true })).toBe(true);
    expect(isStale(null)).toBe(false);
    expect(isStale({ unreadable: true })).toBe(false);
  });

  it('recovers a stale lock by moving it aside as evidence, and never touches a live one', () => {
    const file = tempLock();
    tryAcquire(file, owner(process.pid), 'live');
    expect(recoverStale(file)).toBeNull();
    expect(readLock(file).command).toBe('live');
    fs.unlinkSync(file);
    tryAcquire(file, owner(2 ** 30), 'dead owner'); // no such pid
    const evidence = recoverStale(file)!;
    expect(evidence).toMatch(/taxguard-validation\.lock\.stale-/);
    expect(readLock(evidence).command).toBe('dead owner');
    expect(fs.existsSync(file)).toBe(false);
    expect(tryAcquire(file, owner(process.pid), 'next')).not.toBeNull();
  });

  it('detects heavy validation runs from other agents but not its own process tree', () => {
    const procs = [
      { pid: 10, ppid: 1, cmd: 'cmd.exe /c npm run validate:locked' },
      { pid: 11, ppid: 10, cmd: 'node scripts/validation-lock.mjs run -- npx vitest run' },
      { pid: 12, ppid: 11, cmd: 'node node_modules/vitest/vitest.mjs run' },
      { pid: 20, ppid: 1, cmd: 'node scripts/e2e/run-e2e.mjs' },
      { pid: 21, ppid: 1, cmd: '"node" "D:\\Other\\node_modules\\vitest\\vitest.mjs" run -c vitest.db.config.ts' },
      { pid: 22, ppid: 1, cmd: 'node node_modules/vitest/vitest.mjs run --maxWorkers=3' },
      { pid: 30, ppid: 1, cmd: 'node server.cjs' },
      { pid: 31, ppid: 1, cmd: 'code --open vitest.config.ts' },
    ];
    expect(foreignHeavy(procs, 11).map(p => p.pid)).toEqual([20, 21, 22]);
  });
});
