import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDatabase, type TestDatabase } from './harness';

/**
 * MR38.3 (03.25): who can reach the database functions the production server calls, read from the real catalog.
 * Supabase exposes every function a browser role may execute, so the grant is the first authorization boundary, and for
 * a function that takes no person among its arguments it is the only one. Each is also really called as a browser role.
 */
let db: TestDatabase;
type Row = { name: string; signature: string; definer: boolean; path: string | null; anon: boolean; authenticated: boolean; service: boolean; args: string[] };
let rows: Row[] = [];
const DEFINER_WITHOUT_FIXED_PATH: string[] = [];

/** Every function the server names; the same rule as scripts/release/rpc-coverage.mjs. */
function productionFunctionNames() {
  const files = execFileSync('git', ['ls-files', 'server.ts', 'src/server/*.ts', 'src/server/**/*.ts'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const names = new Set<string>();
  for (const file of files) for (const m of fs.readFileSync(file, 'utf8').matchAll(/['"`](taxguard_[a-z_0-9]+)['"`]/g)) names.add(m[1]);
  return [...names];
}

beforeAll(async () => {
  db = await startDatabase();
  rows = (await db.pool.query<Row>(
    `SELECT p.proname AS name, p.oid::regprocedure::text AS signature, p.prosecdef AS definer,
            (SELECT c FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=%') AS path,
            has_function_privilege('anon', p.oid, 'EXECUTE') AS anon,
            has_function_privilege('authenticated', p.oid, 'EXECUTE') AS authenticated,
            has_function_privilege('service_role', p.oid, 'EXECUTE') AS service,
            ARRAY(SELECT format_type(t, NULL) FROM unnest(p.proargtypes) WITH ORDINALITY a(t, i) ORDER BY i) AS args
       FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f'
        AND p.prorettype <> 'trigger'::regtype AND p.proname = ANY($1) ORDER BY 1, 2`, [productionFunctionNames()])).rows;
  if (process.env.FUNCTION_PRIVILEGES_OUT) fs.writeFileSync(process.env.FUNCTION_PRIVILEGES_OUT, JSON.stringify(rows, null, 1) + '\n');
}, 300_000);
afterAll(async () => { await db?.stop(); });

describe('privileges of the production database functions', () => {
  it('no browser role holds the right to execute one', () => {
    expect(rows.length).toBeGreaterThanOrEqual(281);
    expect(rows.filter(r => r.anon || r.authenticated).map(r => r.signature)).toEqual([]);
  });
  it('the server role can execute every one', () => {
    expect(rows.filter(r => !r.service).map(r => r.signature)).toEqual([]);
  });
  it('every function that runs with its owner\'s rights has a fixed search path', () => {
    expect(rows.filter(r => r.definer && !r.path).map(r => r.signature)).toEqual(DEFINER_WITHOUT_FIXED_PATH);
  });
  it.each(['anon', 'authenticated'])('a real call as %s is refused before the function runs', async role => {
    const client = await db.pool.connect();
    const reached: string[] = [];
    try {
      for (const r of rows) {
        await client.query('BEGIN');
        try {
          await client.query(`SET LOCAL ROLE ${role}`);
          await client.query(`SELECT public.${r.name}(${r.args.map(type => `NULL::${type}`).join(', ')})`);
          reached.push(r.signature);
        } catch (error) {
          if ((error as { code?: string }).code !== '42501' || !/permission denied for (function|schema)/.test((error as Error).message)) reached.push(`${r.signature}: ${(error as Error).message}`);
        } finally { await client.query('ROLLBACK'); }
      }
    } finally { client.release(); }
    expect(reached).toEqual([]);
  }, 120_000);
});
