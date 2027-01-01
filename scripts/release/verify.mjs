/**
 * npm run verify -- --out DIR [--only a,b] [--list]
 *
 * Every check of one commit, in a way that survives a restart of the computer. Each suite writes its own log at once
 * into DIR/<commit>, and DIR/manifest.json says after every step what has passed, failed, was cut off or is blocked. Start the same command again
 * to go on, or name suites with --only to run just those: finished suites are kept, a suite that was cut off is marked INCOMPLETE and repeated, and a change of the
 * commit makes every earlier result history. Independent suites run side by side, the groups one after another.
 * For the backup and workforce suites set TAXGUARD_PG_DUMP_BIN, TAXGUARD_PG_RESTORE_BIN and TAXGUARD_TEST_CHROMIUM.
 * Without them these suites are BLOCKED, which is never a pass. Exit code: 0 everything passed, 1 something failed,
 * 2 wrong use, 3 nothing failed but something was not finished, is blocked or was not asked for.
 * Local and disposable systems only; synthetic data only. DIR must be outside the repository.
 */
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { asked, outcome, resume, testCounts, todo, verdict } from './verification-manifest.mjs';

const arg = name => { const i = process.argv.indexOf('--' + name); return i < 0 ? '' : process.argv[i + 1] ?? ''; };
const E2E = profile => ({ command: 'npm run test:e2e', env: { E2E_PROFILES: profile, E2E_BUILT_SITE: '1', E2E_KEEP_LOG: '1' } });
/** The tests that build the case, its document and its calculation, which the Form mapping journey continues. */
const PREPARE = 'creates and activates an engagement|a client uploads through|after a clean scan|prepares a balanced|categorizes a bank|maps every balance|advances with system-verified|runs end to end with maker-checker|tax conclusions with evidence';
/** What this command cannot prove on one computer. It stands in every record, so that nobody reads more into a pass. */
const SEPARATELY = [
  { name: 'hosted-ci', where: 'GitHub Actions on the pushed commit' }, { name: 'supabase-preview', where: 'Hosted database; needs a decision of the owner' },
  { name: 'edge-functions', where: 'Not applicable: the repository has none' }, { name: 'providers', where: 'Real providers need test accounts; here they are stand-ins' },
  { name: 'staging', where: 'No staging environment exists' }, { name: 'independent-review', where: 'By a person who did not write the code' },
];
const groups = (out, sha) => {
  // One folder for each commit: older evidence is never overwritten, and never counts for newer code.
  const at = name => path.join(out, sha, name).replaceAll('\\', '/'), db = { TAXGUARD_RPC_COVERAGE_DIR: at('cov'), TAXGUARD_RPC_RACE_DIR: at('race') };
  return [
    [{ name: 'load', command: `npm run -s test:load -- "${at('load.json')}"` }],
    [{ name: 'security', command: `npm run -s test:security -- "${at('security.json')}"` }],
    [{ name: 'trace', command: 'node scripts/verify-local-traceability.mjs' }, { name: 'branding', command: 'node scripts/verify-branding.mjs' }, { name: 'manifest', command: 'node scripts/staging/migration-manifest.mjs && node scripts/staging/migration-review-bundle.mjs' }, { name: 'format', command: 'git diff --check origin/main HEAD' },
      { name: 'secrets', command: 'npm run security:secrets' }, { name: 'audit', command: 'npm audit --audit-level=high' }, { name: 'guard', command: 'node scripts/integration-guard.mjs --base origin/main --head HEAD && node --test scripts/source-inventory.test.mjs' },
      { name: 'typecheck', command: 'npx tsc --noEmit' }, { name: 'build', command: 'npm run build' }],
    [{ name: 'secrets-build', command: 'node scripts/staging/scan-secrets.mjs --dir dist' }, { name: 'secrets-commits', command: 'node scripts/staging/scan-secrets.mjs --range origin/main..HEAD' },
      { name: 'whitelabel', command: 'npm run security:white-label' }, { name: 'boundary', command: 'node scripts/production-boundary-smoke.mjs' }, { name: 'dependency', command: 'node scripts/production-dependency-smoke.mjs' },
      { name: 'controls', command: `npm run audit:controls -- "${at('controls')}"` }],
    [{ name: 'unit', command: 'npx vitest run' }, ...[1, 2, 3].map(n => ({ name: 'db' + n, command: `npx vitest run -c vitest.db.config.ts --shard=${n}/3`, env: { ...db, ROLLBACK_EVIDENCE_OUT: at('rollback.csv'), FUNCTION_PRIVILEGES_OUT: at('privileges.json') } }))],
    [{ name: 'functions', command: 'npx vitest run -c vitest.functions.config.ts', env: db }, { name: 'relcand', command: 'npm run staging:migration:release-candidate' }],
    // Judged without the browser runs, as on GitHub: every function must run in a database test of its own.
    [{ name: 'rpc-coverage', judges: ['db1', 'db2', 'db3', 'functions'], command: `node scripts/release/rpc-coverage.mjs "${at('cov')}"` }],
    [{ name: 'backup', command: 'npm run -s staging:backup:local', needs: ['TAXGUARD_PG_DUMP_BIN', 'TAXGUARD_PG_RESTORE_BIN'] }], [{ name: 'recovery', command: 'npm run -s staging:recovery:local' }],
    [{ name: 'workforce', command: 'npx vitest run workforceBrowser', needs: ['TAXGUARD_TEST_CHROMIUM'] }],
    [{ name: 'e2e-devonly', command: 'npm run test:e2e -- 15-phase12c-recovery', env: { E2E_PROFILES: 'default' } }],
    // Two browser runs side by side, each with its own server, database and website.
    { lanes: [[{ name: 'e2e-default', command: 'npm run test:e2e', env: { ...E2E('default').env, ...db, TAXGUARD_RPC_COVERAGE_DIR: at('cov-browser') } }], [{ name: 'e2e-provider', ...E2E('provider') }, { name: 'e2e-superadmin', ...E2E('superadmin') },
      { name: 'e2e-audit', command: 'npm run test:e2e', env: { ...E2E('audit').env, PORTAL_AUDIT_OUT: at('portal-audit.json'), MENU_SWEEP_OUT: at('menu-sweep.json') } }]] },
    { lanes: [1, 2, 3].map(n => [{ name: 'form-mapping-15-' + n, command: `node scripts/e2e/repeat-journey.mjs 5 "${at('repeat-' + n + '.json')}" "02-practice 03-ledger 07-tax-engine" "deterministic form mapping" "${PREPARE}"` }]) },
    [{ name: 'authorization', command: `npm run test:db:authorization -- "${at('authz')}"`, env: { TAXGUARD_RPC_RACE_DIR: at('race') } }],
    [{ name: 'races', judges: ['db1', 'db2', 'db3', 'functions', 'e2e-default', 'authorization'], command: `node scripts/release/race-report.mjs "${at('race')}" "${at('race.json')}"` }],
  ];
};
const lanesOf = group => group.lanes ?? group.map(suite => [suite]);

