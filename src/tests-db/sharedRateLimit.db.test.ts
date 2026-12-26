import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import pg from 'pg';
import { startDatabase, type TestDatabase } from './harness';
import { SharedRateLimiter, SqlRateLimitStore } from '../server/security/sharedRateLimit';

// Real PostgreSQL with every migration and proposal applied, including proposal 20261221090000. Two independent
// connection pools stand in for two server instances. Synthetic keys only.
let db: TestDatabase;
beforeAll(async () => { db = await startDatabase(); }, 240000);
afterAll(async () => { await db?.stop(); });

const hit = async (c: pg.Client | pg.Pool, policy: string, key: string, limit: number, windowSeconds: number) =>
  (await c.query('SELECT * FROM public.taxguard_rate_limit_hit($1,$2,$3,$4)', [policy, key, limit, windowSeconds])).rows[0];

// Bursts must not straddle a fixed window boundary.
async function awayFromBoundary(windowSeconds: number) {
  const s = Number((await db.pool.query(`SELECT extract(epoch FROM clock_timestamp())::float AS s`)).rows[0].s) % windowSeconds;
  if (s > windowSeconds - 15) await new Promise(r => setTimeout(r, (windowSeconds - s + 1) * 1000));
}

describe('shared rate limits on a real PostgreSQL server', () => {
  it('admits exactly the limit when 60 requests from two servers arrive at once', async () => {
    await awayFromBoundary(300);
    const clients = await Promise.all(Array.from({ length: 30 }, () => db.connect()));
    try {
      const key = 'a'.repeat(64);
      const results = await Promise.all([...clients, ...clients].map(c => hit(c, 'auth.register.ip', key, 25, 300)));
      expect(results.filter(r => r.allowed)).toHaveLength(25);
      expect(results.filter(r => !r.allowed).every(r => r.remaining === 0 && r.retry_after_seconds > 0)).toBe(true);
      const row = (await db.pool.query(`SELECT hits FROM taxguard_rate_limit_counters WHERE key_hash = $1`, [key])).rows;
      expect(row).toEqual([{ hits: 26 }]);
    } finally { await Promise.all(clients.map(c => c.end())); }
  }, 60000);

  it('two limiters with the same secret share one count; a different key is independent', async () => {
    await awayFromBoundary(60);
    const secret = 'k'.repeat(48);
    const a = new SharedRateLimiter({ store: new SqlRateLimitStore((q, p) => db.pool.query(q, p)), keySecret: secret });
    const poolB = db.pool; // same server, separate limiter instance and connections
    const b = new SharedRateLimiter({ store: new SqlRateLimitStore((q, p) => poolB.query(q, p)), keySecret: secret });
    const out = [];
    for (let i = 0; i < 4; i++) { out.push((await a.check('auth.recovery.account', { account: 'synthetic@example.test' })).allowed); out.push((await b.check('auth.recovery.account', { account: 'synthetic@example.test' })).allowed); }
    expect(out.filter(Boolean)).toHaveLength(3);
    expect((await a.check('auth.recovery.account', { account: 'other@example.test' })).allowed).toBe(true);
    const stored = (await db.pool.query(`SELECT key_hash FROM taxguard_rate_limit_counters WHERE policy = 'auth.recovery.account'`)).rows.map(r => r.key_hash).join(' ');
    expect(stored).not.toContain('example');
  }, 60000);

  it('rejects malformed arguments and never stores a raw value', async () => {
    for (const args of [['Bad Policy', 'a'.repeat(64), 5, 60], ['p.x', 'not-a-hash', 5, 60], ['p.x', 'b'.repeat(64), 0, 60], ['p.x', 'b'.repeat(64), 5, 90000]]) {
      await expect(db.pool.query('SELECT * FROM public.taxguard_rate_limit_hit($1,$2,$3,$4)', args)).rejects.toThrow('RATE_LIMIT_INVALID_ARGUMENT');
    }
    await expect(db.pool.query(`INSERT INTO taxguard_rate_limit_counters VALUES ('p.x','198.51.100.7',now(),1,now())`)).rejects.toThrow();
  });

  it('purges only expired windows, in bounded batches', async () => {
    await db.pool.query(`INSERT INTO taxguard_rate_limit_counters VALUES
      ('p.old', repeat('1', 64), now() - interval '2 hours', 3, now() - interval '1 hour'),
      ('p.old', repeat('2', 64), now() - interval '2 hours', 3, now() - interval '1 hour'),
      ('p.old', repeat('3', 64), now() - interval '2 hours', 3, now() - interval '1 hour'),
      ('p.new', repeat('4', 64), now(), 1, now() + interval '1 hour')`);
    expect((await db.pool.query('SELECT public.taxguard_rate_limit_purge(2) AS n')).rows[0].n).toBe(2);
    expect((await db.pool.query('SELECT public.taxguard_rate_limit_purge(100) AS n')).rows[0].n).toBe(1);
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_rate_limit_counters WHERE policy IN ('p.old','p.new')`)).rows[0].n).toBe(1);
  });

  it('client roles cannot read the counters or call the functions; service_role may only execute', async () => {
    const r = (await db.pool.query(`SELECT
      has_table_privilege('anon','public.taxguard_rate_limit_counters','SELECT') AS anon_t,
      has_table_privilege('authenticated','public.taxguard_rate_limit_counters','SELECT') AS auth_t,
      has_table_privilege('service_role','public.taxguard_rate_limit_counters','SELECT,INSERT,UPDATE,DELETE') AS svc_t,
      has_function_privilege('anon','public.taxguard_rate_limit_hit(text,text,integer,integer)','EXECUTE') AS anon_f,
      has_function_privilege('authenticated','public.taxguard_rate_limit_hit(text,text,integer,integer)','EXECUTE') AS auth_f,
      has_function_privilege('service_role','public.taxguard_rate_limit_hit(text,text,integer,integer)','EXECUTE') AS svc_f,
      has_function_privilege('service_role','public.taxguard_rate_limit_purge(integer)','EXECUTE') AS svc_p,
      (SELECT relrowsecurity FROM pg_class WHERE oid = 'public.taxguard_rate_limit_counters'::regclass) AS rls`)).rows[0];
    expect(r).toEqual({ anon_t: false, auth_t: false, svc_t: false, anon_f: false, auth_f: false, svc_f: true, svc_p: true, rls: true });
  });
});
