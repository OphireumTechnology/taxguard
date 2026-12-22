/**
 * Which production RPCs really executed in the disposable test databases.
 *   TAXGUARD_RPC_COVERAGE_DIR=<dir> npm run test:db        (and/or test:e2e)
 *   node scripts/release/rpc-coverage.mjs <dir> [output.json]
 * Denominator: every taxguard_* name quoted in server source that a tracked migration defines as a function.
 * "executed" is PostgreSQL's own call counter. It proves the function ran, not that every branch was asserted.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const [dir, output] = process.argv.slice(2);
if (!dir || !fs.existsSync(dir)) { console.error('Usage: rpc-coverage.mjs <coverage dir> [output.json]'); process.exit(2); }
const tracked = (...patterns) => execFileSync('git', ['ls-files', ...patterns], { encoding: 'utf8' }).split('\n').filter(Boolean);
const defined = new Set();
for (const file of tracked('supabase/migrations/*.sql', 'docs/proposed-migrations/*.sql'))
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/create\s+(?:or\s+replace\s+)?function\s+(?:public\.)?"?([a-z_0-9]+)"?\s*\(/gi)) defined.add(m[1].toLowerCase());
const callers = new Map();
for (const file of tracked('server.ts', 'src/server/*.ts', 'src/server/**/*.ts'))
  for (const m of fs.readFileSync(file, 'utf8').matchAll(/['"`](taxguard_[a-z_0-9]+)['"`]/g))
    if (defined.has(m[1])) callers.set(m[1], new Set([...(callers.get(m[1]) ?? []), file]));
const calls = new Map();
const files = fs.readdirSync(dir).filter(name => /^rpc-.*\.json$/.test(name));
for (const name of files) for (const [fn, n] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')))) calls.set(fn, (calls.get(fn) ?? 0) + n);
const rpcs = [...callers].sort(([a], [b]) => a.localeCompare(b)).map(([name, from]) => ({ name, calls: calls.get(name) ?? 0, callers: [...from].sort() }));
const missing = rpcs.filter(rpc => rpc.calls === 0);
const report = { databases: files.length, productionRpcs: rpcs.length, executed: rpcs.length - missing.length, notExecuted: missing.map(rpc => rpc.name), rpcs };
if (output) fs.writeFileSync(output, JSON.stringify(report, null, 1) + '\n');
console.log(`${report.executed}/${report.productionRpcs} production RPCs executed across ${report.databases} test databases`);
for (const rpc of missing) console.log(`  not executed: ${rpc.name}  (${rpc.callers.join(', ')})`);
