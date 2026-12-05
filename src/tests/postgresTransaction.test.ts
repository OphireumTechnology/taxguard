import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { runPostgresTransaction } from '../server/taxguard/postgresTransaction';

function fixture() {
  const query = vi.fn(async (sql: string) => ({ command: sql === 'COMMIT' ? 'COMMIT' : 'SELECT' }));
  const release = vi.fn();
  const client = { query, release } as unknown as PoolClient;
  const connect = vi.fn(async () => client);
  return { query, release, client, connect, pool: { connect } as unknown as Pick<Pool, 'connect'> };
}

describe('PostgreSQL transaction coordinator', () => {
  it('uses one connection and commits before returning', async () => {
    const f = fixture();
    expect(await runPostgresTransaction(f.pool, async client => {
      expect(client).toBe(f.client);
      await client.query('SELECT 1');
      return 42;
    })).toBe(42);
    expect(f.connect).toHaveBeenCalledTimes(1);
    expect(f.query.mock.calls.map(c => c[0])).toEqual([
      'BEGIN ISOLATION LEVEL SERIALIZABLE',
      "SELECT set_config('statement_timeout', $1, true), set_config('lock_timeout', $2, true), set_config('idle_in_transaction_session_timeout', $1, true)",
      'SELECT 1', 'COMMIT',
    ]);
    expect(f.release).toHaveBeenCalledWith(false);
  });
  it('rolls back and discards the connection on failure', async () => {
    const f = fixture();
    await expect(runPostgresTransaction(f.pool, async () => { throw new Error('failure'); })).rejects.toThrow('failure');
    expect(f.query).toHaveBeenLastCalledWith('ROLLBACK');
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it('rejects a rollback response to COMMIT', async () => {
    const f = fixture();
    f.query.mockImplementation(async () => ({ command: 'ROLLBACK' }));
    await expect(runPostgresTransaction(f.pool, async () => 1)).rejects.toThrow('did not commit');
    expect(f.release).toHaveBeenCalledWith(true);
  });
  it('rejects invalid timeout before acquiring a connection', async () => {
    const f = fixture();
    await expect(runPostgresTransaction(f.pool, async () => 1, { statementTimeoutMs: 0 })).rejects.toThrow('Invalid');
    expect(f.connect).not.toHaveBeenCalled();
  });
  it('bounds the default lock timeout to a shorter statement budget', async () => {
    const f = fixture();
    await runPostgresTransaction(f.pool, async () => 1, { statementTimeoutMs: 1000 });
    expect(f.query).toHaveBeenNthCalledWith(2, expect.stringContaining('lock_timeout'), ['1000', '1000']);
  });
  it('supports read-only transactions', async () => {
    const f = fixture();
    await runPostgresTransaction(f.pool, async () => 1, { readOnly: true });
    expect(f.query).toHaveBeenNthCalledWith(1, 'BEGIN ISOLATION LEVEL SERIALIZABLE READ ONLY');
  });
});
