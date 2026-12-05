import { describe, expect, it, vi } from 'vitest';
import type { DurableTransactionRunner } from '../server/taxguard/durableTransactionContext';
import { DurableClientIdentityRepository } from '../server/taxguard/durableClientIdentityRepository';

function fixture(rows: unknown[]) {
  const query = vi.fn(async (_sql: string, _values: readonly unknown[]) => ({ rows }));
  const run = vi.fn(async (scope, work, _options) => work({ scope, query }));
  return { query, run, repository: new DurableClientIdentityRepository({ run } as unknown as DurableTransactionRunner) };
}

describe('durable client identity repository', () => {
  it('uses tenant and verified actor predicates and active ownership joins', async () => {
    const f = fixture([{ uid: 'actor', client_id: 'client', role: 'client' }]);
    expect(await f.repository.findOwnActiveClient('tenant', 'actor')).toEqual({ uid: 'actor', clientId: 'client', role: 'client' });
    expect(f.query).toHaveBeenCalledWith(expect.stringContaining('i.tenant_id = $1 AND i.uid = $2'), ['tenant', 'actor']);
    const sql = f.query.mock.calls[0][0];
    expect(sql).toContain("m.status = 'active'");
    expect(sql).toContain('c.owner_uid = m.uid');
    expect(sql).toContain('c.client_id = m.client_id');
    expect(f.run).toHaveBeenCalledWith({ tenantId: 'tenant', actorId: 'actor' }, expect.any(Function), { readOnly: true });
  });
  it('returns null for an absent authorized mapping', async () => {
    expect(await fixture([]).repository.findOwnActiveClient('tenant', 'actor')).toBeNull();
  });
  it('rejects ambiguous mappings', async () => {
    await expect(fixture([{}, {}]).repository.findOwnActiveClient('tenant', 'actor')).rejects.toThrow('Ambiguous');
  });
  it('propagates database failures without memory fallback', async () => {
    const f = fixture([]);
    f.query.mockRejectedValueOnce(new Error('database unavailable'));
    await expect(f.repository.findOwnActiveClient('tenant', 'actor')).rejects.toThrow('database unavailable');
  });
});
