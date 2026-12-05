import { beforeEach, describe, expect, it, vi } from 'vitest';

// Master Development 17.1: the production AI workforce runtime resolved every session to null
// (`createProductionWorkforceRuntime(async () => null)`), so no staff member could ever be verified.
// It now resolves through the durable session authority that authenticateToken uses.
const verify = vi.hoisted(() => vi.fn());
vi.mock('../server/supabase-db', () => ({
  SupabaseDurableSessions: class { verify = verify; },
}));

import { resolveWorkforceSession } from '../server/routes/ai-workforce.routes';

const TOKEN = 'tg_live_' + 'a'.repeat(64);

describe('AI workforce session resolution', () => {
  beforeEach(() => { verify.mockReset(); });

  it('returns the verified identity and tenant from the durable session authority', async () => {
    verify.mockResolvedValue({ id: 'synthetic-reviewer', tenantId: 'tenantSynthetic', role: 'reviewer' });
    await expect(resolveWorkforceSession(TOKEN)).resolves.toEqual({ uid: 'synthetic-reviewer', tenant_id: 'tenantSynthetic' });
    expect(verify).toHaveBeenCalledWith(TOKEN);
  });

  it.each([
    ['an invalid or revoked session', null],
    ['a user without an identifier', { tenantId: 'tenantSynthetic' }],
    ['a user without a tenant', { id: 'synthetic-reviewer' }],
  ])('fails closed for %s', async (_case, verified) => {
    verify.mockResolvedValue(verified);
    await expect(resolveWorkforceSession(TOKEN)).resolves.toBeNull();
  });

  it('fails closed when the session authority is unavailable', async () => {
    verify.mockRejectedValue(new Error('SUPABASE_NOT_CONFIGURED'));
    await expect(resolveWorkforceSession(TOKEN)).resolves.toBeNull();
  });
});
