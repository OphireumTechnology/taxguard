import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import net from 'node:net';
import { execFile, type ChildProcess } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { promisify } from 'node:util';
import EmbeddedPostgres from 'embedded-postgres';
import pg from 'pg';
import { buildMigrationManifest } from '../../scripts/staging/migration-manifest.mjs';
import { AUTHZ_DIR, replayAsOutsiders, type RolledBack } from './authorizationReplay';
import { RACE_DIR, raceTwice } from './raceReplay';
import {buildReviewBundle} from '../../scripts/staging/migration-review-bundle.mjs';
import { waitForDatabaseDisconnect } from './waitForDatabaseDisconnect';

// Non-production database harness: a throw-away local PostgreSQL server (embedded-postgres
// binaries) listening on 127.0.0.1 only, on a random free port, with a random password and a data
// directory that is deleted on stop. It never reads Supabase credentials or environment and never
// connects anywhere but loopback. Synthetic data only.
const ROOT = process.env.TAXGUARD_DB_TEST_DIR || path.join(os.tmpdir(), 'taxguard-db-tests');
const execFileAsync = promisify(execFile);
if (process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL) {
  // Defence in depth: the harness never uses these, but refuse to run beside a configured project.
  throw new Error('Refusing to run database tests with a Supabase project configured in the environment.');
}

async function freePort() {
  return new Promise<number>((resolve, reject) => {
    const s = net.createServer(); s.unref(); s.on('error', reject);
    s.listen(0, '127.0.0.1', () => { const port = (s.address() as net.AddressInfo).port; s.close(() => resolve(port)); });
  });
}

// Opt-in evidence: with TAXGUARD_RPC_COVERAGE_DIR set, each database writes how often every public function
// really ran (PostgreSQL's own counters, reset after the migrations). scripts/release/rpc-coverage.mjs merges them.
const COVERAGE_DIR = process.env.TAXGUARD_RPC_COVERAGE_DIR;
async function writeFunctionCoverage(config: pg.ClientConfig) {
  const client = new pg.Client(config);
  await client.connect();
  try {
    const calls = await client.query<{ name: string; calls: number }>(
      `SELECT funcname AS name, sum(calls)::int AS calls FROM pg_stat_user_functions WHERE schemaname='public' GROUP BY 1 ORDER BY 1`);
    fs.mkdirSync(COVERAGE_DIR!, { recursive: true });
    fs.writeFileSync(path.join(COVERAGE_DIR!, `rpc-${process.pid}-${randomBytes(4).toString('hex')}.json`),
      JSON.stringify(Object.fromEntries(calls.rows.map(row => [row.name, row.calls]))));
  } finally { await client.end(); }
}

export type TestDatabase = {
  /** A new independent connection (a separate backend session). */
  connect(): Promise<pg.Client>;
  pool: pg.Pool;
  restart(): Promise<void>;
  stop(): Promise<void>;
};

/** Called once before the first migration (no entry) and again after each one, in execution order. */
export type EntryHook = (pool: pg.Pool, entry?: { file: string; kind: string }) => Promise<void>;

