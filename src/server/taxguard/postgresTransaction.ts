import type { Pool, PoolClient } from 'pg';

export interface TransactionOptions {
  statementTimeoutMs?: number;
  lockTimeoutMs?: number;
  readOnly?: boolean;
}

function bounded(value: number, max: number): number {
  if (!Number.isSafeInteger(value) || value < 1 || value > max) {
    throw new Error('Invalid transaction timeout');
  }
  return value;
}

/**
 * A single checked-out connection owns the entire transaction.
 * No automatic replay: callers must establish idempotency before retrying.
 * Authorization and tenant predicates remain mandatory in domain repositories.
 */
export async function runPostgresTransaction<T>(
  pool: Pick<Pool, 'connect'>,
  work: (client: PoolClient) => Promise<T>,
  options: TransactionOptions = {},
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
