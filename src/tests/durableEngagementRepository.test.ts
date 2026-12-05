import { describe, expect, it, vi } from 'vitest';
import { DurableEngagementRepository } from '../server/taxguard/durableEngagementRepository';
import type { DurableTransactionRunner, DurableTransaction } from '../server/taxguard/durableTransactionContext';

const scope = { tenantId: 'tenant', actorId: 'actor' };
function fixture() {
  const query = vi.fn(async (_sql: string, _values: readonly unknown[]) => ({ rows: [{ client_id: 'client' }], rowCount: 1 }));
  const tx = { scope, query } as unknown as DurableTransaction;
  const runner: DurableTransactionRunner = { run: async (_scope, work) => work(tx) };
  return { query, repo: new DurableEngagementRepository(runner) };
}
describe('durable engagement repository', () => {
  it('creates a draft and writes its audit event in the same transaction context', async () => {
    const { query, repo } = fixture();
    const draft = await repo.createDraft(scope, 'client');
    expect(draft.status).toBe('DRAFT');
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('INSERT INTO public.taxguard_durable_engagements'), ['tenant', 'client', draft.engagementId, 'actor']);
    expect(query).toHaveBeenNthCalledWith(3, expect.stringContaining('INSERT INTO public.taxguard_durable_business_events'), [expect.any(String), 'tenant', 'client', draft.engagementId, 'actor', 'ENGAGEMENT_CREATED']);
  });
  it('does not report success if the audit insert fails', async () => {
    const { query, repo } = fixture();
    query.mockResolvedValueOnce({ rows: [{ client_id: 'client' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 1 })
      .mockRejectedValueOnce(new Error('audit unavailable'));
    await expect(repo.createDraft(scope, 'client')).rejects.toThrow('audit unavailable');
  });
  it('rejects duplicate tax years without writing an audit event', async () => {
    const { query, repo } = fixture();
    query.mockResolvedValueOnce({ rows: [{ client_id: 'client' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [{ client_id: 'client' }], rowCount: 1 })
      .mockResolvedValueOnce({ rows: [], rowCount: 0 });
    await expect(repo.createTaxYear(scope, 'client', 'engagement', 2026)).rejects.toThrow('TAX_YEAR_ALREADY_EXISTS');
    expect(query).toHaveBeenCalledTimes(3);
  });
  it('rejects invalid tax years before querying', async () => {
    const { query, repo } = fixture();
    await expect(repo.createTaxYear(scope, 'client', 'engagement', 2026.5)).rejects.toThrow('INVALID_TAX_YEAR');
    expect(query).not.toHaveBeenCalled();
  });
});
