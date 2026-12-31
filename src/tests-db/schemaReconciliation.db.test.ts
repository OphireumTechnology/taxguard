import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { startDatabase, type TestDatabase } from './harness';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';

/**
 * MR35 Phase 3 (D13): the local application's schema and the composed Supabase schema, side by side in one
 * disposable PostgreSQL server, compared from the catalogue (types, nullability, indexes, constraints, triggers,
 * row-level security, functions). Set SCHEMA_RECONCILIATION_OUT to write the full comparison as JSON.
 */
type Catalog = Awaited<ReturnType<typeof catalog>>;
async function catalog(c: pg.Client | pg.Pool) {
  const q = async (sql: string) => (await c.query(sql)).rows;
  const tables = await q(`SELECT c.relname AS name, c.relrowsecurity AS rls FROM pg_class c WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r','p') ORDER BY 1`);
  const columns = await q(`SELECT table_name AS t, column_name AS c, data_type || COALESCE('(' || character_maximum_length || ')', '') AS type, is_nullable = 'YES' AS nullable, column_default IS NOT NULL AS has_default
    FROM information_schema.columns WHERE table_schema = 'public' ORDER BY 1, ordinal_position`);
  const indexes = await q(`SELECT tablename AS t, indexname AS name, regexp_replace(indexdef, '^.* USING ', 'USING ') AS def FROM pg_indexes WHERE schemaname = 'public' ORDER BY 1, 2`);
  const constraints = await q(`SELECT cl.relname AS t, co.conname AS name, co.contype AS kind, pg_get_constraintdef(co.oid) AS def FROM pg_constraint co JOIN pg_class cl ON cl.oid = co.conrelid
    WHERE cl.relnamespace = 'public'::regnamespace ORDER BY 1, 2`);
  const triggers = await q(`SELECT cl.relname AS t, tg.tgname AS name FROM pg_trigger tg JOIN pg_class cl ON cl.oid = tg.tgrelid WHERE cl.relnamespace = 'public'::regnamespace AND NOT tg.tgisinternal ORDER BY 1, 2`);
  const functions = await q(`SELECT p.proname || '(' || pg_get_function_identity_arguments(p.oid) || ')' AS sig, p.prosecdef AS definer FROM pg_proc p
    WHERE p.pronamespace = 'public'::regnamespace AND p.prokind IN ('f','p') ORDER BY 1`);
  return { tables, columns, indexes, constraints, triggers, functions };
}

function compare(local: Catalog, supa: Catalog) {
  const names = (c: Catalog) => new Set(c.tables.map((t: any) => t.name));
  const ln = names(local), sn = names(supa);
  const shared = [...ln].filter(n => sn.has(n)).sort();
  const by = (rows: any[], t: string) => rows.filter(r => r.t === t);
  const perTable = shared.map(t => {
    const lc = new Map(by(local.columns, t).map((c: any) => [c.c, c])), sc = new Map(by(supa.columns, t).map((c: any) => [c.c, c]));
    const both = [...lc.keys()].filter(k => sc.has(k));
    return {
      table: t,
      columnsLocalOnly: [...lc.keys()].filter(k => !sc.has(k)),
      columnsSupabaseOnly: [...sc.keys()].filter(k => !lc.has(k)),
      columnsSameName: both.length,
      typeDifferences: both.filter(k => (lc.get(k) as any).type !== (sc.get(k) as any).type).map(k => `${k}: ${(lc.get(k) as any).type} vs ${(sc.get(k) as any).type}`),
      nullabilityDifferences: both.filter(k => (lc.get(k) as any).nullable !== (sc.get(k) as any).nullable),
      primaryKey: { local: by(local.constraints, t).filter((c: any) => c.kind === 'p').map((c: any) => c.def), supabase: by(supa.constraints, t).filter((c: any) => c.kind === 'p').map((c: any) => c.def) },
      constraints: { local: by(local.constraints, t).length, supabase: by(supa.constraints, t).length },
      indexes: { local: by(local.indexes, t).length, supabase: by(supa.indexes, t).length },
      triggers: { local: by(local.triggers, t).map((x: any) => x.name), supabase: by(supa.triggers, t).map((x: any) => x.name) },
      rls: { local: (local.tables.find((x: any) => x.name === t) as any).rls, supabase: (supa.tables.find((x: any) => x.name === t) as any).rls },
    };
  });
  const lf = new Set(local.functions.map((f: any) => f.sig)), sf = new Set(supa.functions.map((f: any) => f.sig));
  return {
    totals: {
      local: { tables: ln.size, columns: local.columns.length, indexes: local.indexes.length, constraints: local.constraints.length, triggers: local.triggers.length, functions: local.functions.length, rlsTables: local.tables.filter((t: any) => t.rls).length },
      supabase: { tables: sn.size, columns: supa.columns.length, indexes: supa.indexes.length, constraints: supa.constraints.length, triggers: supa.triggers.length, functions: supa.functions.length, rlsTables: supa.tables.filter((t: any) => t.rls).length, securityDefinerFunctions: supa.functions.filter((f: any) => f.definer).length },
    },
    sharedTables: shared.length,
    localOnlyTables: [...ln].filter(n => !sn.has(n)).sort(),
    sameFunctionSignatures: [...lf].filter(s => sf.has(s)).sort(),
    perTable,
  };
}

