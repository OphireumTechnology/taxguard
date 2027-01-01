import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { REPAIRS, refusal, runRepair } from '../../scripts/diagnostics/repair-engine.mjs';
import { checkById } from '../shared/diagnosticCatalog';
import { csvRows, gapsFrom, hostedFrom } from '../../scripts/diagnostics/collect';

let root = '';
const git = (...a: string[]) => execFileSync('git', a, { cwd: root, encoding: 'utf8' });
const read = (f: string) => fs.readFileSync(path.join(root, f), 'utf8');
const js = (code: string) => ['node', '-e', code];
const repair = (write: string[], verify = js('')) => ({ id: 'synthetic', checkId: 'DAG08-02', title: 'Synthetic', files: ['made.txt', 'folder/'], write: [write], verify: [verify] });
const go = (r: any, over = {}): any => runRepair({ root, repair: r, approvedBy: 'Synthetic Person', reason: 'Synthetic reason for a test', env: {}, ...over });
beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-repair-')); fs.writeFileSync(path.join(root, 'made.txt'), 'old\n'); fs.writeFileSync(path.join(root, 'source.txt'), 'source\n');
  git('init', '-q', '-b', 'claude/work'); git('config', 'user.name', 'Synthetic'); git('config', 'user.email', 'synthetic@example.test'); git('config', 'core.autocrlf', 'false'); git('add', '-A'); git('commit', '-qm', 'start');
});
afterEach(() => fs.rmSync(root, { recursive: true, force: true }));

describe('automatic repair', () => {
  it('writes only what it may write, verifies it and leaves the commit to a person', () => {
    const head = git('rev-parse', 'HEAD');
    const r = go(repair(js(`const f=require('fs');f.writeFileSync('made.txt','new\\n');f.mkdirSync('folder');f.writeFileSync('folder/a.txt','a')`), js(`process.exit(require('fs').readFileSync('made.txt','utf8')==='new\\n'?0:1)`)));
    expect(r).toMatchObject({ status: 'REPAIRED', approvedBy: 'Synthetic Person' }); expect(r.files.map((f: any) => f.file).sort()).toEqual(['folder/a.txt', 'made.txt']); expect(read('made.txt')).toBe('new\n'); expect(git('rev-parse', 'HEAD')).toBe(head);
  });
  it.each([
    ['the verification fails', `require('fs').writeFileSync('made.txt','bad')`, 'process.exit(1)', 'REPAIR_NOT_VERIFIED'],
    ['the command fails halfway', `require('fs').writeFileSync('made.txt','half');process.exit(3)`, '', 'REPAIR_COMMAND_FAILED'],
    ['another file was changed', `const f=require('fs');f.writeFileSync('made.txt','x');f.writeFileSync('source.txt','x')`, '', 'REPAIR_CHANGED_OTHER_FILES: source.txt'],
    ['another file was made', `require('fs').writeFileSync('new.txt','x')`, '', 'REPAIR_CHANGED_OTHER_FILES: new.txt'],
    ['another file was deleted', `require('fs').rmSync('source.txt')`, '', 'REPAIR_CHANGED_OTHER_FILES: source.txt'],
  ])('goes back exactly to the state before when %s', (_name, write, verify, code) => {
    expect(go(repair(js(write), js(verify)))).toMatchObject({ status: 'RESTORED', code }); expect(git('status', '--porcelain')).toBe(''); expect(read('made.txt')).toBe('old\n'); expect(read('source.txt')).toBe('source\n');
  });
  it('says so when there was nothing to repair', () => { expect(go(repair(js('')))).toMatchObject({ status: 'NOTHING_TO_REPAIR', files: [] }); });
  it('refuses production, CI, main, open changes, and a missing approval or reason, and runs nothing', () => {
    const write = repair(js(`require('fs').writeFileSync('made.txt','new')`));
    for (const [over, code] of [[{ env: { NODE_ENV: 'production' } }, 'REPAIR_NOT_IN_PRODUCTION'], [{ env: { RAILWAY_ENVIRONMENT: 'staging' } }, 'REPAIR_NOT_IN_PRODUCTION'], [{ env: { CI: 'true' } }, 'REPAIR_NOT_IN_CI'], [{ approvedBy: ' ' }, 'REPAIR_NEEDS_APPROVAL'], [{ reason: 'short' }, 'REPAIR_NEEDS_A_REASON']] as const)
      expect(go(write, over)).toMatchObject({ status: 'REFUSED', code, commands: [] });
    fs.writeFileSync(path.join(root, 'open.txt'), 'work of a person'); expect(go(write)).toMatchObject({ status: 'REFUSED', code: 'REPAIR_NEEDS_A_CLEAN_CHECKOUT' }); expect(read('open.txt')).toBe('work of a person'); fs.rmSync(path.join(root, 'open.txt'));
    git('checkout', '-q', '-b', 'main'); expect(go(write).code).toBe('REPAIR_NOT_ON_THIS_BRANCH'); git('checkout', '-q', '--detach'); expect(go(write).code).toBe('REPAIR_NOT_ON_THIS_BRANCH'); expect(read('made.txt')).toBe('old\n');
    expect(refusal({ env: {}, branch: 'claude/x', dirty: false, approvedBy: 'Somebody', reason: 'A good reason' })).toBeNull();
  });
  it('exists only for findings that a tool may repair, and writes only generated files', () => {
    for (const r of REPAIRS) { expect(checkById.get(r.checkId)?.repair).toBe('DEVELOPMENT_REVERSIBLE'); for (const f of r.files) { expect(f).toMatch(/^docs\/(development|proposed-migrations\/rollback)\//); expect(fs.existsSync(f), f).toBe(true); } }
    expect([...checkById.values()].filter(c => c.repair === 'DEVELOPMENT_REVERSIBLE').map(c => c.id)).toEqual(REPAIRS.map((r: any) => r.checkId));
  });
});

describe('reading the evidence', () => {
  it('reads quoted fields and refuses a damaged list', () => {
    expect(csvRows('a,b\r\n"x, ""y""\nz",2\r\n')).toEqual([['a', 'b'], ['x, "y"\nz', '2']]);
    expect(gapsFrom('id,severity,title,status\nR1,P0,"Keys, two",OPEN\n')).toEqual([{ id: 'R1', severity: 'P0', title: 'Keys, two', status: 'OPEN' }]);
    for (const bad of ['id,title\nR1,x', 'id,severity,title,status\nR1,P0', 'id,severity,title,status\nR1,P0,"open']) expect(() => gapsFrom(bad)).toThrow();
  });
  it('takes the results of exactly one pull request', () => {
    expect(hostedFrom({ 7: { commit: 'c', checks: { Build: 'passed' } } }, '7')).toEqual({ commit: 'c', checks: [{ name: 'Build', status: 'passed' }] }); expect(hostedFrom({ 7: {} }, '7')).toBeNull(); expect(hostedFrom(null, '')).toBeNull();
  });
});
