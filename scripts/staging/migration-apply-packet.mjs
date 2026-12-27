import fs from 'node:fs';
import path from 'node:path';
import { buildMigrationManifest, canonicalTextHash } from './migration-manifest.mjs';

/**
 * Writes the files that a person applies, one by one, as docs/production/MIGRATION-INSTRUCTIONS.md describes.
 * Offline: it connects to nothing, applies nothing and approves nothing. Each file refuses to run without the number of
 * an approval, while another one runs, out of order, twice, or beside entries that this repository does not know. It
 * waits at most 5 seconds for a table, and it changes everything or nothing. The history gets the version at the start of
 * the file name, because that is what the server looks for (src/server/routeCutover.ts, src/server/schemaReadiness.ts).
 *
 * Usage: node scripts/staging/migration-apply-packet.mjs [--out <folder>]   (default: qa/migration-apply/<plan>)
 */
const ROLLBACKS = 'docs/proposed-migrations/rollback';
const HISTORY = 'supabase_migrations.schema_migrations';
const read = file => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const body = sql => sql.replace(/^\s*(BEGIN|COMMIT)\s*;\s*$/gm, '').trim();
const list = versions => `ARRAY[${versions.map(v => `'${v}'`).join(',')}]::text[]`;

function wrap(entry, back, earlier, later, sql) {
  const state = back
    ? `  IF NOT v = ANY (recorded) THEN RAISE EXCEPTION 'NOT_APPLIED: %', v; END IF;
  SELECT max(x) INTO other FROM unnest(later) x WHERE x = ANY (recorded);
  IF other IS NOT NULL THEN RAISE EXCEPTION 'NEWER_MIGRATION_STILL_APPLIED: %', other; END IF;`
    : `  IF v = ANY (recorded) THEN RAISE EXCEPTION 'ALREADY_APPLIED: %', v; END IF;
  SELECT x INTO other FROM unnest(earlier) WITH ORDINALITY e(x, n) WHERE NOT x = ANY (recorded) ORDER BY n LIMIT 1;
  IF other IS NOT NULL THEN RAISE EXCEPTION 'EARLIER_MIGRATION_MISSING: %', other; END IF;
  SELECT min(x) INTO other FROM unnest(later) x WHERE x = ANY (recorded);
  IF other IS NOT NULL THEN RAISE EXCEPTION 'LATER_MIGRATION_ALREADY_APPLIED: %', other; END IF;`;
  return `-- ${back ? 'WAY BACK for' : 'APPLY'} ${entry.order}: ${entry.file}
-- Source SHA-256 ${entry.sha256}. Written by scripts/staging/migration-apply-packet.mjs; do not edit.
-- Only with the approval of the owner: docs/production/MIGRATION-INSTRUCTIONS.md.
BEGIN;
SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '5min';
SET LOCAL idle_in_transaction_session_timeout = '60s';
DO $guard$
DECLARE v text := '${entry.version}'; earlier text[] := ${list(earlier)}; later text[] := ${list(later)}; recorded text[]; other text;
BEGIN
  IF COALESCE(current_setting('taxguard.change_record', true), '') !~ '^[A-Za-z0-9._/-]{3,64}$' THEN RAISE EXCEPTION 'CHANGE_RECORD_REQUIRED'; END IF;
  IF NOT pg_try_advisory_xact_lock(hashtextextended('taxguard.migration', 0)) THEN RAISE EXCEPTION 'ANOTHER_MIGRATION_IS_RUNNING'; END IF;
  IF to_regclass('${HISTORY}') IS NULL THEN RAISE EXCEPTION 'MIGRATION_HISTORY_MISSING'; END IF;
  SELECT COALESCE(array_agg(version::text), '{}') INTO recorded FROM ${HISTORY};
  SELECT min(x) INTO other FROM unnest(recorded) x WHERE x <> v AND NOT x = ANY (earlier) AND NOT x = ANY (later);
  IF other IS NOT NULL THEN RAISE EXCEPTION 'UNKNOWN_MIGRATION_RECORDED: %', other; END IF;
${state}
END $guard$;

${sql}

${back ? `DELETE FROM ${HISTORY} WHERE version = '${entry.version}';` : `INSERT INTO ${HISTORY}(version, name) VALUES ('${entry.version}', '${path.basename(entry.file, '.sql').slice(15)}');`}
COMMIT;
`;
}

/** The history table as the Supabase tool makes it, for a new project that does not have it yet. */
const PREPARE = `CREATE SCHEMA IF NOT EXISTS supabase_migrations;
CREATE TABLE IF NOT EXISTS ${HISTORY} (version text NOT NULL PRIMARY KEY);
ALTER TABLE ${HISTORY} ADD COLUMN IF NOT EXISTS statements text[];
ALTER TABLE ${HISTORY} ADD COLUMN IF NOT EXISTS name text;
`;

export function buildApplyPacket() {
  const manifest = buildMigrationManifest(), entries = manifest.entries, versions = entries.map(e => e.version);
  if (new Set(versions).size !== versions.length || versions.some(v => !/^\d{14}$/.test(v))) throw new Error('APPLY_VERSIONS_INVALID');
  return { plan: manifest.executionPlanSha256, prepare: PREPARE, files: entries.map((entry, i) => {
    const sql = read(entry.file), way = `${ROLLBACKS}/${path.basename(entry.file, '.sql')}.rollback.sql`, earlier = versions.slice(0, i), later = versions.slice(i + 1);
    if (canonicalTextHash(sql) !== entry.sha256) throw new Error('APPLY_SOURCE_DIGEST_MISMATCH');
    return { order: entry.order, version: entry.version, name: path.basename(entry.file, '.sql'), apply: wrap(entry, false, earlier, later, body(sql)),
      rollback: fs.existsSync(way) ? wrap(entry, true, earlier, later, body(read(way))) : null };
  }) };
}

if (process.argv[1]?.replace(/\\/g, '/').endsWith('/migration-apply-packet.mjs')) {
  const packet = buildApplyPacket(), at = process.argv.indexOf('--out');
  if (process.argv.length > 2 && (at !== 2 || process.argv.length !== 4)) throw new Error('APPLY_ARGUMENTS_REFUSED');
  const out = path.resolve(at > 0 ? process.argv[at + 1] : `qa/migration-apply/${packet.plan.slice(0, 16)}`);
  if (fs.existsSync(out) && fs.readdirSync(out).length) throw new Error('APPLY_OUTPUT_FOLDER_NOT_EMPTY');
  fs.mkdirSync(path.join(out, 'back'), { recursive: true });
  const number = n => String(n).padStart(3, '0');
  fs.writeFileSync(path.join(out, '000_prepare_history.sql'), packet.prepare);
  for (const f of packet.files) {
    fs.writeFileSync(path.join(out, `${number(f.order)}_${f.name}.sql`), f.apply);
    if (f.rollback) fs.writeFileSync(path.join(out, 'back', `${number(f.order)}_${f.name}.back.sql`), f.rollback);
  }
  console.log(JSON.stringify({ folder: out, files: packet.files.length, waysBack: packet.files.filter(f => f.rollback).length, connectedTo: 'nothing', applied: 0 }));
}
