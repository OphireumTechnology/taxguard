import { describe, expect, it } from 'vitest';
import { resume, todo, verdict } from '../../scripts/release/verification-manifest.mjs';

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
  it('a new commit invalidates every result but preserves them', () => {
    const r: any = resume(interrupted(), { ...options, commit: 'bbb' });
    expect(todo(r)).toHaveLength(3);
    expect(r.history).toEqual([expect.objectContaining({ commit: 'aaa', suites: expect.objectContaining({ unit: expect.objectContaining({ status: 'PASSED' }) }) })]);
  });
  it('is complete only when every suite passed; unknown names are refused', () => {
    expect(verdict(interrupted())).toMatchObject({ passed: 1, failed: 1, unfinished: 1, complete: false });
    expect(() => resume(null, { ...options, only: ['typo'] })).toThrow('unknown suite: typo');
  });
});