/** `empty`: a server without schemas or migrations, for a suite that builds its own. */
export async function startDatabase(options: { empty?: boolean; durable?: boolean;reviewBundle?:boolean;verifyReplayFiles?:string[];onEntry?:EntryHook } = {}): Promise<TestDatabase> {
  fs.mkdirSync(ROOT, { recursive: true });
  // Never sweep a shared temp root by age: another live test process may own an old database.
  // Each handle below owns and removes only the unique directory it created.
  const databaseDir = path.join(ROOT, 'pg-' + process.pid + '-' + randomBytes(4).toString('hex'));
  const removeOwnedDirectory = () => {
    const resolved = path.resolve(databaseDir);
    if (path.dirname(resolved) !== path.resolve(ROOT) || !path.basename(resolved).startsWith('pg-')) {
      throw new Error('DATABASE_CLEANUP_PATH_DENIED');
    }
    fs.rmSync(resolved, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
  };
  let port = await freePort(); const password = randomBytes(18).toString('hex');
  // Own cleanup with bounded Windows lock retries. The package's nonpersistent stop performs
  // an immediate recursive removal and can fail EBUSY before our guarded cleanup is reached.
  // What the server said last. The package itself rejects a failed start with nothing at all.
  let said: string[] = [];
  const create = () => new EmbeddedPostgres({ databaseDir, port, user: 'postgres', password, persistent: true, initdbFlags: ['--encoding=UTF8'], onLog: message => { said = [...said, String(message).trim()].slice(-20); },
    postgresFlags: ['-c', 'listen_addresses=127.0.0.1', '-c', 'unix_socket_directories=', '-c', 'max_connections=60', '-c', `fsync=${options.durable ? 'on' : 'off'}`,
      ...(COVERAGE_DIR ? ['-c', 'track_functions=all'] : [])] });
  let server = create();
  const start = async () => {
    for (let attempt = 1; ; attempt++) {
      said = [];
      try { await server.start(); return; }
      catch (error) {
        const reason = said.join('\n');
        // Another program took the port between choosing and using it. No test has run yet; take another port.
        if (/could not bind|could not create any TCP\/IP sockets/.test(reason) && attempt < 5) { port = await freePort(); config.port = port; server = create(); continue; }
        throw new Error(`TEST_DATABASE_START_FAILED: ${reason || 'the server said nothing'}`, { cause: error });
      }
    }
  };
  const stopOwnedServer = async () => {
    // embedded-postgres currently fire-and-forgets Windows taskkill. Its root process can exit
    // before taskkill has reaped PostgreSQL's forked workers, leaving postgres.exe locked. Use
    // pg_ctl's synchronous fast shutdown, which waits for the complete postmaster shutdown, then
    // clear the package's private child handle so its exit hook cannot wait on an already-exited
    // process. On POSIX the same pg_ctl contract avoids signal/process-tree timing differences.
    const childState = server as unknown as { process?: ChildProcess };
    const processHandle = childState.process;
    if (processHandle?.exitCode === null && !processHandle.signalCode && processHandle.pid) {
      const pgCtl = path.join(path.dirname(processHandle.spawnfile), process.platform === 'win32' ? 'pg_ctl.exe' : 'pg_ctl');
      await execFileAsync(pgCtl, ['-D', databaseDir, '-m', 'fast', '-w', 'stop'], { timeout: 30000 });
      if (processHandle.exitCode === null && !processHandle.signalCode) {
        await new Promise<void>((resolve, reject) => {
          processHandle.once('exit', () => resolve());
          processHandle.once('error', reject);
        });
      }
    }
    childState.process = undefined;
  };
  const config = { host: '127.0.0.1', port, user: 'postgres', password, database: 'taxguard_test' };
  let pool: pg.Pool | undefined;
  const ownedClients = new Set<pg.Client>();
  const pendingQueries = new Map<pg.Client, Set<Promise<void>>>();
  const clientErrors: Error[] = [];
  const poolErrors: Error[] = [];
  const endingClients = new Map<pg.Client, Promise<void>>();
  const attachPoolErrorHandler = (value: pg.Pool) => { value.on('error', error => { poolErrors.push(error); }); };
  const trackClient = (client: pg.Client) => {
    ownedClients.add(client);
    pendingQueries.set(client, new Set());
    client.on('error', error => { clientErrors.push(error); });
    client.once('end', () => { ownedClients.delete(client); });
    const query = client.query.bind(client) as (...args: any[]) => any;
    (client as any).query = (...args: any[]) => {
      const result = query(...args);
      if (result && typeof result.then === 'function') {
        const pending = pendingQueries.get(client)!;
        let settled!: Promise<void>;
        settled = Promise.resolve(result).then(() => undefined, () => undefined).then(() => { pending.delete(settled); });
        pending.add(settled);
      }
      return result;
    };
    const end = client.end.bind(client);
    (client as any).end = (...args: any[]) => {
      const alreadyEnding = endingClients.get(client);
      if (alreadyEnding) return alreadyEnding;
      const close = Promise.all([...pendingQueries.get(client)!]).then(() => end(...args));
      endingClients.set(client, close);
      return close;
    };
    return client;
  };
  const createPool = () => {
    const value = new pg.Pool({ ...config, max: 20 });
    attachPoolErrorHandler(value);
    pool = value;
    return value;
  };
  const closeDatabaseClients = async () => {
    // Dedicated clients finish every submitted query before terminating. Pool.end waits for
    // checked-out pooled work and closes idle pool clients; event handlers retain any failures.
    const closeResults = await Promise.allSettled([...ownedClients].map(client => client.end()));
    let closeFailure = closeResults.find(result => result.status === 'rejected');
    try { await pool?.end(); } catch (error) { closeFailure ??= { status: 'rejected', reason: error }; }
    const probe = new pg.Client(config);
    probe.on('error', error => { clientErrors.push(error); });
    await probe.connect();
    let liveConnections = 0;
    try {
      liveConnections = await waitForDatabaseDisconnect(async () => {
        const live = await probe.query<{n:number}>(`SELECT count(*)::int AS n FROM pg_stat_activity
          WHERE datname=current_database() AND pid<>pg_backend_pid()`);
        return live.rows[0].n;
      });
    } finally { await probe.end(); }
    if (closeFailure) throw new Error('TEST_DATABASE_CLIENT_CLOSE_FAILED', { cause: closeFailure.reason });
    if (liveConnections !== 0) throw new Error(`TEST_DATABASE_CONNECTIONS_STILL_OPEN:${liveConnections}`);
    if (clientErrors.length || poolErrors.length) throw new Error(`TEST_DATABASE_CLIENT_ERROR:${clientErrors.length + poolErrors.length}`);
  };
  try {
    await server.initialise();
    await start();
    await server.createDatabase('taxguard_test');
    if (options.empty) createPool(); else await compose(createPool(), options.reviewBundle, new Set(options.verifyReplayFiles ?? []), options.onEntry);
    if (COVERAGE_DIR) await pool!.query('SELECT pg_stat_reset()');
  } catch (error) {
    await pool?.end().catch(() => undefined);
    try {
      await stopOwnedServer();
      removeOwnedDirectory();
    } catch (cleanupError) {
      throw new AggregateError([error, cleanupError], 'Test database startup and cleanup failed');
    }
    throw error;
  }
  let stopPromise: Promise<void> | undefined;
  return {
    get pool() { if (!pool) throw new Error('TEST_DATABASE_POOL_STOPPED'); return pool; },
    async connect() { const c = trackClient(new pg.Client(config)); try { await c.connect(); return c; } catch (error) { ownedClients.delete(c); throw error; } },
    async restart() {
      if (!options.durable) throw new Error('DISPOSABLE_DURABLE_TEST_REQUIRED');
      await closeDatabaseClients();
      await stopOwnedServer(); await start();
      clientErrors.length = 0; poolErrors.length = 0;
      createPool();
    },
    async stop() {
      if (stopPromise) return stopPromise;
      stopPromise = (async () => {
        let failure: unknown;
        try { await closeDatabaseClients(); } catch (error) { failure = error; }
        if (COVERAGE_DIR && !failure) await writeFunctionCoverage(config).catch(error => { failure = error; });
        try {
          await stopOwnedServer();
          removeOwnedDirectory();
        } catch (error) {
          failure = failure ? new AggregateError([failure, error], 'Test database shutdown and cleanup failed') : error;
        }
        if (failure) throw failure;
      })();
      return stopPromise;
    },
  };
}

/** Supabase shims, then supabase/migrations, then every proposal in name order (as PGlite composition does). */
export const MIGRATIONS = fs.readdirSync('supabase/migrations').filter(n => n.endsWith('.sql')).sort();
export const PROPOSALS = fs.readdirSync('docs/proposed-migrations').filter(n => /^\d{14}_.+\.sql$/.test(n)).sort();
/** What Supabase provides before the first migration. */
export const SHIMS = `CREATE SCHEMA auth; CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
    CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$; CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS 'SELECT current_user::text';
    CREATE ROLE anon NOLOGIN; CREATE ROLE authenticated NOLOGIN; CREATE ROLE service_role NOLOGIN;`;
async function compose(pool: pg.Pool,reviewBundle=false,verifyReplayFiles=new Set<string>(),onEntry?:EntryHook) {
  const manifest = buildMigrationManifest();
  if (fs.readFileSync('docs/development/staging-migration-manifest.json', 'utf8').replace(/\r\n/g, '\n') !== JSON.stringify(manifest, null, 2) + '\n') throw new Error('STAGING_MIGRATION_MANIFEST_STALE');
  await pool.query(SHIMS);
  await onEntry?.(pool);
  if(reviewBundle){for(const entry of buildReviewBundle().entries){const sql=entry.sql.replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"[^"]+";/gi,'');try{await pool.query(sql);}catch(error:any){throw new Error(`${entry.file} (${entry.source}): ${error.message}`);}}}
  else for (const entry of manifest.entries) {
    const name = path.basename(entry.file);
    await apply(pool, path.dirname(entry.file), name);
    // Replay at the migration's actual DAG position. Replaying an older migration after
    // later overlays have run can overwrite newer definitions and is not an idempotency test.
    if (entry.kind === 'proposal' && verifyReplayFiles.has(name)) {
      const { schemaFingerprint } = await import('../../scripts/staging/schema-fingerprint');
      const before = await schemaFingerprint(pool);
      await apply(pool, path.dirname(entry.file), name);
      const after = await schemaFingerprint(pool);
      if (after.sha256 !== before.sha256) {
        const groups = Object.keys(before.groups).filter(group =>
          JSON.stringify(before.groups[group]) !== JSON.stringify(after.groups[group]));
        throw new Error(`MIGRATION_REPLAY_NOT_IDEMPOTENT:${name}:${groups.join(',')}`);
      }
    }
    await onEntry?.(pool, entry);
  }
}
export async function apply(pool: pg.Pool, dir: string, name: string) {
  const sql = fs.readFileSync(path.join(dir, name), 'utf8').replace(/CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"[^"]+";/gi, '');
  try { await pool.query(sql); } catch (e: any) { throw new Error(`${dir}/${name}: ${e.message}`); }
}

/** Supabase-style rpc() over a real connection (or pool), matching the PGlite adapter used by the stores. */
const rolledBack = (pool: pg.Pool): RolledBack => async attempts => {
  const client = await pool.connect();
  try { await client.query('BEGIN'); await attempts(client); }
  finally { await client.query('ROLLBACK').catch(() => undefined); client.release(); }
};
export function pgRpc(db: pg.Pool | pg.Client) {
  return {
    async rpc(name: string, args: Record<string, unknown>) {
      if (!/^taxguard_[a-z0-9_]+$/.test(name)) throw new Error('unexpected rpc');
      const keys = Object.keys(args);
      const values = keys.map(k => { const v = args[k];
        if (Array.isArray(v) && v.every(x => x === null || typeof x !== 'object')) return v;
        return v !== null && typeof v === 'object' ? JSON.stringify(v) : v; });
      const sql = `SELECT public.${name}(${keys.map((k, i) => `${k} => $${i + 1}`).join(',')}) AS r`;
      const report = AUTHZ_DIR && db instanceof pg.Pool ? await replayAsOutsiders(rolledBack(db), name, args, sql, keys, values) : null;
      try {
        const raced = RACE_DIR && db instanceof pg.Pool ? await raceTwice(db, name, sql, values) : null;
        const data = JSON.parse(JSON.stringify(raced ? raced.answer : (await db.query(sql, values)).rows[0].r));
        report?.(data, null);
        return { data, error: null };
      } catch (error: any) { report?.(null, error); return { data: null, error: { code: error.code, message: error.message, details: error.detail ?? null } }; }
    },
  };
}