let db: TestDatabase; let localClient: DbClient; let localPool: pg.Pool;
beforeAll(async () => {
  db = await startDatabase();
  const o = db.pool.options as pg.PoolConfig;
  await db.pool.query('CREATE DATABASE taxguard_local_app');
  const url = `postgres://${o.user}:${encodeURIComponent(String(o.password))}@${o.host}:${o.port}/taxguard_local_app`;
  localClient = await createPgAdapter({ databaseUrl: url });
  await ensureSchema(localClient);
  localPool = new pg.Pool({ connectionString: url, max: 2 });
}, 240_000);
afterAll(async () => { await localPool?.end(); await localClient?.close(); await db?.stop(); });

describe('local application schema against the composed Supabase schema (D13)', () => {
  it('builds the local schema on real PostgreSQL and reports every difference for the shared table names', async () => {
    const local = await catalog(localPool), supa = await catalog(db.pool);
    const result = compare(local, supa);
    if (process.env.SCHEMA_RECONCILIATION_OUT) fs.writeFileSync(process.env.SCHEMA_RECONCILIATION_OUT, JSON.stringify(result, null, 2));
    expect(result.totals.local.tables).toBeGreaterThan(40);
    expect(result.totals.supabase.tables).toBeGreaterThan(150);
    // The fact D13 rests on: tables of the same name are different tables. If this ever fails, the reconciliation
    // report must be regenerated before anyone migrates data between the two.
    expect(result.perTable.every(t => t.columnsLocalOnly.length + t.columnsSupabaseOnly.length + t.typeDifferences.length > 0)).toBe(true);
    // Every Supabase table has row-level security; the local application has none and relies on route code.
    expect(result.totals.supabase.rlsTables).toBe(result.totals.supabase.tables);
    expect(result.totals.local.rlsTables).toBe(0);
    // MR36: every local-only table is mapped, and every canonical table named in the mapping exists.
    const mapping = JSON.parse(fs.readFileSync('docs/release/mr36/evidence/d13-local-table-mapping.json', 'utf8')).tables as Record<string, { canonical: string[]; disposition: string }>;
    expect(Object.keys(mapping).sort()).toEqual(result.localOnlyTables);
    const canonical = new Set(supa.tables.map((t: any) => t.name));
    expect(Object.values(mapping).flatMap(m => m.canonical).filter(t => !canonical.has(t))).toEqual([]);
    expect(Object.entries(mapping).filter(([, m]) => (m.canonical.length === 0) !== (m.disposition === 'NO_CANONICAL_TABLE')).map(([t]) => t)).toEqual([]);
  });
});
