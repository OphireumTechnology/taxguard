import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { asked, outcome, resume, testCounts, todo, verdict } from '../../scripts/release/verification-manifest.mjs';

const suites = [{ name: 'unit', command: 'u' }, { name: 'database', command: 'd' }, { name: 'browser', command: 'b' }];
const options = { commit: 'aaa', environment: { node: 'x' }, suites, now: 't1' };
const interrupted = () => { const r: any = resume(null, options); Object.assign(r.suites.unit, { status: 'PASSED', log: 'unit.log' }); Object.assign(r.suites.database, { status: 'FAILED', exitCode: 1 }); Object.assign(r.suites.browser, { status: 'RUNNING', startedAt: 't0' }); return r; };

describe('recoverable verification record', () => {
  it('starts with every suite pending', () => { expect(todo(resume(null, options))).toEqual(['unit', 'database', 'browser']); });
  it('after an interruption keeps results and repeats only the suite that was running', () => {
    const r: any = resume(interrupted(), { ...options, now: 't2' });
    expect(todo(r)).toEqual(['browser']);
    expect(r.suites.unit).toMatchObject({ status: 'PASSED', log: 'unit.log' });
    expect(r.suites.browser.attempts).toEqual([expect.objectContaining({ status: 'INCOMPLETE', startedAt: 't0' })]);
    expect(r.resumedAt).toEqual(['t2']);
  });
  it('does not repeat a failed suite silently, and keeps its failure when asked to repeat it', () => {
    expect(resume(interrupted(), options).suites.database.status).toBe('FAILED');
    const r: any = resume(interrupted(), { ...options, only: ['database'] });
    expect(r.suites.database).toMatchObject({ status: 'PENDING', attempts: [expect.objectContaining({ status: 'FAILED', exitCode: 1 })] });
    r.suites.database.status = 'PASSED';
    expect(verdict(r).failedBefore).toBe(1);
  });
  it('a suite that judges the evidence of another one is repeated with it, and keeps its earlier answer', () => {
    const judged = [...suites, { name: 'report', command: 'r', judges: ['database', 'browser'] }], all = { ...options, suites: judged };
    const r: any = resume(null, all); for (const s of Object.values<any>(r.suites)) Object.assign(s, { status: 'PASSED' }); r.suites.database.status = 'FAILED'; r.suites.report.status = 'FAILED';
    expect(todo(resume(r, all))).toEqual([]); // nothing was repeated, so its answer still stands
    const again: any = resume(r, { ...all, only: ['database'] });
    expect(todo(again)).toEqual(['database', 'report']); expect(asked(again, judged, ['database'])).toEqual(['database', 'report']);
    expect(again.suites.report.attempts).toEqual([expect.objectContaining({ status: 'FAILED' })]);
    expect(todo(resume(r, { ...all, only: ['unit'] }))).toEqual(['unit']);
    const first: any = resume(null, { ...all, only: ['database'] });
    expect(asked(first, judged, ['database'])).toEqual(['database']); // a report that never ran is not started before its evidence is complete
  });
  it('a new commit invalidates every result but preserves them', () => {
    const r: any = resume(interrupted(), { ...options, commit: 'bbb' });
    expect(todo(r)).toHaveLength(3);
    expect(r.history).toEqual([expect.objectContaining({ commit: 'aaa', suites: expect.objectContaining({ unit: expect.objectContaining({ status: 'PASSED' }) }) })]);
  });
  it('is complete only when every suite passed; unknown names are refused', () => {
    expect(verdict(interrupted())).toMatchObject({ passed: 1, failed: 1, unfinished: 1, complete: false });
    expect(() => resume(null, { ...options, only: ['typo'] })).toThrow('unknown suite: typo');
  });
  it('a program ended by Windows proved nothing: not failed, and it runs again', () => {
    // The numbers of 25 December 2026, when the computer was shut down in the middle of a run.
    expect(outcome(3221226091, null)).toBe('INCOMPLETE');
    expect(outcome(1, null, 'Caused by: Error: Worker exited unexpectedly with exit code 3221226091 during starting state')).toBe('INCOMPLETE');
    expect(outcome(null, 'SIGTERM')).toBe('INCOMPLETE');
    expect(outcome(0, null)).toBe('PASSED');
    expect(outcome(1, null, 'Tests  1 failed')).toBe('FAILED');
    expect(outcome(3221225477, null)).toBe('FAILED'); // a crash of the program itself (access violation) is a failure
  });
  it('a blocked suite is never a pass and is tried again', () => {
    const r: any = interrupted(); for (const s of Object.values<any>(r.suites)) s.status = 'PASSED';
    r.suites.browser = { ...r.suites.browser, status: 'BLOCKED', reason: 'not set: X' };
    expect(verdict(r)).toMatchObject({ passed: 2, failed: 0, blocked: 1, unfinished: 0, complete: false });
    expect(todo(resume(r, options))).toEqual(['browser']);
  });
  it('reads the counts of a log and keeps skipped tests apart', () => {
    expect(testCounts('\u001b[2m      Tests \u001b[22m 2 failed | 3 passed | 1 skipped (6)\n      Tests  4 passed (4)\n')).toEqual({ passed: 7, failed: 2, skipped: 1 });
    expect(testCounts('no tests here')).toBeNull();
  });
});

describe('the comparison with the main branch', () => {
  it('covers the whole branch, as on GitHub, and not only its last commit', () => {
    const lines = execFileSync(process.execPath, ['scripts/release/verify.mjs', '--list'], { encoding: 'utf8' }).trim().split('\n'), command = (name: string) => lines.find(l => l.startsWith(name + ' '));
    expect(command('guard')).toContain('integration-guard.mjs --base origin/main --head HEAD');
    expect(command('format')).toContain('git diff --check origin/main HEAD');
  });
});

describe('evidence about the database functions', () => {
  it('is collected in every suite that calls them, and is judged only after all of them', () => {
    const lines = execFileSync(process.execPath, ['scripts/release/verify.mjs', '--list'], { encoding: 'utf8' }).trim().split('\n'), names = lines.map(l => l.split(' ')[0]);
    const collecting = ['db1', 'db2', 'db3', 'functions'];
    for (const name of collecting) expect(lines[names.indexOf(name)], name).toMatch(/TAXGUARD_RPC_COVERAGE_DIR TAXGUARD_RPC_RACE_DIR/);
    expect(lines[names.indexOf('e2e-default')]).toMatch(/TAXGUARD_RPC_COVERAGE_DIR TAXGUARD_RPC_RACE_DIR/);
    for (const [judge, sources] of [['rpc-coverage', collecting], ['races', [...collecting, 'e2e-default', 'authorization']]] as const) for (const name of sources) expect(names.indexOf(judge), `${judge} after ${name}`).toBeGreaterThan(names.indexOf(name));
  });
  it('a function that never ran fails the coverage check', () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpc-coverage-'));
    try {
      const run = spawnSync(process.execPath, ['scripts/release/rpc-coverage.mjs', dir], { encoding: 'utf8' });
      expect(run.stdout).toMatch(/^0\/\d+ production RPCs executed/); expect(run.status).toBe(1);
    } finally { fs.rmSync(dir, { recursive: true, force: true }); }
  });
});
