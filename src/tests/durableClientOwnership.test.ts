import { describe, expect, it, vi } from 'vitest';
import type { DurableTransaction } from '../server/taxguard/durableTransactionContext';
import { requireActiveClientOwnership } from '../server/taxguard/durableClientOwnership';

function fixture(rows: unknown[]) {
  const query = vi.fn(async (_sql: string, _values: readonly unknown[]) => ({ rows }));
  const tx = { scope: { tenantId: 'tenant', actorId: 'actor' }, query } as unknown as DurableTransaction;
  return { tx, query };
}

describe('durable client ownership', () => {
  it('binds tenant, actor and client and locks authoritative rows', async () => {
    const f = fixture([{ client_id: 'client' }]);
    await requireActiveClientOwnership(f.tx, 'client');
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('FOR SHARE OF m, c, i, t'), ['tenant', 'actor', 'client']);
    expect(f.query.mock.calls[0][0]).toContain("c.status = 'active'");
  });
  it.each([{ rows: [] }, { rows: [{}, {}] }])('denies missing or ambiguous ownership', async ({ rows }) => {
    const f = fixture(rows);
    await expect(requireActiveClientOwnership(f.tx, 'client')).rejects.toThrow('CLIENT_ACCESS_DENIED');
  });
  it('rejects malformed client identifiers before querying', async () => {
    const f = fixture([]);
    await expect(requireActiveClientOwnership(f.tx, '../client')).rejects.toThrow('INVALID_CLIENT_ID');
    expect(f.query).not.toHaveBeenCalled();
  });
  it('propagates database failure', async () => {
    const f = fixture([]);
    f.query.mockRejectedValueOnce(new Error('unavailable'));
    await expect(requireActiveClientOwnership(f.tx, 'client')).rejects.toThrow('unavailable');
  });
});
