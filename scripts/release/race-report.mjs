/**
 * Classifies the results of src/tests-db/raceReplay.ts for every production database function.
 *   node scripts/release/race-report.mjs <dir> [output.json]
 * Exit 1 when an overlapping request changed data that the same request, made later, does not change; when it ended in
 * a raw database error; or when a function that writes was never raced and has no reason in NOT_RACED.
 */
import fs from 'node:fs';
import path from 'node:path';
import { productionFunctionCallers } from './production-functions.mjs';

/** Writing functions that the PostgreSQL suites never call through the shared client, and why. */
export const NOT_RACED = {
  taxguard_mfa_recovery_history: 'Reads only; called by the unit suite of MFA recovery',
  taxguard_rate_limit_hit: 'Called directly: sharedRateLimit.db.test.ts sends 60 requests from two servers at once and admits exactly the limit',
};
/** A raw database error that no user can meet, and why. */
export const ANSWERED_BY_SERVER = {
  taxguard_create_staff_invitation_proven: 'The server makes a new random id for every request and answers 23505 as INVITATION_CREATION_DENIED',
};
const RETRYABLE = new Set(['40001', '40P01', '55P03']);

export function classify(run) {
  const { overlapping: now, later } = run, writes = o => o.ok ? JSON.stringify(o.writes ?? {}) : '{}';
  if (!now.ok && RETRYABLE.has(now.code)) return 'RETRY_ASKED';
  // The server sends such a call once more (src/server/databaseCallRepeat.ts); the later request shows what it then gets.
  if (now.code === '23505' && (later.ok || later.code === 'P0001')) return 'REPEATED_BY_SERVER';
  if (!now.ok && now.code !== 'P0001') return ANSWERED_BY_SERVER[run.fn] ? 'ANSWERED_BY_SERVER' : 'RAW_DATABASE_ERROR';
  if (!now.ok) return !later.ok && later.message === now.message ? 'SAME_REFUSAL' : 'REFUSED';
  // A simultaneous copy that gets the first answer, while a later copy gets another one, did not see the first request.
  if (now.ok && later.ok && now.sameAnswer && !later.sameAnswer) return 'RACE';
  if (writes(now) !== writes(later)) return writes(now) === '{}' ? 'REPLAYED' : 'RACE';
  return writes(now) === '{}' ? 'REPLAYED' : 'COUNTED_AGAIN';
}

if (process.argv[1]?.endsWith('race-report.mjs')) {
  const [dir, output] = process.argv.slice(2);
  if (!dir || !fs.existsSync(dir)) { console.error('Usage: race-report.mjs <dir> [output.json]'); process.exit(2); }
  const lines = fs.readdirSync(dir).filter(n => /^race-.*\.jsonl$/.test(n)).flatMap(n => fs.readFileSync(path.join(dir, n), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)));
  const functions = [...productionFunctionCallers().keys()].sort().map(name => {
    const own = lines.filter(l => l.fn === name), races = own.filter(l => l.wrote.length);
    if (!own.length) return { name, result: 'NOT_CALLED', ...(NOT_RACED[name] ? { reason: NOT_RACED[name] } : {}) };
    if (!races.length) return { name, result: 'READS_ONLY' };
    const kinds = {};
    for (const run of races) kinds[classify(run)] = (kinds[classify(run)] ?? 0) + 1;
    const result = ['RACE', 'RAW_DATABASE_ERROR'].find(k => kinds[k]) ?? (kinds.COUNTED_AGAIN ? 'COUNTED_AGAIN' : 'SAFE');
    return { name, result, runs: races.length, waited: races.filter(r => r.waited).length, kinds,
      ...(result === 'SAFE' ? {} : { tables: [...new Set(races.flatMap(r => Object.keys(r.overlapping.writes ?? {})))].sort(), messages: [...new Set(races.filter(r => !r.overlapping.ok).map(r => `${r.overlapping.code} ${r.overlapping.message}`))] }) };
  });
  const counts = {};
  for (const f of functions) counts[f.result] = (counts[f.result] ?? 0) + 1;
  const report = { productionFunctions: functions.length, racedRequests: lines.filter(l => l.wrote.length).length, overlapped: lines.filter(l => l.waited).length, counts, functions };
  if (output) fs.writeFileSync(output, JSON.stringify(report, null, 1) + '\n');
  console.log(JSON.stringify({ ...report, functions: undefined }, null, 1));
  const bad = functions.filter(f => ['RACE', 'RAW_DATABASE_ERROR'].includes(f.result) || (f.result === 'NOT_CALLED' && !f.reason));
  for (const f of functions) if (f.result !== 'SAFE' && f.result !== 'READS_ONLY') console.log(`${f.result} ${f.name} ${JSON.stringify(f.kinds ?? {})} ${(f.tables ?? []).join(',')} ${(f.messages ?? []).join(' | ')}`);
  process.exitCode = bad.length ? 1 : 0;
}