const out = arg('out') && path.resolve(arg('out')), git = (...a) => execFileSync('git', a, { encoding: 'utf8' }).trim();
const sha = git('rev-parse', '--short=8', 'HEAD'), plan = groups(out || 'OUT', sha), suites = plan.flatMap(g => lanesOf(g).flat());
if (process.argv.includes('--list')) { for (const s of suites) console.log(s.name.padEnd(18), s.command, Object.keys(s.env ?? {}).join(' ')); process.exit(0); }
if (!out) { console.error('Say where the evidence goes: npm run verify -- --out DIR'); process.exit(2); }
if (!path.relative(process.cwd(), out).startsWith('..') && !path.isAbsolute(path.relative(process.cwd(), out))) { console.error('The evidence folder must be outside the repository.'); process.exit(2); }
if (git('status', '--porcelain')) { console.error('There are uncommitted changes. Evidence must belong to one commit.'); process.exit(2); }

// The computer's own drive must not fill up with test databases when the evidence is kept on another one.
const drive = p => path.parse(path.resolve(p)).root.toUpperCase();
if (process.platform === 'win32' && drive(os.tmpdir()) !== drive(out)) { console.error(`Temporary files go to ${os.tmpdir()}, the evidence to ${out}. Set TEMP and TMP to the same drive.`); process.exit(2); }

