import fs from 'node:fs';
import path from 'node:path';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDatabase, type TestDatabase } from './harness';
import { isGenerated, rollbackPath } from '../../scripts/staging/build-rollbacks';

/**
 * MR38: a rollback never deletes a real row silently. rollbackRehearsal.db.test.ts proves the schema; this file puts one
 * synthetic row behind every guard of every script, runs the operator's file and expects a refusal, step by step from
 * the newest migration to the oldest. With ROLLBACK_EVIDENCE_OUT set it writes one line per migration.
 */
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n');
const body = (sql: string) => sql.replace(/^(BEGIN|COMMIT);$/gm, '');
/** Function bodies are not executed by the script itself. DO blocks are, so they stay. */
const executed = (sql: string) => sql.replace(/CREATE (?:OR REPLACE )?(?:FUNCTION|PROCEDURE)[\s\S]*?AS (\$\w*\$)[\s\S]*?\1/gi, '').replace(/--.*$/gm, '');
/** Counters that live for minutes and hold no business, tax or audit record. */
const TRANSIENT = new Set(['taxguard_rate_limit_counters', 'taxguard_security_event_windows']);
const KEEPS_HISTORY = new Set(['20261204120000_taxguard_service_role_identity_grants.sql', '20261205120000_taxguard_registration_lifecycle_diagnostics.sql',
  '20261205180000_taxguard_registration_attempts_authority_hardening.sql']);

