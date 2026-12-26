import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { verifySchemaReadiness } from '../server/schemaReadiness';
import { ROUTE_CUTOVER_CATALOG, routeSchemaRequirement } from '../server/routeCutover';
import { PRACTICE_STORE_REQUIREMENT } from '../server/taxguard/practice/practiceStoreConfig';
import { ProviderReadinessRegistry } from '../server/taxguard/providerReadiness.service';

// Master Development 17.5, Phase 04: the read-only schema probe (proposal 20261205130000) against the real
// composed schema (every migration and proposal applied). SYNTHETIC data only.
let db: TestDatabase;
const rpc = () => pgRpc(db.pool);

beforeAll(async () => { db = await startDatabase(); }, 240_000);
afterAll(async () => { await db?.stop(); });

describe('schema readiness probe on real PostgreSQL', () => {
  it('reports the practice store objects as present, service-role only and protected by row-level security', async () => {
    const r = await verifySchemaReadiness(rpc(), { functions: PRACTICE_STORE_REQUIREMENT.functions, tables: PRACTICE_STORE_REQUIREMENT.tables });
    expect(r).toEqual({ state: 'VERIFIED' });
  });

  it('verifies the sentinel functions of every cutover route', async () => {
    for (const route of ROUTE_CUTOVER_CATALOG) {
      const r = await verifySchemaReadiness(rpc(), { functions: route.sentinelRpcs });
      expect(r, route.key).toEqual({ state: 'VERIFIED' });
    }
  });

  it('reports missing objects by name', async () => {
    await expect(verifySchemaReadiness(rpc(), { functions: ['taxguard_practice_search', 'taxguard_not_a_function'], tables: ['taxguard_not_a_table'] }))
      .resolves.toEqual({ state: 'SCHEMA_INCOMPLETE', missing: ['taxguard_not_a_function', 'taxguard_not_a_table'] });
  });

  it('reports a function a client role can execute as unsafe', async () => {
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      // Grant every overload inside a transaction that is rolled back.
      await c.query(`DO $$ DECLARE f regprocedure; BEGIN FOR f IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
        WHERE n.nspname = 'public' AND p.proname = 'taxguard_practice_search' LOOP EXECUTE 'GRANT EXECUTE ON FUNCTION ' || f || ' TO authenticated'; END LOOP; END $$`);
      await expect(verifySchemaReadiness(pgRpc(c), { functions: ['taxguard_practice_search'] })).resolves.toEqual({ state: 'UNSAFE_PRIVILEGES', missing: ['taxguard_practice_search'] });
    } finally { await c.query('ROLLBACK'); await c.end(); }
  });

  it('requires the proposal versions to be recorded in the migration history', async () => {
    const jobs = routeSchemaRequirement(ROUTE_CUTOVER_CATALOG.find(r => r.key === 'jobs')!);
    // The test database has no Supabase migration history at all.
    await expect(verifySchemaReadiness(rpc(), jobs)).resolves.toEqual({ state: 'MISSING_MIGRATION', missing: [...jobs.migrations!] });
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      await c.query('CREATE SCHEMA supabase_migrations; CREATE TABLE supabase_migrations.schema_migrations (version text PRIMARY KEY)');
      await c.query('INSERT INTO supabase_migrations.schema_migrations(version) SELECT unnest($1::text[])', [jobs.migrations!.slice(0, -1)]);
      const last = jobs.migrations![jobs.migrations!.length - 1];
      await expect(verifySchemaReadiness(pgRpc(c), jobs)).resolves.toEqual({ state: 'MISSING_MIGRATION', missing: [last] });
      await c.query('INSERT INTO supabase_migrations.schema_migrations(version) VALUES ($1)', [last]);
      await expect(verifySchemaReadiness(pgRpc(c), jobs)).resolves.toEqual({ state: 'VERIFIED' });
    } finally { await c.query('ROLLBACK'); await c.end(); }
  });

  it('MR32: the provider readiness check reports DATABASE_READY on the composed least-privilege schema', async () => {
    // Before MR32 this was DATABASE_SCHEMA_INCOMPLETE (3/6 core tables): the check demanded a direct service_role
    // SELECT on RPC-only tables that the audited grants deliberately withhold, so /api/ready could never be 200.
    const r = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(rpc());
    expect(r).toMatchObject({ state: 'DATABASE_READY', verifiedTablesCount: 6, registrationSchemaReady: true,
      registrationTablesVerified: 9, registrationFunctionsVerified: 4 });
  });

  it('rejects malformed input inside the database', async () => {
    const { error } = await rpc().rpc('taxguard_schema_readiness', { p_functions: ['x; drop table y'], p_tables: [], p_migrations: [] });
    expect(error?.message).toContain('SCHEMA_PROBE_INPUT_INVALID');
  });

  it('is executable by the service role only', async () => {
    const { rows } = await db.pool.query(`SELECT has_function_privilege('service_role', 'public.taxguard_schema_readiness(text[], text[], text[])', 'EXECUTE') AS service,
      has_function_privilege('anon', 'public.taxguard_schema_readiness(text[], text[], text[])', 'EXECUTE') AS anon,
      has_function_privilege('authenticated', 'public.taxguard_schema_readiness(text[], text[], text[])', 'EXECUTE') AS authenticated,
      p.provolatile AS volatility FROM pg_proc p WHERE p.proname = 'taxguard_schema_readiness'`);
    expect(rows).toEqual([{ service: true, anon: false, authenticated: false, volatility: 's' }]);
  });

  it('writes nothing: a transaction that runs every probe is never assigned a transaction id', async () => {
    const c = await db.connect();
    try {
      await c.query('BEGIN');
      for (const route of ROUTE_CUTOVER_CATALOG) await verifySchemaReadiness(pgRpc(c), routeSchemaRequirement(route));
      expect(await verifySchemaReadiness(pgRpc(c), PRACTICE_STORE_REQUIREMENT)).toMatchObject({ state: 'MISSING_MIGRATION' });
      // PostgreSQL assigns a transaction id on the first write of any kind (row, catalog or sequence).
      const { rows } = await c.query('SELECT pg_current_xact_id_if_assigned() AS xid');
      expect(rows[0].xid).toBeNull();
    } finally { await c.query('ROLLBACK'); await c.end(); }
  });
});
