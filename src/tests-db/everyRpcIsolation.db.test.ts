import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

// A refused call is no evidence that a function works, so this file stays out of the function coverage count.
vi.hoisted(() => { delete process.env.TAXGUARD_RPC_COVERAGE_DIR; });

/**
 * MR38 (03.25): every database function the production server names is called with a real tenant and a real client, but
 * by a person who has no right to them. It must write nothing and must not return that client's personal data.
 * A function without a person among its arguments cannot decide this itself; those are listed, so that a new one is
 * noticed. Real PostgreSQL, synthetic data, one rolled-back transaction per call.
 */
const T = 'tenantIsolation', T2 = 'tenantIsolationOther', SECRET = 'Zq Isolation Marker';
const ACTOR = /^p_(actor|actor_uid|actor_id|uid|user|user_uid|user_id|viewer|staff|staff_uid|reviewer|requester|caller|approver|preparer|by|inviter)$/;
let db: TestDatabase;
let victim = '', victimEngagement = '';
type Fn = { name: string; signature: string; args: { name: string; type: string }[] };
const functions: Fn[] = [];

function productionFunctionNames() {
  const files = execFileSync('git', ['ls-files', 'server.ts', 'src/server/*.ts', 'src/server/**/*.ts'], { encoding: 'utf8' }).split('\n').filter(Boolean);
  const names = new Set<string>();
  for (const file of files) for (const m of fs.readFileSync(file, 'utf8').matchAll(/['"`](taxguard_[a-z_0-9]+)['"`]/g)) names.add(m[1]);
  return [...names];
}

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic practice'), ('${T2}', 'Other synthetic practice')`);
  const register = async (tenant: string, uid: string, name: string) => {
    const { data, error } = await pgRpc(db.pool).rpc('taxguard_register_client_with_onboarding', { p_tenant: tenant, p_uid: uid, p_email: `${uid}@example.test`, p_name: name });
    if (error) throw new Error(JSON.stringify(error));
    return data.clientId as string;
  };
  victim = await register(T, 'iso-victim', SECRET);
  await register(T, 'iso-neighbour', 'Synthetic neighbour');
  await register(T2, 'iso-foreign', 'Synthetic foreigner');
  victimEngagement = 'eng-isolation';
  await db.pool.query(`INSERT INTO taxguard_engagements (tenant_id, client_id, engagement_id, type, title, status, created_by) VALUES ($1,$2,$3,'tax_preparation','Synthetic','draft','iso-victim')`, [T, victim, victimEngagement]);
  const rows = (await db.pool.query(
    `SELECT p.proname AS name, p.oid::regprocedure::text AS signature,
       COALESCE((SELECT json_agg(json_build_object('name', COALESCE(p.proargnames[i], ''), 'type', format_type(p.proargtypes[i-1], NULL)) ORDER BY i) FROM generate_series(1, p.pronargs) i), '[]') AS args
     FROM pg_proc p WHERE p.pronamespace = 'public'::regnamespace AND p.prokind = 'f' AND p.proname = ANY($1) AND p.prorettype <> 'trigger'::regtype ORDER BY 1, 2`, [productionFunctionNames()])).rows;
  functions.push(...rows);
}, 240_000);
afterAll(async () => { await db?.stop(); });

function argument(arg: { name: string; type: string }, person: string): unknown {
  if (/^p_tenant(_id)?$/.test(arg.name)) return T;
  if (/^p_client(_id)?$/.test(arg.name)) return victim;
  if (/^p_engagement(_id)?$/.test(arg.name)) return victimEngagement;
  if (ACTOR.test(arg.name)) return person;
  if (arg.type.endsWith('[]')) return arg.type === 'uuid[]' ? '{00000000-0000-4000-8000-000000000038}' : /int|numeric/.test(arg.type) ? '{1}' : '{synthetic}';
  if (arg.type === 'uuid') return '00000000-0000-4000-8000-000000000038';
  if (/^jsonb?$/.test(arg.type)) return '{}';
  if (arg.type === 'boolean') return 'true';
  if (/int|numeric|double|real/.test(arg.type)) return /year/.test(arg.name) ? '2025' : '1';
  if (/^date$|timestamp/.test(arg.type)) return '2026-12-31';
  if (arg.type === 'interval') return '1 hour';
  if (arg.type === 'bytea') return '\\x38';
  if (/hash|digest|sha/.test(arg.name)) return 'a'.repeat(64);
  if (/role/.test(arg.name)) return 'accountant';
  if (/email/.test(arg.name)) return 'nobody@example.test';
  return 'synthetic-value';
}

/** Rows this session has written so far. PostgreSQL keeps counting rolled-back rows, so only a difference means a write. */
const writes = async (client: pg.PoolClient) => new Map((await client.query(
  'SELECT relname, n_tup_ins + n_tup_upd + n_tup_del AS n FROM pg_stat_xact_user_tables')).rows.map(r => [r.relname as string, Number(r.n)]));

async function attempt(client: pg.PoolClient, fn: Fn, person: string) {
  await client.query('BEGIN');
  try {
    const values = fn.args.map(a => argument(a, person));
    const name = fn.signature.slice(0, fn.signature.indexOf('('));
    const list = fn.args.map((a, i) => `$${i + 1}::text::${a.type}`).join(', ');
    const before = await writes(client);
    const result = await client.query(`SELECT to_jsonb(r)::text AS r FROM (SELECT ${name.startsWith('public.') ? name : 'public.' + name}(${list}) AS v) r`, values);
    const written = [...await writes(client)].filter(([table, n]) => n !== (before.get(table) ?? 0)).map(([table]) => table).sort();
    const text = JSON.stringify(result.rows);
    return { refused: false, written, leaked: text.includes(SECRET) || text.includes('iso-victim@example.test') };
  } catch (error) {
    const code = (error as { code?: string }).code ?? '';
    return { refused: true, written: [] as string[], leaked: String((error as Error).message).includes(SECRET), code, message: (error as Error).message };
  } finally { await client.query('ROLLBACK'); }
}

/** These write by design, and only this: a new person's own records, and the log of refused requests. */
const EXPECTED_WRITES: Record<string, string[]> = {
  taxguard_provision_client_identity: ['taxguard_audit_log', 'taxguard_client_id_sequence', 'taxguard_clients', 'taxguard_identities', 'taxguard_members'],
  taxguard_register_client_with_onboarding: ['taxguard_audit_log', 'taxguard_client_id_sequence', 'taxguard_client_onboarding', 'taxguard_clients', 'taxguard_identities', 'taxguard_members'],
  taxguard_security_event_record: ['taxguard_audit_log', 'taxguard_security_event_windows'],
};

describe('every production database function', () => {
  it('writes nothing and discloses nothing for a person without rights', async () => {
    expect(functions.length).toBeGreaterThanOrEqual(281);
    const withPerson = functions.filter(f => f.args.some(a => ACTOR.test(a.name)));
    const problems: string[] = [], brokenCalls: string[] = [];
    let refused = 0, empty = 0;
    const reasons = new Map<string, number>(), answered = new Set<string>();
    const client = await db.pool.connect();
    try {
      for (const fn of withPerson) for (const person of ['iso-nobody', 'iso-neighbour', 'iso-foreign']) {
        const r = await attempt(client, fn, person);
        if (r.written.some(t => !EXPECTED_WRITES[fn.name]?.includes(t))) problems.push(`${fn.name} as ${person} wrote ${r.written.join(',')}`);
        if (r.leaked) problems.push(`${fn.name} as ${person} disclosed the client`);
        if (r.refused) { refused++; if (r.code !== 'P0001') brokenCalls.push(`${fn.name} ${r.code} ${r.message}`); reasons.set(r.message!, (reasons.get(r.message!) ?? 0) + 1); } else { empty++; answered.add(`${fn.name} ${person}`); }
      }
    } finally { client.release(); }
    if (process.env.RPC_ISOLATION_OUT) fs.writeFileSync(process.env.RPC_ISOLATION_OUT, JSON.stringify({ functions: functions.length, withPerson: withPerson.length, calls: withPerson.length * 3, refused, empty, reasons: Object.fromEntries([...reasons].sort((a, b) => b[1] - a[1])), answered: [...answered],
      problems, otherErrors: [...new Set(brokenCalls)], withoutPerson: functions.filter(f => !withPerson.includes(f)).map(f => f.signature) }, null, 1) + '\n');
    expect(problems).toEqual([]);
  }, 240_000);
});
