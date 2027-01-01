import type { Pool, PoolClient } from 'pg';

export interface TransactionOptions {
  statementTimeoutMs?: number;
  lockTimeoutMs?: number;
  readOnly?: boolean;
  /**
   * How often the work may start again after PostgreSQL refused it because of a concurrent transaction (0 to 5).
   * Only for work that does nothing outside this transaction: PostgreSQL has undone all of it before it is repeated.
   */
  conflictRetries?: number;
}

// Serialization failure and deadlock are worth repeating. A lock timeout (55P03) already waited, so it is only reported.
const REPEATABLE = new Set(['40001', '40P01']);
/** Concurrent work won and the retries are used up. Nothing was written; the caller may try again. */
export class TransactionConflictError extends Error {
  readonly code = 'CONCURRENT_UPDATE';
  readonly status = 409;
  constructor() { super('CONCURRENT_UPDATE'); }
}

function bounded(value: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error('Invalid transaction timeout');
  }
  return value;
}

/**
 * A single checked-out connection owns the entire transaction.
 * No replay by default. A caller whose work stays inside the transaction may allow `conflictRetries`; only a conflict
 * PostgreSQL reported before the commit is repeated, never an ambiguous commit or a lost connection.
 * Authorization and tenant predicates remain mandatory in domain repositories.
 */
export async function runPostgresTransaction<T>(
  pool: Pick<Pool, 'connect'>,
  work: (client: PoolClient) => Promise<T>,
  options: TransactionOptions = {},
): Promise<T> {
  const retries = options.conflictRetries ?? 0;
  if (!Number.isInteger(retries) || retries < 0 || retries > 5) throw new Error('Invalid transaction retry count');
  for (let attempt = 0; ; attempt++) {
    try { return await runOnce(pool, work, options); }
    catch (error) {
      const code = (error as { code?: string } | null)?.code ?? '';
      if (!retries || !(REPEATABLE.has(code) || code === '55P03')) throw error;
      if (attempt >= retries || !REPEATABLE.has(code)) throw new TransactionConflictError();
      // Spread the competitors out instead of letting them collide again at once.
      await new Promise(resolve => setTimeout(resolve, Math.round(Math.random() * 20 * 2 ** attempt)));
    }
  }
}

async function runOnce<T>(
  pool: Pick<Pool, 'connect'>,
  work: (client: PoolClient) => Promise<T>,
  options: TransactionOptions,
): Promise<T> {
  const statement = bounded(options.statementTimeoutMs ?? 10000, 60000);
  const lock = bounded(options.lockTimeoutMs ?? Math.min(3000, statement), statement);
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query(options.readOnly
      ? 'BEGIN ISOLATION LEVEL SERIALIZABLE READ ONLY'
      : 'BEGIN ISOLATION LEVEL SERIALIZABLE');
    await client.query("SELECT set_config('statement_timeout', $1, true), set_config('lock_timeout', $2, true), set_config('idle_in_transaction_session_timeout', $1, true)", [String(statement), String(lock)]);
    const result = await work(client);
    const committed = await client.query('COMMIT');
    if (committed.command !== 'COMMIT') throw new Error('Transaction did not commit');
    return result;
  } catch (error) {
    // Discard on failure, including ambiguous commit/network outcomes.
    discard = true;
    try { await client.query('ROLLBACK'); } catch { /* preserve original error */ }
    throw error;
  } finally {
    client.release(discard);
  }
}
