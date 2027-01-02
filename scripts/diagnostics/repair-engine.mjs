/**
 * Automatic repair, only for files that a command of this repository writes again from its sources. Everything else
 * (database, access rights, money, tax) is a matter for people and has no entry here.
 *
 * A repair runs only on a development branch without open changes, outside CI and production, and with the name of the
 * person who approved it. Whatever happens, the result is either verified or exactly the state from before.
 */
import { execFileSync, spawnSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/** files: what a repair may write. A name that ends in "/" means the files of that folder. */
export const REPAIRS = Object.freeze([{
  id: 'generated-migration-files', checkId: 'DAG08-02', title: 'Write the generated migration lists and ways back again from the migrations',
  files: ['docs/development/staging-migration-manifest.json', 'docs/development/production-migration-version-map.json', 'docs/development/staging-migration-review.json',
    'docs/development/migration-execution-manifest.json', 'docs/development/migration-execution-manifest.md', 'docs/proposed-migrations/rollback/'],
  write: [['node', 'scripts/staging/migration-manifest.mjs', '--write'], ['node', 'scripts/staging/production-version-map.mjs', '--write', 'docs/development/production-migration-version-map.json'],
    ['node', 'scripts/staging/migration-review-bundle.mjs', '--write'], ['node', 'scripts/migrations/build-migration-manifest.mjs'], ['node', '--import', 'tsx', 'scripts/staging/build-rollbacks.ts']],
  verify: [['node', 'scripts/staging/migration-manifest.mjs'], ['node', '--import', 'tsx', 'scripts/staging/build-rollbacks.ts', '--check']],
}]);

const PROTECTED = ['main', 'master', 'production'];
export const refusal = ({ env, branch, dirty, approvedBy, reason }) =>
  env.NODE_ENV === 'production' || env.RAILWAY_ENVIRONMENT ? 'REPAIR_NOT_IN_PRODUCTION' : env.CI ? 'REPAIR_NOT_IN_CI' : !branch || PROTECTED.includes(branch) ? 'REPAIR_NOT_ON_THIS_BRANCH'
    : dirty ? 'REPAIR_NEEDS_A_CLEAN_CHECKOUT' : !/\S{2,}/.test(approvedBy ?? '') ? 'REPAIR_NEEDS_APPROVAL' : (reason ?? '').trim().length < 10 ? 'REPAIR_NEEDS_A_REASON' : null;

export function runRepair({ root, repair, approvedBy, reason, env = process.env }) {
  const git = (...a) => execFileSync('git', a, { cwd: root, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
  // -uall names every new file, not only its folder. -z keeps names as they are.
  const changed = () => git('status', '--porcelain', '-uall', '-z').split('\0').filter(Boolean).map(line => ({ state: line.slice(0, 2), file: line.slice(3) }));
  let branch = ''; try { branch = git('symbolic-ref', '--short', 'HEAD').trim(); } catch { /* no branch */ }
  const commit = git('rev-parse', 'HEAD').trim(), record = { repair: repair.id, checkId: repair.checkId, commit, branch, approvedBy: approvedBy ?? null, reason: reason ?? null, startedAt: new Date().toISOString(), commands: [], files: [] };
  const end = (status, more = {}) => ({ ...record, status, ...more, finishedAt: new Date().toISOString() });
  const no = refusal({ env, branch, dirty: changed().length > 0, approvedBy, reason });
  if (no) return end('REFUSED', { code: no });
  const allowed = f => repair.files.some(a => a.endsWith('/') ? f.startsWith(a) : f === a);
  const run = commands => commands.every(([program, ...args]) => {
    const r = spawnSync(program === 'node' ? process.execPath : program, args, { cwd: root, encoding: 'utf8', timeout: 300_000 });
    record.commands.push({ command: [program, ...args].join(' '), exitCode: r.status ?? -1 }); return r.status === 0;
  });
  // The checkout was clean, so every change since then comes from this repair and the last commit holds the state before.
  const restore = () => {
    for (const { state, file } of changed()) {
      if (state === '??') fs.rmSync(path.join(root, file), { force: true }); else git('checkout', 'HEAD', '--', file);
    }
    return changed().length === 0;
  };
  const back = code => end(restore() ? 'RESTORED' : 'RESTORE_FAILED', { code });
  try {
    if (!run(repair.write)) return back('REPAIR_COMMAND_FAILED');
    const files = changed(), strange = files.filter(f => !allowed(f.file)).map(f => f.file);
    if (strange.length) return back('REPAIR_CHANGED_OTHER_FILES: ' + strange.slice(0, 5).join(', '));
    if (!run(repair.verify)) return back('REPAIR_NOT_VERIFIED');
    if (git('rev-parse', 'HEAD').trim() !== commit || changed().some(f => !allowed(f.file))) return back('REPAIR_CHANGED_OTHER_FILES');
    record.files = files.map(f => ({ file: f.file, sha256: fs.existsSync(path.join(root, f.file)) ? crypto.createHash('sha256').update(fs.readFileSync(path.join(root, f.file))).digest('hex') : null }));
    return end(files.length ? 'REPAIRED' : 'NOTHING_TO_REPAIR');
  } catch { return back('REPAIR_FAILED'); }
}
