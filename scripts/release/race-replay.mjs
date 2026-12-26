/**
 * Sends every writing request of the PostgreSQL suites twice at the same moment and classifies the result.
 *   npm run test:db:races -- <new empty folder>
 * Local, disposable databases only. Exit 1 on a failed suite, a race, a raw database error or a function never raced.
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const dir = process.argv[2] && path.resolve(process.argv[2]);
if (!dir || (fs.existsSync(dir) && fs.readdirSync(dir).length)) { console.error('Usage: npm run test:db:races -- <new empty folder>'); process.exit(2); }
fs.mkdirSync(dir, { recursive: true });
const env = { ...process.env, TAXGUARD_RPC_RACE_DIR: dir };
const run = args => spawnSync(process.execPath, args, { env, stdio: 'inherit' }).status ?? 1;
const failed = ['vitest.db.config.ts', 'vitest.functions.config.ts'].map(config => run(['node_modules/vitest/vitest.mjs', 'run', '-c', config])).some(Boolean);
process.exit(run(['scripts/release/race-report.mjs', dir, path.join(dir, 'report.json')]) || failed ? 1 : 0);
