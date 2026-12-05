import { describe, expect, it, vi } from 'vitest';
import { DurableEngagementRepository } from '../server/taxguard/durableEngagementRepository';
import type { DurableTransactionRunner, DurableTransaction } from '../server/taxguard/durableTransactionContext';

const scope = { tenantId: 'tenant', actorId: 'actor' };
function fixture() {
  const query = vi.fn(async (_sql: string, _values: readonly unknown[]): Promise<{ rows: Record<string, unknown>[]; rowCount: number }> =>
    ({ rows: [{ client_id: 'client', status: 'draft', version: 1 }], rowCount: 1 }));
  const tx = { scope, query } as unknown as DurableTransaction;
  const runner: DurableTransactionRunner = { run: async (_scope, work) => work(tx) };
  return { query, repo: new DurableEngagementRepository(runner) };
}
describe('durable engagement repository', () => {
  it('creates a draft and writes its audit event in the same transaction context', async () => {
    const { query, repo } = fixture();
    const draft = await repo.createDraft(scope, 'client');
    expect(draft).toMatchObject({ status: 'draft', version: 1 });
    // Canonical authority only: the core engagement table and the canonical audit log.
    expect(query).toHaveBeenNthCalledWith(2, expect.stringContaining('INSERT INTO public.taxguard_engagements'), ['tenant', 'client', draft.engagementId, 'actor']);
    expect(query).toHaveBeenNthCalledWith(3, expect.stringContaining('INSERT INTO public.taxguard_audit_log'),
      ['tenant', 'CLIENT_ENGAGEMENT_DRAFT_CREATED', 'actor', 'client', JSON.stringify({ engagementId: draft.engagementId, type: 'tax_preparation' })]);
    for (const [sql] of query.mock.calls) expect(sql).not.toMatch(/taxguard_durable_(engagements|tax_years|business_events)/);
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
    // The canonical practice functions accept 2000-2100; the client path uses the same bounds.
    await expect(repo.createTaxYear(scope, 'client', 'engagement', 2101)).rejects.toThrow('INVALID_TAX_YEAR');
    expect(query).not.toHaveBeenCalled();
  });
});
