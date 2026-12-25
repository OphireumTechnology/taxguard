// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SupabaseDurableSessions } from '../server/supabase-db';

const TOKEN = 'tg_live_' + 'a'.repeat(64), DOWN = { message: 'connection refused' };
const session = { tenant_id: 'tenant-test', uid: 'u1', revoked: false, expires_at: Date.now() + 3_600_000, auth_time: Date.now(), aal: 'aal2' };
const rows = (role: string): Record<string, unknown> => ({ taxguard_sessions: session,
  taxguard_identities: { uid: 'u1', tenant_id: 'tenant-test', user_data: { id: 'u1', role, status: 'active' } },
  taxguard_members: { uid: 'u1', tenant_id: 'tenant-test', role, status: 'active' },
  taxguard_clients: { client_id: 'c1', tenant_id: 'tenant-test', owner_uid: 'u1' } });
/** A database in which one table cannot be read. */
function database(role: string, broken?: string, data = rows(role)): any {
  return { auth: { admin: { mfa: { listFactors: async () => broken === 'factors' ? { data: null, error: DOWN } : { data: { factors: [] }, error: null } } } },
    from: (table: string) => { const answer = Promise.resolve(table === broken ? { data: null, error: DOWN } : { data: data[table] ?? null, error: null });
      const query: any = { select: () => query, eq: () => query, maybeSingle: () => answer, then: (...a: any[]) => (answer.then as any)(...a) }; return query; } };
}
const verify = (role: string, broken?: string, data?: Record<string, unknown>) => new SupabaseDurableSessions(database(role, broken, data)).verify(TOKEN);
beforeEach(() => { vi.stubEnv('NODE_ENV', 'production'); vi.stubEnv('TAXGUARD_TENANT_ID', 'tenant-test'); });
afterEach(() => { vi.unstubAllEnvs(); vi.doUnmock('../server/supabase'); vi.resetModules(); });

describe('a session while the database cannot be asked', () => {
  it.each([['client', 'taxguard_sessions'], ['client', 'taxguard_identities'], ['client', 'taxguard_members'], ['client', 'taxguard_clients'], ['accountant', 'taxguard_staff_assignments']])(
    '%s, %s not readable: refused as unavailable, not as over', async (role, broken) => { await expect(verify(role, broken)).rejects.toMatchObject({ status: 503 }); });
  it('sign-in provider not readable: a client without a second factor is refused as unavailable', async () => {
    await expect(verify('client', 'factors', { ...rows('client'), taxguard_sessions: { ...session, aal: 'aal1' } })).rejects.toMatchObject({ status: 503 });
  });
  it('still says "over" for a session that is unknown, revoked, expired or without a member', async () => {
    for (const change of [{ taxguard_sessions: null }, { taxguard_sessions: { ...session, revoked: true } }, { taxguard_sessions: { ...session, expires_at: 1 } }, { taxguard_members: null }])
      expect(await verify('client', undefined, { ...rows('client'), ...change })).toBeNull();
    expect(await verify('client')).toMatchObject({ clientId: 'c1' });
  });
  it.each([[true, 503, 'AUTH_UNAVAILABLE'], [false, 401, 'SESSION_INVALID']])('the server answers accordingly (failure: %s)', async (down, status, code) => {
    vi.resetModules();
    vi.doMock('../server/supabase', async original => ({ ...await original<object>(), isSupabaseServerConfigured: () => true, getSupabaseAdmin: () => database('client', down ? 'taxguard_sessions' : undefined, { ...rows('client'), taxguard_sessions: null }) }));
    const { authenticateToken } = await import('../server/auth'); let got: unknown, passed = false;
    const res: any = { setHeader: () => {}, status: (s: number) => ({ json: (body: any) => { got = [s, body.code]; } }) };
    await authenticateToken({ headers: { authorization: 'Bearer ' + TOKEN }, method: 'GET', originalUrl: '/api/portal/x' } as never, res, () => { passed = true; });
    expect(got).toEqual([status, code]); expect(passed).toBe(false);
  });
});
