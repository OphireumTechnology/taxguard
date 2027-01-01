/**
 * Authorization evidence for the production database functions (npm run test:db:authorization -- <new folder>).
 * Runs the PostgreSQL suites and the in-process database suites with the replay on (src/tests-db/authorizationReplay.ts),
 * then classifies the results. Local synthetic databases only. The folder must be empty, so that no old result counts.
 */
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] && path.resolve(process.argv[2]);
if (!dir || (fs.existsSync(dir) && fs.readdirSync(dir).length)) { console.error('Usage: npm run test:db:authorization -- <new or empty folder>'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const run = (name, args, env = {}) => new Promise(resolve => {
  const log = fs.openSync(path.join(dir, `${name}.log`), 'w');
  spawn(process.execPath, args, { stdio: ['ignore', log, log], env: { ...process.env, ...env } }).on('exit', code => { console.log(`${name}: exit ${code}`); resolve(code ?? 1); });
});
const vitest = 'node_modules/vitest/vitest.mjs', on = { TAXGUARD_RPC_AUTHZ_DIR: dir };
const inProcess = fs.readdirSync('src/tests').filter(f => /\.test\.tsx?$/.test(f) && fs.readFileSync(`src/tests/${f}`, 'utf8').includes('helpers/pgliteRpc')).map(f => `src/tests/${f}`);
const codes = await Promise.all([1, 2].map(i => run(`postgres-${i}`, [vitest, 'run', '-c', 'vitest.db.config.ts', `--shard=${i}/2`], on)));
codes.push(await run('in-process', [vitest, 'run', ...inProcess], on));
const report = spawn(process.execPath, ['scripts/release/authorization-report.mjs', dir, path.join(dir, 'report.json')], { stdio: 'inherit' });
report.on('exit', code => { process.exitCode = code || Math.max(...codes); });