fs.mkdirSync(path.join(out, sha), { recursive: true });
const file = path.join(out, 'manifest.json'), commit = git('rev-parse', 'HEAD'), now = () => new Date().toISOString();
const previous = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf8')) : null;
if (previous?.runner && previous.runner !== process.pid) { try { process.kill(previous.runner, 0); console.error(`Another run (process ${previous.runner}) uses this folder.`); process.exit(2); } catch { /* it ended */ } }
// Windows ends the shell of the suite together with the runner, but not what the shell started; those keep its number as parent.
const stillGoing = pid => {
  try { process.kill(pid, 0); return true; } catch { /* the shell ended */ }
  if (process.platform !== 'win32') return false;
  const found = execFileSync('powershell', ['-NoProfile', '-Command', `@(Get-CimInstance Win32_Process -Filter "ParentProcessId=${Number(pid)}").Count`], { encoding: 'utf8' }).trim();
  return found !== '0';
};
// The runner can be ended alone while its suite goes on. Two of the same suite would then write into the same evidence.
for (const [name, s] of Object.entries(previous?.suites ?? {})) if (s.status === 'RUNNING' && s.process) {
  if (!stillGoing(s.process)) continue;
  console.error(`The suite ${name} of the interrupted run is still going (process ${s.process}). Wait for it or end it, then start again.`); process.exit(2);
}
const only = arg('only').split(',').filter(Boolean);
const record = resume(previous, { commit, now: now(), suites, only,
  environment: { node: process.version, system: `${os.type()} ${os.release()}`, processor: os.cpus()[0]?.model.trim(), cores: os.cpus().length, memoryGb: Math.round(os.totalmem() / 2 ** 30), temporaryFiles: os.tmpdir() } });
record.runner = process.pid; record.separately = SEPARATELY;
// Written beside the old file and then swapped in, so a power cut never leaves half a record.
const save = () => { fs.writeFileSync(file + '.new', JSON.stringify(record, null, 1) + '\n'); fs.renameSync(file + '.new', file); };
save();

let ended = false; // from outside; nothing more is started then
const run = suite => new Promise(done => {
  const entry = record.suites[suite.name], started = Date.now();
  const missing = (suite.needs ?? []).filter(name => !process.env[name]);
  if (missing.length) { Object.assign(entry, { status: 'BLOCKED', reason: 'not set: ' + missing.join(', ') }); save(); console.log(`BLOCKED  ${suite.name} (${entry.reason})`); return done(); }
  delete entry.reason;
  const log = `${sha}/${suite.name}${entry.attempts.length ? '.' + (entry.attempts.length + 1) : ''}.log`;
  Object.assign(entry, { status: 'RUNNING', commit, startedAt: now(), log, environment: suite.env ?? {} }); save();
  const stream = fs.openSync(path.join(out, log), 'w');
  const child = spawn(suite.command, { shell: true, stdio: ['ignore', stream, stream], env: { ...process.env, ...suite.env } });
  entry.process = child.pid; save();
  child.on('exit', (code, signal) => {
    fs.closeSync(stream); delete entry.process;
    const text = fs.readFileSync(path.join(out, log), 'utf8'), tests = testCounts(text), status = outcome(code, signal, text);
    Object.assign(entry, { status, exitCode: code, ...(signal ? { signal } : {}), ...(tests ? { tests } : {}), finishedAt: now(), seconds: Math.round((Date.now() - started) / 1000) }); save();
    if (status === 'INCOMPLETE') ended = true;
    console.log(`${status.padEnd(10)} ${suite.name} (${entry.seconds} s${tests ? `; ${tests.passed} passed, ${tests.failed} failed, ${tests.skipped} skipped` : ''})`); done();
  });
});
const wanted = asked(record, suites, only), open = new Set(todo(record).filter(name => !only.length || wanted.includes(name)));
console.log(`${commit.slice(0, 8)}: ${open.size} of ${suites.length} suites to run`);
for (const group of plan) await Promise.all(lanesOf(group).map(async (lane, i) => {
  // Starting two browser runs in the same moment makes both slow to start.
  if (group.lanes && i && lane.some(s => open.has(s.name))) await new Promise(r => setTimeout(r, i * 30_000));
  for (const suite of lane) if (open.has(suite.name) && !ended) await run(suite);
}));
delete record.runner; record.finishedAt = now(); if (git('rev-parse', 'HEAD') !== commit || git('status', '--porcelain')) record.warning = 'The code changed during the run.'; save();
const result = verdict(record); console.log(JSON.stringify(result)); process.exit(result.failed || record.warning ? 1 : result.complete ? 0 : 3);
