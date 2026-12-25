/**
 * Which production RPCs really executed in the disposable test databases.
 *   TAXGUARD_RPC_COVERAGE_DIR=<dir> npm run test:db        (and/or test:e2e)
 *   node scripts/release/rpc-coverage.mjs <dir> [output.json]
 * Denominator: every taxguard_* name quoted in server source that a tracked migration defines as a function.
 * Exit 1 when a function without a stated reason (NOT_RACED in race-report.mjs) never ran.
 * "executed" is PostgreSQL's own call counter. It proves the function ran, not that every branch was asserted.
 */
import fs from 'node:fs';
import path from 'node:path';
import { productionFunctionCallers } from './production-functions.mjs';
import { NOT_RACED } from './race-report.mjs';

const [dir, output] = process.argv.slice(2);
if (!dir || !fs.existsSync(dir)) { console.error('Usage: rpc-coverage.mjs <coverage dir> [output.json]'); process.exit(2); }
const calls = new Map();
const files = fs.readdirSync(dir).filter(name => /^rpc-.*\.json$/.test(name));
for (const name of files) for (const [fn, n] of Object.entries(JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')))) calls.set(fn, (calls.get(fn) ?? 0) + n);
const rpcs = [...productionFunctionCallers()].map(([name, callers]) => ({ name, calls: calls.get(name) ?? 0, callers }));
const missing = rpcs.filter(rpc => rpc.calls === 0);
const report = { databases: files.length, productionRpcs: rpcs.length, executed: rpcs.length - missing.length, notExecuted: missing.map(rpc => rpc.name), rpcs };
if (output) fs.writeFileSync(output, JSON.stringify(report, null, 1) + '\n');
console.log(`${report.executed}/${report.productionRpcs} production RPCs executed across ${report.databases} test databases`);
for (const rpc of missing) console.log(`  not executed: ${rpc.name}  (${NOT_RACED[rpc.name] ?? rpc.callers.join(', ')})`);
process.exitCode = missing.some(rpc => !NOT_RACED[rpc.name]) ? 1 : 0;
