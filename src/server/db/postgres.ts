import path from 'node:path';
import fs from 'node:fs';
import { Pool, type PoolClient } from 'pg';
import { assertLocalDevelopmentDatabase } from './developmentDatabaseGuard';


export interface QueryResult<T extends Record<string, any> = Record<string, any>> {
  rows: T[];
  rowCount: number;
}

export interface DbTransactionOptions {
  lockTimeoutMs?: number;
  statementTimeoutMs?: number;
}

export interface DbClient {
  readonly engine: 'pg' | 'pglite';
  readonly location: string;
  query<T extends Record<string, any> = Record<string, any>>(
    sql: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
  withTransaction<T>(
    fn: (tx: DbTransaction) => Promise<T>,
    options?: DbTransactionOptions,
  ): Promise<T>;
  close(): Promise<void>;
}

export interface DbTransaction {
  query<T extends Record<string, any> = Record<string, any>>(
    sql: string,
    params?: unknown[],
  ): Promise<QueryResult<T>>;
  exec(sql: string): Promise<void>;
}

class AsyncMutex {
  private chain: Promise<void> = Promise.resolve();
  runExclusive<T>(fn: () => Promise<T>): Promise<T> {
    const next = this.chain.then(fn, fn);
    this.chain = next.then(
      () => undefined,
      () => undefined,
    );
    return next;
  }
}

export async function createPgAdapter(options?: {
  databaseUrl?: string;
  pgliteDir?: string;
}): Promise<DbClient> {
  // Who names a folder or memory gets exactly that, whatever address the environment holds.
  const databaseUrl = (options?.databaseUrl ?? (options?.pgliteDir === undefined ? process.env.DATABASE_URL : undefined) ?? '').trim();
  if (databaseUrl && process.env.NODE_ENV !== 'production') assertLocalDevelopmentDatabase({ DATABASE_URL: databaseUrl });

  if (databaseUrl) {
    const pool = new Pool({
      connectionString: databaseUrl,
      max: Number(process.env.PG_POOL_MAX || 15),
      idleTimeoutMillis: 30_000,
      connectionTimeoutMillis: 10_000,
      ssl: databaseUrl.includes('sslmode=disable') ? false : undefined,
    });
    pool.on('error', (err) => {
      console.error('[TaxGuard Postgres Pool Error]', err.message);
    });

    // Verify connectivity immediately
    await pool.query('SELECT 1');

    return {
      engine: 'pg',
      location: databaseUrl.replace(/:[^:@/]+@/, ':***@'),
      async query<T extends Record<string, any>>(sql: string, params: unknown[] = []) {
        const res = await pool.query<T>(sql, params);
        return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
      },
      async exec(sql: string) {
        await pool.query(sql);
      },
      async withTransaction<T>(fn: (tx: DbTransaction) => Promise<T>, txOpts?: DbTransactionOptions) {
        const client: PoolClient = await pool.connect();
        try {
          await client.query('BEGIN');
          if (txOpts?.lockTimeoutMs) {
            await client.query(`SET LOCAL lock_timeout = '${Math.max(100, Math.floor(txOpts.lockTimeoutMs))}ms'`);
          }
          if (txOpts?.statementTimeoutMs) {
            await client.query(`SET LOCAL statement_timeout = '${Math.max(500, Math.floor(txOpts.statementTimeoutMs))}ms'`);
          }
          const tx: DbTransaction = {
            async query<R extends Record<string, any>>(sql: string, params: unknown[] = []) {
              const res = await client.query<R>(sql, params);
              return { rows: res.rows, rowCount: res.rowCount ?? res.rows.length };
            },
            async exec(sql: string) {
              await client.query(sql);
            },
          };
          const out = await fn(tx);
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK').catch(() => undefined);
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
  }

  if (process.env.NODE_ENV === 'production') throw new Error('DATABASE_URL is required for PostgreSQL authority');
  const { PGlite } = await import('@electric-sql/pglite');
  const targetDir = (options?.pgliteDir ?? process.env.TAXGUARD_PG_DATA_DIR ?? './.taxguard-pgdata').trim();
  const isMemory = targetDir === 'memory://' || targetDir === ':memory:';
  if (!isMemory) {
    const abs = path.resolve(process.cwd(), targetDir);
    fs.mkdirSync(abs, { recursive: true });
  }
  const pg = isMemory ? new PGlite() : new PGlite(path.resolve(process.cwd(), targetDir));
  await pg.waitReady;
  const mutex = new AsyncMutex();

  return {
    engine: 'pglite',
    location: isMemory ? 'memory://' : path.resolve(process.cwd(), targetDir),
    async query<T extends Record<string, any>>(sql: string, params: unknown[] = []) {
      return mutex.runExclusive(async () => {
        const res = await pg.query<T>(sql, params);
        return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
      });
    },
    async exec(sql: string) {
      await mutex.runExclusive(async () => {
        await pg.exec(sql);
      });
    },
    async withTransaction<T>(fn: (tx: DbTransaction) => Promise<T>, txOpts?: DbTransactionOptions) {
      return mutex.runExclusive(async () => {
        await pg.exec('BEGIN');
        try {
          if (txOpts?.lockTimeoutMs) {
            await pg.exec(`SET LOCAL lock_timeout = '${Math.max(100, Math.floor(txOpts.lockTimeoutMs))}ms'`);
          }
          if (txOpts?.statementTimeoutMs) {
            await pg.exec(`SET LOCAL statement_timeout = '${Math.max(500, Math.floor(txOpts.statementTimeoutMs))}ms'`);
          }
          const tx: DbTransaction = {
            async query<R extends Record<string, any>>(sql: string, params: unknown[] = []) {
              const res = await pg.query<R>(sql, params);
              return { rows: res.rows, rowCount: res.affectedRows ?? res.rows.length };
            },
            async exec(sql: string) {
              await pg.exec(sql);
            },
          };
          const out = await fn(tx);
          await pg.exec('COMMIT');
          return out;
        } catch (err) {
          await pg.exec('ROLLBACK').catch(() => undefined);
          throw err;
        }
      });
    },
    async close() {
      await pg.close();
    },
  };
}

let singletonDb: DbClient | null = null;
let initPromise: Promise<DbClient> | null = null;

export async function getDb(): Promise<DbClient> {
  if (singletonDb) return singletonDb;
  if (!initPromise) {
    initPromise = createPgAdapter().then((db) => {
      singletonDb = db;
      return db;
    });
  }
  return initPromise;
}

export function setDbInstance(db: DbClient | null): void {
  singletonDb = db;
  initPromise = db ? Promise.resolve(db) : null;
}

export async function closeDb(): Promise<void> {
  if (singletonDb) {
    const db = singletonDb;
    singletonDb = null;
    initPromise = null;
    await db.close();
  }
}
