/**
 * Classifies the results of src/tests-db/raceReplay.ts for every production database function.
 *   node scripts/release/race-report.mjs <dir> [output.json]
 * Exit 1 when an overlapping request changed data that the same request, made later, does not change; when it ended in
 * a raw database error; when a function that writes was never raced and has no reason in NOT_RACED; or when one wrote
 * without an audit record or an unchangeable event and has no reason in WRITES_WITHOUT_RECORD.
 */
import fs from 'node:fs';
import path from 'node:path';
import { productionFunctionCallers } from './production-functions.mjs';

/** Writing functions that the PostgreSQL suites never call through the shared client, and why. */
export const NOT_RACED = {
  taxguard_rate_limit_hit: 'Called directly: sharedRateLimit.db.test.ts sends 60 requests from two servers at once and admits exactly the limit',
};
/** A raw database error that no user can meet, and why. */
export const ANSWERED_BY_SERVER = {
  taxguard_create_staff_invitation_proven: 'The server makes a new random id for every request and answers 23505 as INVITATION_CREATION_DENIED',
};
/** Tables that keep who changed what and when, and whose rows are never changed or removed. */
export const RECORDS = new Set(['taxguard_audit_log', 'taxguard_appointment_events', 'taxguard_appointment_room_events', 'taxguard_case_stage_events',
  'taxguard_collection_history', 'taxguard_consultation_request_events', 'taxguard_durable_job_events', 'taxguard_legal_matter_events', 'taxguard_payment_provider_events',
  'taxguard_reassignment_request_events', 'taxguard_service_price_history']);
/** Functions that were seen writing without such a record, and why that is right. */
export const WRITES_WITHOUT_RECORD = {
  taxguard_b2t_set_mapping: 'Only when the same category is chosen again, so that nothing changes; every change is recorded',
  taxguard_client_notification_mark_read: 'The reader marks an own notice as read', taxguard_comm_mark_read: 'The reader marks an own conversation as read',
  taxguard_staff_notification_mark_read: 'The reader marks an own notice as read',
  taxguard_onb_save: 'The own draft of a client, with a revision number; submitting it and the decision are recorded',
  taxguard_security_enqueue: 'The written row is itself the security event on its way to the record',
  taxguard_tax_research_cite: 'The citation names who added it and when, and a trigger refuses to change or remove it',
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

/**
 * The result of one function. Runs on a database with only some migrations (olderDatabase) may use an older version of
 * the function, so they count only when no complete database called it. A difference seen while another request of the same
 * function was running (alongside) proves nothing by itself: at least one undisturbed run must show the function alone.
 */
export function assess(name, lines) {
  const all = lines.filter(l => l.fn === name), complete = all.filter(l => !l.olderDatabase), own = complete.length ? complete : all;
  const races = own.filter(l => l.wrote.length), older = own.length && !complete.length ? { olderDatabaseOnly: true } : {};
  if (!own.length) return { name, result: 'NOT_CALLED', ...(NOT_RACED[name] ? { reason: NOT_RACED[name] } : {}) };
  if (!races.length) return { name, result: 'READS_ONLY', ...older };
  const silent = races.filter(r => !r.wrote.some(t => RECORDS.has(t))).length;
  const kinds = {}, kindOf = run => { const kind = classify(run); return kind === 'RACE' && run.alongside ? 'DISTURBED' : kind; };
  for (const run of races) kinds[kindOf(run)] = (kinds[kindOf(run)] ?? 0) + 1;
  const result = ['RACE', 'RAW_DATABASE_ERROR'].find(k => kinds[k]) ?? (kinds.DISTURBED && races.every(r => r.alongside) ? 'UNCLEAR' : kinds.COUNTED_AGAIN ? 'COUNTED_AGAIN' : 'SAFE');
  return { name, result, ...older, runs: races.length, ...(silent ? { withoutRecord: silent, reason: WRITES_WITHOUT_RECORD[name] } : {}), records: [...new Set(races.flatMap(r => r.wrote.filter(t => RECORDS.has(t))))].sort(), waited: races.filter(r => r.waited).length, kinds,
    ...(result === 'SAFE' ? {} : { tables: [...new Set(races.flatMap(r => Object.keys(r.overlapping.writes ?? {})))].sort(), messages: [...new Set(races.filter(r => !r.overlapping.ok).map(r => `${r.overlapping.code} ${r.overlapping.message}`))] }) };
}

if (process.argv[1]?.endsWith('race-report.mjs')) {
  const [dir, output] = process.argv.slice(2);
  if (!dir || !fs.existsSync(dir)) { console.error('Usage: race-report.mjs <dir> [output.json]'); process.exit(2); }
  const lines = fs.readdirSync(dir).filter(n => /^race-.*\.jsonl$/.test(n)).flatMap(n => fs.readFileSync(path.join(dir, n), 'utf8').split('\n').filter(Boolean).map(l => JSON.parse(l)));
  const functions = [...productionFunctionCallers().keys()].sort().map(name => assess(name, lines));
  const counts = {};
  for (const f of functions) counts[f.result] = (counts[f.result] ?? 0) + 1;
  const report = { productionFunctions: functions.length, racedRequests: lines.filter(l => l.wrote.length).length, overlapped: lines.filter(l => l.waited).length, counts, functions };
  if (output) fs.writeFileSync(output, JSON.stringify(report, null, 1) + '\n');
  console.log(JSON.stringify({ ...report, functions: undefined }, null, 1));
  const bad = functions.filter(f => ['RACE', 'UNCLEAR', 'RAW_DATABASE_ERROR'].includes(f.result) || ((f.result === 'NOT_CALLED' || f.withoutRecord) && !f.reason));
  for (const f of functions) if (f.withoutRecord) console.log(`WITHOUT_RECORD ${f.name} ${f.withoutRecord}/${f.runs} ${f.reason ?? 'no reason is known'}`);
  for (const f of functions) if (f.result !== 'SAFE' && f.result !== 'READS_ONLY') console.log(`${f.result} ${f.name} ${JSON.stringify(f.kinds ?? {})} ${(f.tables ?? []).join(',')} ${(f.messages ?? []).join(' | ')}`);
  process.exitCode = bad.length ? 1 : 0;
}
