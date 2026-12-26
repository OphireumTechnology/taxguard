import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Opt-in authorization evidence (npm run test:db:authorization). Before a valid request of any database test runs, the
 * very same request is made as people who have no right to it, in one transaction that is always rolled back. When the
 * real request then succeeds, only the person differs, so a refusal is an authorization decision and not an input check.
 * scripts/release/authorization-report.mjs merges and classifies the results. Synthetic data on a local database only.
 * Used by the PostgreSQL suites (harness.ts) and by the in-process ones (src/tests/helpers/pgliteRpc.ts).
 */
export const AUTHZ_DIR = process.env.TAXGUARD_RPC_AUTHZ_DIR;
const ACTOR = ['p_assigned_by', 'p_actor', 'p_actor_uid', 'p_actor_id', 'p_uid', 'p_user', 'p_user_id', 'p_viewer', 'p_requester', 'p_caller'];
const CONTROLS_PER_FUNCTION = 4;
const OTHER_TENANT = 'authz-other-practice';
/** Everyone but the last two is a real, active member; "other practice" people belong to a second synthetic practice. */
export const PEOPLE = [
  { id: 'unrelated client', uid: 'authz-client', role: 'client', status: 'active', own: true },
  { id: 'unassigned accountant', uid: 'authz-accountant', role: 'accountant', status: 'active', own: true },
  { id: 'unassigned reviewer', uid: 'authz-reviewer', role: 'reviewer', status: 'active', own: true },
  { id: 'operations staff', uid: 'authz-operations', role: 'operations', status: 'active', own: true },
  { id: 'other practice client', uid: 'authz-client-b', role: 'client', status: 'active', own: false },
  { id: 'other practice administrator', uid: 'authz-admin-b', role: 'admin', status: 'active', own: false },
  { id: 'disabled administrator', uid: 'authz-disabled', role: 'admin', status: 'disabled', own: true },
  { id: 'unknown person', uid: 'authz-nobody', role: '', status: '', own: true },
] as const;

type Outcome = { person: string; outcome: string; code?: string; message?: string; writes?: string[]; sameAnswer?: boolean; markers?: string[]; sample?: string };
type Entry = { fn: string; actorArg: string; actor: string; ok: boolean; error?: string; people: Outcome[] };
export interface ReplayClient { query(sql: string, values?: unknown[]): Promise<{ rows: any[] }> }
/** Runs the attempts in one transaction and always rolls it back. */
export type RolledBack = (attempts: (client: ReplayClient) => Promise<void>) => Promise<void>;
const controls = new Map<string, number>();
const file = `authz-${process.pid}-${randomBytes(4).toString('hex')}.jsonl`;

/** One line per request, written at once, so nothing is lost when a test process ends early. */
function record(entry: Entry) {
  fs.mkdirSync(AUTHZ_DIR!, { recursive: true });
  fs.appendFileSync(path.join(AUTHZ_DIR!, file), JSON.stringify(entry) + '\n');
}

const writes = async (client: ReplayClient) => new Map((await client.query(
  'SELECT relname, n_tup_ins + n_tup_upd + n_tup_del AS n FROM pg_stat_xact_user_tables')).rows.map(r => [r.relname as string, Number(r.n)]));

async function seed(client: ReplayClient, tenant: string) {
  await client.query(`INSERT INTO taxguard_tenants(id, name) VALUES ($1, 'Other synthetic practice') ON CONFLICT DO NOTHING`, [OTHER_TENANT]);
  for (const p of PEOPLE) {
    if (!p.role) continue;
    const home = p.own ? tenant : OTHER_TENANT, client_id = p.role === 'client' ? `CL-${p.uid}` : null;
    if (client_id) await client.query(`INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name, email) VALUES ($1, $2, $3, 'Synthetic outsider', $4)`, [home, client_id, p.uid, `${p.uid}@example.test`]);
    await client.query(`INSERT INTO taxguard_identities(tenant_id, uid, user_data) VALUES ($1, $2, $3)`, [home, p.uid,
      JSON.stringify({ id: p.uid, tenantId: home, role: p.role, status: p.status, email: `${p.uid}@example.test`, ...(client_id ? { clientId: client_id } : {}) })]);
    await client.query(`INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ($1, $2, $3, $4, $5)`, [home, p.uid, p.role, p.status, client_id]);
  }
}

/** Returns a callback for the outcome of the real request, or null when the request is not replayed. */
export async function replayAsOutsiders(rolledBack: RolledBack, name: string, args: Record<string, unknown>, sql: string, keys: string[], values: unknown[]) {
  const actorArg = ACTOR.find(a => a in args), tenant = String(args.p_tenant ?? args.p_tenant_id ?? '');
  if (!actorArg || !tenant || typeof args[actorArg] !== 'string' || (controls.get(name) ?? 0) >= CONTROLS_PER_FUNCTION) return null;
  const people: Outcome[] = [], answers = new Map<Outcome, string>();
  const attempts = async (client: ReplayClient) => {
    await client.query(`SET LOCAL lock_timeout = '750ms'`);
    // Client facts that must not appear in an outsider's answer.
    const facts = (await client.query(`SELECT client_id, name, email, phone, owner_uid FROM taxguard_clients WHERE tenant_id = $1`, [tenant])).rows
      .flatMap(r => Object.entries(r) as [string, string | null][]).filter(([, v]) => v && v.length > 3) as [string, string][];
    await seed(client, tenant);
    for (const p of PEOPLE) {
      const result: Outcome = { person: p.id, outcome: '' };
      people.push(result);
      const before = await writes(client);
      await client.query('SAVEPOINT attempt');
      try {
        const answer = await client.query(sql, values.map((v, i) => keys[i] === actorArg ? p.uid : v));
        const text = JSON.stringify(answer.rows[0]?.r ?? null);
        result.outcome = 'ANSWERED';
        result.writes = [...await writes(client)].filter(([t, n]) => n !== (before.get(t) ?? 0)).map(([t]) => t).sort();
        // A value the caller supplied itself is not a disclosure when it is echoed.
        const given = JSON.stringify(values);
        result.markers = [...new Set(facts.filter(([, v]) => text.includes(v) && !given.includes(v)).map(([k]) => k))];
        result.sample = text.slice(0, 220);
        answers.set(result, text);
      } catch (error) {
        const e = error as { code?: string; message?: string };
        Object.assign(result, { outcome: e.code === '55P03' ? 'NOT_EXECUTED' : 'REFUSED', code: e.code, message: e.message?.slice(0, 160) });
      }
      await client.query('ROLLBACK TO SAVEPOINT attempt');
    }
  };
  try { await rolledBack(attempts); }
  catch (error) { if (!people.length) people.push({ person: 'setup', outcome: 'NOT_EXECUTED', message: (error as Error).message.slice(0, 160) }); }
  return (data: unknown, error: { message?: string } | null) => {
    if (!error) controls.set(name, (controls.get(name) ?? 0) + 1);
    const real = JSON.stringify(data ?? null);
    for (const [result, text] of answers) result.sameAnswer = text === real && !['null', '[]', '{}', 'true', 'false'].includes(text);
    record({ fn: name, actorArg, actor: String(args[actorArg]), ok: !error, ...(error ? { error: error.message?.slice(0, 120) } : {}), people });
  };
}