type Guard = { table: string; column?: string };
const guardsOf = (sql: string): Guard[] => [...sql.matchAll(/IF (?:EXISTS )?\(SELECT (?:1|count\(\*\)) FROM public\.(\w+)(?: WHERE (\w+) IS DISTINCT FROM [^\n]*)?\)(?: > \d+)? THEN\n\s*RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT'/g)]
  .map(m => ({ table: m[1], column: m[2] }));
const dropsOf = (sql: string): Guard[] => [
  ...[...executed(sql).matchAll(/DROP TABLE (?:IF EXISTS )?public\.(\w+)/g)].map(m => ({ table: m[1] })),
  ...[...executed(sql).matchAll(/ALTER TABLE (?:IF EXISTS )?public\.(\w+) DROP COLUMN (?:IF EXISTS )?(\w+)/g)].map(m => ({ table: m[1], column: m[2] })),
];
const unguarded = (sql: string) => {
  const guards = guardsOf(sql), covered = (d: Guard) => guards.some(g => g.table === d.table && (!g.column || g.column === d.column));
  return dropsOf(sql).filter(d => !TRANSIENT.has(d.table) && !covered(d)).map(d => d.column ? `${d.table}.${d.column}` : d.table);
};

/** Inserts one row that satisfies the guard. Only the row's existence matters, so its rules are lifted in this transaction. */
async function plant(client: pg.PoolClient, { table, column }: Guard) {
  await client.query('SET LOCAL session_replication_role = replica');
  for (const { name } of (await client.query(`SELECT conname AS name FROM pg_constraint WHERE conrelid = $1::regclass AND contype = 'c'`, [`public.${table}`])).rows) {
    await client.query(`ALTER TABLE public.${table} DROP CONSTRAINT "${name}"`);
  }
  const columns = (await client.query(
    `SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, t.typtype::text AS kind, t.typcategory::text AS category, pg_get_expr(d.adbin, d.adrelid) AS def,
       (SELECT enumlabel FROM pg_enum e WHERE e.enumtypid = t.oid ORDER BY enumsortorder DESC LIMIT 1) AS label
     FROM pg_attribute a JOIN pg_type t ON t.oid = a.atttypid LEFT JOIN pg_attrdef d ON d.adrelid = a.attrelid AND d.adnum = a.attnum
     WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = '' AND a.attidentity = ''
       AND ((a.attnotnull AND d.adbin IS NULL) OR a.attname = $2)`, [`public.${table}`, column ?? null])).rows;
  const values: unknown[] = [];
  const expressions = columns.map(c => {
    if (c.category === 'A') return `(ARRAY[NULL]::text[])::${c.type}`;
    values.push(c.kind === 'e' ? c.label
      : c.category === 'B' ? (c.def === 'true' ? 'false' : 'true')
      : c.category === 'N' ? '7'
      : c.category === 'D' ? '2001-01-01'
      : c.category === 'T' ? '1 day'
      : c.type === 'uuid' ? '00000000-0000-4000-8000-000000000038'
      : /^jsonb?$/.test(c.type) ? '{"synthetic":38}'
      : 'x');
    return `$${values.length}::text::${c.type}`;
  });
  await client.query(columns.length
    ? `INSERT INTO public.${table} (${columns.map(c => `"${c.name}"`).join(', ')}) VALUES (${expressions.join(', ')})`
    : `INSERT INTO public.${table} DEFAULT VALUES`, values);
}

describe('rollbacks and real rows', () => {
  let database: TestDatabase;
  const core: string[] = [], steps: string[] = [];
  beforeAll(async () => {
    database = await startDatabase({ onEntry: async (_pool, entry) => { if (entry) (steps.length || entry.kind === 'proposal' ? steps : core).push(entry.file); } });
  });
  afterAll(async () => { await database?.stop(); });

  it('guards every table and column a script would remove', () => {
    const found = Object.fromEntries(steps.map(file => [path.basename(file), unguarded(read(rollbackPath(file)))] as const).filter(([, left]) => left.length));
    expect(found).toEqual({});
  });

  it('refuses at every guard when a real row is present, changes nothing, and otherwise completes', async () => {
    const problems: Record<string, string> = {}, evidence: string[][] = [];
    let proven = 0;
    for (const file of [...steps].reverse()) {
      const name = path.basename(file), sql = read(rollbackPath(file)), guards = guardsOf(sql);
      if (guards.length !== (sql.match(/RAISE EXCEPTION 'ROLLBACK_REFUSED_DATA_PRESENT'/g) ?? []).length) problems[`${name} guards`] = 'a guard was not recognised';
      const client = await database.pool.connect();
      try {
        for (const guard of guards) {
          const label = `${name} ${guard.table}.${guard.column ?? '*'}`;
          await client.query('BEGIN');
          try {
            await plant(client, guard);
            const refusal = await client.query(body(sql)).then(() => 'completed although a row was present', (error: Error) => error.message);
            if (refusal === 'ROLLBACK_REFUSED_DATA_PRESENT') proven++; else problems[label] = refusal;
          } catch (error) { problems[label] = 'could not plant a row: ' + (error as Error).message; } finally { await client.query('ROLLBACK'); }
        }
        // One transaction, exactly as an operator would run it on an empty target.
        await client.query('BEGIN'); await client.query(body(sql)); await client.query('COMMIT');
      } catch (error) { await client.query('ROLLBACK'); problems[name] = (error as Error).message; } finally { client.release(); }
      const drops = dropsOf(sql).filter(d => !TRANSIENT.has(d.table));
      const editsRows = /^\s*(UPDATE|DELETE FROM)\s/im.test(executed(read(file)));
      const status = drops.length || editsRows || KEEPS_HISTORY.has(name) ? 'VERIFIED_SCHEMA_ONLY' : 'VERIFIED_REVERSIBLE';
      evidence.push([name, isGenerated(sql) ? 'generated' : 'hand-written', status, String(guards.length), String(drops.length), editsRows ? 'yes' : 'no',
        KEEPS_HISTORY.has(name) ? 'Keeps history or server access on purpose'
          : drops.length ? 'Refuses while the removed tables or columns hold rows: export them or restore the backup'
          : editsRows ? 'The migration edited existing rows; the script does not reverse those edits' : 'Removes no stored record']);
    }
    expect(problems).toEqual({});
    expect(proven).toBeGreaterThan(170);
    if (process.env.ROLLBACK_EVIDENCE_OUT) {
      const rows = [['migration', 'rollback_script', 'classification', 'data_guards_proven', 'tables_or_columns_removed', 'migration_edits_existing_rows', 'note'],
        ...core.map(file => [path.basename(file), 'none', 'REQUIRES_BACKUP_RESTORE', '0', '', '', 'Core migration before the first proposal: restore a backup']), ...evidence.reverse()];
      fs.writeFileSync(process.env.ROLLBACK_EVIDENCE_OUT, rows.map(r => r.map(c => /[",]/.test(c) ? `"${c}"` : c).join(',')).join('\n') + '\n');
    }
  }, 240_000);
});
