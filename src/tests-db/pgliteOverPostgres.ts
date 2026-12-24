import pg from 'pg';
import { startDatabase, type TestDatabase } from './harness';

/**
 * Stands in for the in-process database of the unit suites (vitest.functions.config.ts), so that the same tests run on
 * a real, disposable PostgreSQL server. Only what those suites use is implemented.
 */
pg.types.setTypeParser(20, Number); // PGlite answers 64-bit counts as numbers
type Tx = { query: PGlite['query']; exec: PGlite['exec']; rollback: () => Promise<void> };
const stopped = new Map<string, Promise<TestDatabase>>();
export class PGlite {
  private readonly started: Promise<{ database: TestDatabase; session: pg.Client }>;
  readonly waitReady: Promise<void>;
  private readonly reopened: boolean;
  private turn: Promise<unknown> = Promise.resolve();
  /** With a directory the server outlives the first close and is really restarted, so the suite can reopen its data. */
  constructor(private readonly directory?: string) {
    const kept = directory === undefined ? undefined : stopped.get(directory);
    this.reopened = !!kept; if (kept) stopped.delete(directory!);
    this.started = (kept ?? startDatabase({ empty: true, durable: directory !== undefined })).then(async database => ({ database, session: await database.connect() }));
    this.waitReady = this.started.then(() => undefined);
    this.started.catch(() => undefined); this.waitReady.catch(() => undefined);
  }
  async serverPool() { return (await this.started).database.pool; }
  /** One session, one statement or transaction at a time, as in PGlite. */
  private alone<T>(work: (session: pg.Client) => Promise<T>): Promise<T> {
    const result = this.turn.then(async () => work((await this.started).session));
    this.turn = result.catch(() => undefined);
    return result;
  }
  query<T = Record<string, unknown>>(sql: string, values?: unknown[]): Promise<{ rows: T[]; affectedRows?: number }> {
    return this.alone(async s => { const r = await s.query(sql, values as any[]); return { rows: r.rows as T[], affectedRows: r.rowCount ?? 0 }; });
  }
  exec(sql: string): Promise<unknown> { return this.alone(s => s.query(sql)); }
  transaction<T>(callback: (tx: Tx) => Promise<T>): Promise<T | undefined> {
    return this.alone(async s => {
      let open = true;
      await s.query('BEGIN');
      const tx: Tx = { query: async (sql: string, values?: unknown[]) => { const r = await s.query(sql, values as any[]); return { rows: r.rows as any[], affectedRows: r.rowCount ?? 0 }; },
        exec: sql => s.query(sql), rollback: async () => { open = false; await s.query('ROLLBACK'); } };
      try { const result = await callback(tx); if (open) await s.query('COMMIT'); return result; }
      catch (error) { if (open) await s.query('ROLLBACK'); throw error; }
    });
  }
  async close() { const { database, session } = await this.started; await this.turn; await session.end();
    if (this.directory !== undefined && !this.reopened) { stopped.set(this.directory, database.restart().then(() => database)); await stopped.get(this.directory); }
    else await database.stop(); }
}
