import { describe, expect, it, vi } from 'vitest';
import type { Pool, PoolClient } from 'pg';
import { PostgresTransactionRunner, type DurableTransaction } from '../server/taxguard/durableTransactionContext';

function fixture() {
  const query = vi.fn(async (sql: string, _values?: unknown[]) => ({ command: sql === 'COMMIT' ? 'COMMIT' : 'SELECT', rows: [] }));
  const client = { query, release: vi.fn() } as unknown as PoolClient;
  const connect = vi.fn(async () => client);
  return { query, connect, runner: new PostgresTransactionRunner({ connect } as unknown as Pick<Pool, 'connect'>) };
}

describe('durable transaction context', () => {
  it('requires tenant and actor before connecting', async () => {
    const f = fixture();
    await expect(f.runner.run({ tenantId: '', actorId: 'actor' }, async () => 1)).rejects.toThrow('scope required');
    await expect(f.runner.run({ tenantId: 'tenant', actorId: '' }, async () => 1)).rejects.toThrow('scope required');
    expect(f.connect).not.toHaveBeenCalled();
  });
  it('copies and freezes scope and forwards bound parameters', async () => {
    const f = fixture();
    const scope = { tenantId: 'tenant', actorId: 'actor' };
    await f.runner.run(scope, async tx => {
      scope.tenantId = 'other';
      expect(tx.scope.tenantId).toBe('tenant');
      expect(Object.isFrozen(tx.scope)).toBe(true);
      await tx.query('SELECT $1::text', [tx.scope.tenantId]);
    });
    expect(f.query).toHaveBeenCalledWith('SELECT $1::text', ['tenant']);
  });
  it('rejects queries after the transaction closes', async () => {
    const f = fixture();
    let escaped: DurableTransaction | undefined;
    await f.runner.run({ tenantId: 'tenant', actorId: 'actor' }, async tx => { escaped = tx; });
    await expect(escaped!.query('SELECT 1', [])).rejects.toThrow('context closed');
  });
});
