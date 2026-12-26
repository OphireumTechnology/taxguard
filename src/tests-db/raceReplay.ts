import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import pg from 'pg';

/**
 * Opt-in evidence for simultaneous use (npm run test:db:races). Every valid writing request of the PostgreSQL suites is
 * sent twice with a real overlap: the second one starts while the first has written but not committed. The first then
 * commits, exactly as the test expects, and the second is always rolled back. The same request is then made once more,
 * alone, and also rolled back. If the overlapping request writes something that the later one does not, the function
 * counts on nobody else working at the same time. scripts/release/race-report.mjs classifies the results.
 * Local synthetic database only.
 */
export const RACE_DIR = process.env.TAXGUARD_RPC_RACE_DIR;
const RUNS_PER_FUNCTION = 4;
let racing = 0;
const runs = new Map<string, number>();
const readers = new Set<string>();
/** Every request of a function that started, and how many are being raced now: another one of the same function can change what the later copy sees. */
const started = new Map<string, number>(), active = new Map<string, number>();
const file = `race-${process.pid}-${randomBytes(4).toString('hex')}.jsonl`;
const record = (line: unknown) => { fs.mkdirSync(RACE_DIR!, { recursive: true }); fs.appendFileSync(path.join(RACE_DIR!, file), JSON.stringify(line) + '\n'); };
type Outcome = { ok: boolean; code?: string; message?: string; writes?: Record<string, number>; sameAnswer?: boolean };

const counts = async (client: pg.PoolClient) => new Map((await client.query(
  'SELECT relname, n_tup_ins + n_tup_upd + n_tup_del AS n FROM pg_stat_xact_user_tables')).rows.map(r => [r.relname as string, Number(r.n)]));
async function attempt(client: pg.PoolClient, sql: string, values: unknown[]): Promise<{ outcome: Outcome; answer?: unknown }> {
  const before = await counts(client);
  try {
    const answer = (await client.query(sql, values)).rows[0].r, after = await counts(client);
    return { answer, outcome: { ok: true, writes: Object.fromEntries([...after].map(([t, n]) => [t, n - (before.get(t) ?? 0)] as const).filter(([, n]) => n > 0).sort()) } };
  } catch (error: any) { return { outcome: { ok: false, code: error.code, message: String(error.message).slice(0, 160) } }; }
}

const spares = new WeakMap<pg.Pool, pg.Pool>();
function spare(pool: pg.Pool) {
  let own = spares.get(pool);
  if (!own) { own = new pg.Pool({ ...pool.options, password: pool.options.password, max: 4, idleTimeoutMillis: 500, allowExitOnIdle: true }); own.on('error', () => undefined); spares.set(pool, own);
    const end = pool.end.bind(pool) as () => Promise<void>, spareOnes = own;
    pool.end = (async () => { await spareOnes.end(); return end(); }) as typeof pool.end; }
  return own;
}

/** The result of the real request, committed; or its error, rolled back. Null when this function has been raced enough. */
export async function raceTwice(pool: pg.Pool, name: string, sql: string, values: unknown[], olderDatabase = false): Promise<{ answer: unknown } | null> {
  started.set(name, (started.get(name) ?? 0) + 1);
  // Requests waiting for the first one's lock may hold every other connection of the test's pool, so the second one has its own.
  if ((runs.get(name) ?? 0) >= RUNS_PER_FUNCTION || racing >= 4) return null;
  racing++;
  const startedBefore = started.get(name); let alongside = (active.get(name) ?? 0) > 0;
  active.set(name, (active.get(name) ?? 0) + 1);
  const first = await pool.connect().catch(error => { racing--; active.set(name, active.get(name)! - 1); throw error; });
  let open = false;
  try {
    await first.query('BEGIN'); open = true;
    const before = await counts(first);
    const answer = (await first.query(sql, values)).rows[0].r;
    const wrote = [...await counts(first)].filter(([t, n]) => n !== (before.get(t) ?? 0)).map(([t]) => t).sort();
    if (!wrote.length) { await first.query('COMMIT'); open = false; if (!readers.has(name)) { readers.add(name); record({ fn: name, wrote, ...(olderDatabase ? { olderDatabase } : {}) }); } return { answer }; }
    runs.set(name, (runs.get(name) ?? 0) + 1);
    const second = await spare(pool).connect();
    try {
      await second.query('BEGIN'); await second.query(`SET LOCAL lock_timeout = '10s'`);
      const pid = (await second.query('SELECT pg_backend_pid() AS pid')).rows[0].pid as number;
      let settled = false, waited = false;
      const overlapping = attempt(second, sql, values).finally(() => { settled = true; });
      for (const end = Date.now() + 3_000; !settled && !waited && Date.now() < end;) {
        waited = (await first.query('SELECT cardinality(pg_blocking_pids($1)) > 0 AS waits', [pid])).rows[0].waits;
        if (!waited) await new Promise(resolve => setTimeout(resolve, 5));
      }
      await first.query('COMMIT'); open = false;
      const during = await overlapping;
      await second.query('ROLLBACK');
      await second.query('BEGIN');
      const later = await attempt(second, sql, values);
      await second.query('ROLLBACK');
      const same = (x: unknown) => JSON.stringify(x) === JSON.stringify(answer);
      if (during.outcome.ok) during.outcome.sameAnswer = same(during.answer);
      if (later.outcome.ok) later.outcome.sameAnswer = same(later.answer);
      alongside ||= started.get(name) !== startedBefore;
      if (alongside) runs.set(name, runs.get(name)! - 1); // does not use up the runs that show the function alone
      record({ fn: name, wrote, waited, ...(alongside ? { alongside } : {}), ...(olderDatabase ? { olderDatabase } : {}), overlapping: during.outcome, later: later.outcome });
    } finally { await second.query('ROLLBACK').catch(() => undefined); second.release(); }
    return { answer };
  } finally {
    if (open) await first.query('ROLLBACK').catch(() => undefined);
    first.release(); racing--; active.set(name, active.get(name)! - 1);
  }
}
