import fs from 'node:fs';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildMigrationManifest } from '../../scripts/staging/migration-manifest.mjs';
import { rollbackDifferences, takeSnapshot, type Snapshot } from '../../scripts/staging/rollback-builder';
import { SHIMS, startDatabase, type TestDatabase } from './harness';

// Two people start the same deployment, and a deployment meets a database that is in use. Local, disposable databases only.
//  1. Every migration is started on two connections at the same moment. The schema at the end must be the one that a
//     single run gives; a second run may stop with an error, but only without leaving anything behind.
//  2. While someone reads every table, each migration is started with a short lock limit. It either does not need the
//     tables or stops with "lock not available" and changes nothing.
const entries: Array<{ file: string }> = buildMigrationManifest().entries;
const read = (file: string) => fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n').replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"[^"]+";/gi, '').replace(/^\s*(BEGIN|COMMIT)\s*;\s*$/gm, '');
/** The whole file in one transaction, as the deployment instructions require. */
async function apply(client: pg.ClientBase, sql: string, lockLimit = '30s') {
  try { await client.query('BEGIN'); await client.query(`SET LOCAL lock_timeout='${lockLimit}'`); await client.query(sql); await client.query('COMMIT'); return 'applied'; }
  catch (error: any) { await client.query('ROLLBACK'); return String(error.code); }
}

describe('migrations and other work at the same time', () => {
  let single: TestDatabase, twice: TestDatabase, expected: Snapshot, actual: Snapshot;
  const pairs: Record<string, string> = {}, waited: string[] = [], free: string[] = [], other: Record<string, string> = {}, left: string[] = [];
  beforeAll(async () => {
    let at = -1;
    single = await startDatabase({ onEntry: async pool => {
      if (++at >= entries.length) return;
      const reader = await pool.connect(), writer = await pool.connect();
      try {
        await reader.query('BEGIN');
        const tables = (await reader.query(`SELECT format('%I.%I',schemaname,tablename) t FROM pg_tables WHERE schemaname='public'`)).rows.map(r => r.t);
        if (tables.length) await reader.query(`LOCK TABLE ${tables.join(',')} IN ACCESS SHARE MODE`);
        const state = async () => (await writer.query(`SELECT (SELECT count(*) FROM pg_class WHERE relnamespace='public'::regnamespace)||'/'||(SELECT count(*) FROM pg_proc WHERE pronamespace='public'::regnamespace)
          ||'/'||(SELECT count(*) FROM pg_constraint WHERE connamespace='public'::regnamespace) s`)).rows[0].s;
        const before = await state();
        await writer.query('BEGIN'); await writer.query(`SET LOCAL lock_timeout='100ms'`);
        let code = 'free'; try { await writer.query(read(entries[at].file)); } catch (error: any) { code = String(error.code); }
        await writer.query('ROLLBACK');
        if (code === 'free') free.push(entries[at].file); else if (code === '55P03') waited.push(entries[at].file); else other[entries[at].file] = code;
        if (await state() !== before) left.push(entries[at].file);
      } finally { await reader.query('ROLLBACK'); reader.release(); writer.release(); }
    } });
    expected = await takeSnapshot(single.pool);
    twice = await startDatabase({ empty: true });
    await twice.pool.query(SHIMS);
    const a = await twice.connect(), b = await twice.connect();
    for (const { file } of entries) { const sql = read(file), result = (await Promise.all([apply(a, sql), apply(b, sql)])).sort(); pairs[file] = result.join('+'); if (!result.includes('applied')) break; }
    actual = await takeSnapshot(twice.pool);
  }, 600_000);
  afterAll(async () => { await twice?.stop(); await single?.stop(); });

  it('started twice at once, every migration is applied', () => {
    expect(Object.keys(pairs)).toHaveLength(entries.length);
    expect(Object.entries(pairs).filter(([, r]) => !r.includes('applied'))).toEqual([]);
  });
  it('ends at the schema of a single run', () => { expect(rollbackDifferences(expected, actual)).toEqual([]); });
  it('while every table is being read, a migration goes through or stops cleanly', () => {
    expect(other).toEqual({}); expect(left).toEqual([]); expect(waited.length + free.length).toBe(entries.length);
    if (process.env.MIGRATION_CONCURRENCY_REPORT) fs.writeFileSync(process.env.MIGRATION_CONCURRENCY_REPORT, JSON.stringify({ total: entries.length, pairs, needsQuietTables: waited, runsBesideReaders: free }, null, 2));
  });
});
