import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { buildApplyPacket } from '../../scripts/staging/migration-apply-packet.mjs';
import { rollbackDifferences, takeSnapshot, type Snapshot } from '../../scripts/staging/rollback-builder';
import { databaseRouteVerifier, ROUTE_CUTOVER_CATALOG } from '../server/routeCutover';
import { pgRpc, SHIMS, startDatabase, type TestDatabase } from './harness';

// The files that a person applies on staging (docs/production/MIGRATION-INSTRUCTIONS.md), used exactly as written there, on
// local, disposable databases only. Each file keeps the rules itself: one person at a time, a limit for waiting, the
// tested order, everything or nothing, and the version that the server looks for.
const packet = buildApplyPacket(), files = packet.files, last = files.length - 1;
const local = (sql: string) => sql.replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"[^"]+";/gi, '');
let db: TestDatabase, whole: TestDatabase, one: pg.Client, two: pg.Client, start: Snapshot;
const run = async (c: pg.Client, sql: string) => {
  try { await c.query(local(sql)); return 'applied'; } catch (e: any) { await c.query('ROLLBACK'); return e.code === 'P0001' ? String(e.message) : String(e.code); }
};
const recorded = async () => (await db.pool.query('SELECT version FROM supabase_migrations.schema_migrations ORDER BY version')).rows.map(r => r.version as string);
const person = async (record = 'CR-TEST-1') => { const c = await db.connect(); await c.query(`SET taxguard.change_record = '${record}'`); return c; };
beforeAll(async () => {
  [db, whole] = await Promise.all([startDatabase({ empty: true }), startDatabase()]);
  await db.pool.query(SHIMS); one = await person(); two = await person();
}, 300_000);
afterAll(async () => { await one?.end(); await two?.end(); await db?.stop(); await whole?.stop(); });

describe('applying the migrations by the instructions', () => {
  it('stops before the history exists, and without the number of an approval', async () => {
    expect(await run(one, files[0].apply)).toBe('MIGRATION_HISTORY_MISSING'); await one.query(packet.prepare); await one.query(packet.prepare);
    const nobody = await db.connect(); expect(await run(nobody, files[0].apply)).toBe('CHANGE_RECORD_REQUIRED'); await nobody.end(); expect(await recorded()).toEqual([]);
  });
  it('two people at the same moment: the second is refused at once and nothing is applied twice', async () => {
    await one.query(local(files[0].apply).replace(/\nCOMMIT;\n$/, '\n'));
    const began = Date.now(); expect(await run(two, files[0].apply)).toBe('ANOTHER_MIGRATION_IS_RUNNING'); expect(Date.now() - began).toBeLessThan(2000);
    await one.query('COMMIT'); expect(await run(two, files[0].apply)).toBe(`ALREADY_APPLIED: ${files[0].version}`); expect(await recorded()).toEqual([files[0].version]);
  });
  it('a file out of its turn is refused', async () => { expect(await run(one, files[2].apply)).toBe(`EARLIER_MIGRATION_MISSING: ${files[1].version}`); });
  it('a lost connection leaves nothing behind', async () => {
    const before = await takeSnapshot(db.pool), c = await person(); c.removeAllListeners('error'); c.on('error', () => undefined);
    expect(await c.query(local(files[1].apply).replace(/\nCOMMIT;\n$/, '\nSELECT pg_terminate_backend(pg_backend_pid());')).then(() => 'applied', e => e.code)).toBe('57P01');
    await c.end().catch(() => undefined);
    expect(rollbackDifferences(before, await takeSnapshot(db.pool))).toEqual([]); expect(await recorded()).toEqual([files[0].version]);
  });
  it('a table in use: the file gives up after 5 seconds, changes nothing, and works when it is repeated', async () => {
    const reader = await db.pool.connect(); let answer: string, waited: number;
    try {
      const tables = (await reader.query(`SELECT format('%I.%I',schemaname,tablename) t FROM pg_tables WHERE schemaname='public'`)).rows.map(r => r.t);
      let at = 1; await reader.query('BEGIN'); await reader.query(`LOCK TABLE ${tables.join(',')} IN ACCESS SHARE MODE`);
      const began = Date.now(); answer = await run(one, files[at].apply); waited = Date.now() - began;
      while (answer === 'applied' && at < last) { // the first file that needs the tables for itself
        await reader.query('COMMIT'); const now = (await reader.query(`SELECT format('%I.%I',schemaname,tablename) t FROM pg_tables WHERE schemaname='public'`)).rows.map(r => r.t);
        await reader.query('BEGIN'); await reader.query(`LOCK TABLE ${now.join(',')} IN ACCESS SHARE MODE`);
        const from = Date.now(); answer = await run(one, files[++at].apply); waited = Date.now() - from;
      }
      expect(answer).toBe('55P03'); expect(waited).toBeGreaterThan(4500); expect(waited).toBeLessThan(9000); expect(await recorded()).toHaveLength(at);
      await reader.query('COMMIT'); expect(await run(one, files[at].apply)).toBe('applied');
    } finally { reader.release(); }
  }, 120_000);
  it('all files in order give the tested schema and the full history', async () => {
    for (const f of files.slice((await recorded()).length)) expect([f.name, await run(one, f.apply)]).toEqual([f.name, 'applied']);
    start = await takeSnapshot(db.pool); expect(rollbackDifferences(await takeSnapshot(whole.pool), start)).toEqual([]);
    expect(await recorded()).toEqual(files.map(f => f.version).sort());
  }, 240_000);
  it('the server finds every version it looks for, for each route', async () => {
    const verify = databaseRouteVerifier(pgRpc(db.pool), 15_000);
    for (const route of ROUTE_CUTOVER_CATALOG) expect([route.key, await verify(route)]).toEqual([route.key, { state: 'VERIFIED' }]);
  });
  it('a database with an entry that this repository does not know is not touched', async () => {
    await one.query(`INSERT INTO supabase_migrations.schema_migrations(version) VALUES ('20200101000000')`);
    expect(await run(one, files[last].rollback!)).toBe('UNKNOWN_MIGRATION_RECORDED: 20200101000000'); await one.query(`DELETE FROM supabase_migrations.schema_migrations WHERE version='20200101000000'`);
  });
});

describe('going back by the instructions', () => {
  it('only the newest one, and only with an approval', async () => {
    expect(await run(one, files[last - 1].rollback!)).toBe(`NEWER_MIGRATION_STILL_APPLIED: ${files[last].version}`);
    const nobody = await db.connect(); expect(await run(nobody, files[last].rollback!)).toBe('CHANGE_RECORD_REQUIRED'); await nobody.end();
  });
  it('newest first, every file with a way back goes back; the history follows, and going forward again gives the same schema', async () => {
    let at = last; for (; files[at].rollback; at--) expect([files[at].name, await run(one, files[at].rollback!)]).toEqual([files[at].name, 'applied']);
    expect(at).toBeLessThan(last - 100); expect(await recorded()).toEqual(files.slice(0, at + 1).map(f => f.version).sort());
    for (const f of files.slice(at + 1)) expect([f.name, await run(one, f.apply)]).toEqual([f.name, 'applied']);
    expect(rollbackDifferences(start, await takeSnapshot(db.pool))).toEqual([]);
  }, 300_000);
});
