import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { runPostgresTransaction, TransactionConflictError } from '../server/taxguard/postgresTransaction';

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

  describe('MR38: conflicts with concurrent work', () => {
    const conflict = (code: string) => Object.assign(new Error('could not serialize access'), { code });
    it('does not repeat anything unless the caller allows it', async () => {
      const f = fixture(), work = vi.fn(async () => { throw conflict('40001'); });
      await expect(runPostgresTransaction(f.pool, work)).rejects.toMatchObject({ code: '40001' });
      expect(work).toHaveBeenCalledTimes(1);
    });
    it.each(['40001', '40P01'])('repeats the whole work on a new connection after %s', async code => {
      const f = fixture(); let calls = 0;
      expect(await runPostgresTransaction(f.pool, async () => { if (++calls < 3) throw conflict(code); return calls; }, { conflictRetries: 4 })).toBe(3);
      expect(f.connect).toHaveBeenCalledTimes(3);
      expect(f.query.mock.calls.filter(c => c[0] === 'ROLLBACK')).toHaveLength(2);
    });
    it('repeats a conflict reported by the commit itself, which PostgreSQL has rolled back', async () => {
      const f = fixture(); let commits = 0;
      f.query.mockImplementation(async (sql: string) => { if (sql === 'COMMIT' && ++commits === 1) throw conflict('40001'); return { command: sql === 'COMMIT' ? 'COMMIT' : 'SELECT' }; });
      expect(await runPostgresTransaction(f.pool, async () => 'saved', { conflictRetries: 1 })).toBe('saved');
      expect(commits).toBe(2);
    });
    it('ends with a typed 409 and no database text', async () => {
      const f = fixture(), work = vi.fn(async () => { throw conflict('40001'); });
      const error = await runPostgresTransaction(f.pool, work, { conflictRetries: 2 }).catch(e => e);
      expect(error).toBeInstanceOf(TransactionConflictError);
      expect(error).toMatchObject({ code: 'CONCURRENT_UPDATE', status: 409, message: 'CONCURRENT_UPDATE' });
      expect(work).toHaveBeenCalledTimes(3);
    });
    it('never repeats an uncertain commit, a lost connection, a lock timeout or an ordinary refusal', async () => {
      const f = fixture(); let commits = 0;
      f.query.mockImplementation(async (sql: string) => { if (sql === 'COMMIT') { commits++; throw Object.assign(new Error('gone'), { code: '08006' }); } return { command: 'SELECT' }; });
      await expect(runPostgresTransaction(f.pool, async () => 1, { conflictRetries: 4 })).rejects.toMatchObject({ code: '08006' });
      expect(commits).toBe(1);
      for (const [error, code] of [[conflict('55P03'), 'CONCURRENT_UPDATE'], [conflict('23505'), '23505'], [new Error('DOMAIN_REFUSAL'), undefined]] as const) {
        const work = vi.fn(async () => { throw error; });
        const got = await runPostgresTransaction(fixture().pool, work, { conflictRetries: 4 }).catch(e => e);
        expect(got.code).toBe(code);
        expect(work).toHaveBeenCalledTimes(1);
      }
    });
    it('refuses an invalid retry count', async () => {
      for (const conflictRetries of [-1, 1.5, 6]) await expect(runPostgresTransaction(fixture().pool, async () => 1, { conflictRetries })).rejects.toThrow('Invalid transaction retry count');
    });
  });
});
