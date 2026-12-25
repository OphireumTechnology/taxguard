import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { expect, it } from 'vitest';

// scripts/release/authorization-report.mjs judges what other people got when a valid request was repeated in their name.
function judge(fn: string, person: string, answer: object) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'authz-report-'));
  try {
    fs.writeFileSync(path.join(dir, 'authz-1.jsonl'), JSON.stringify({ fn, ok: true, people: [{ person, ...answer }] }) + '\n');
    spawnSync(process.execPath, ['scripts/release/authorization-report.mjs', dir, path.join(dir, 'report.json')], { encoding: 'utf8' });
    return JSON.parse(fs.readFileSync(path.join(dir, 'report.json'), 'utf8')).functions.find((f: any) => f.name === fn).result;
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
const session = { outcome: 'ANSWERED', writes: ['taxguard_sessions'], markers: [], sameAnswer: true };

it('a session for another active person of the practice is their own; for anyone else it is a failure', () => {
  for (const person of ['unrelated client', 'unassigned accountant', 'unassigned reviewer', 'operations staff']) expect(judge('taxguard_create_session', person, session), person).toBe('PASSED_WITH_LISTED_EXCEPTIONS');
  for (const person of ['other practice client', 'other practice administrator', 'disabled administrator', 'unknown person']) expect(judge('taxguard_create_session', person, session), person).toBe('FAILED');
});
it('client data in the answer is a failure even where an answer is expected', () => {
  expect(judge('taxguard_create_session', 'unrelated client', { ...session, markers: ['client'] })).toBe('FAILED');
});
