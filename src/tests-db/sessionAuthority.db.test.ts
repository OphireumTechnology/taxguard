import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

// taxguard_create_session is the one function of the server that acts before a session exists. It must trust only the
// stored person: never a wish of the caller. Real PostgreSQL, synthetic data.
const A = 'sessionA', B = 'sessionB', now = () => Math.floor(Date.now() / 1000);
let db: TestDatabase, n = 0;
const hash = () => (++n).toString(16).padStart(64, '0');
const args = (tenant: string, uid: string, over: Record<string, unknown> = {}) => ({ p_tenant: tenant, p_uid: uid, p_token_hash: hash(), p_auth_time: now(), p_expires_at: Date.now() + 3_600_000, p_aal: 'aal2', p_verified_factor_count: 1, ...over });
const open = async (tenant: string, uid: string, over: Record<string, unknown> = {}) => (await pgRpc(db.pool).rpc('taxguard_create_session', args(tenant, uid, over))).error?.message ?? 'created';
const stored = async () => (await db.pool.query(`SELECT (SELECT count(*)::int FROM taxguard_sessions) sessions, (SELECT count(*)::int FROM taxguard_audit_log) audits`)).rows[0];
beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name, status) VALUES ('${A}', 'Synthetic A', 'active'), ('${B}', 'Synthetic B', 'active'), ('closed', 'Synthetic closed', 'suspended');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${A}', 'ca', 'client-a', 'Synthetic client A'), ('${A}', 'cx', 'client-x', 'Synthetic client X'), ('${B}', 'cb', 'client-b', 'Synthetic client B');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ('${A}', 'staff-a', 'accountant', 'active', NULL), ('${B}', 'staff-b', 'admin', 'active', NULL), ('closed', 'staff-c', 'admin', 'active', NULL),
      ('${A}', 'promoted', 'accountant', 'active', NULL), ('${A}', 'moved', 'accountant', 'active', NULL), ('${A}', 'nameless', 'accountant', 'active', NULL), ('${A}', 'disabled', 'accountant', 'active', NULL),
      ('${A}', 'client-a', 'client', 'active', 'ca'), ('${A}', 'client-x', 'client', 'active', 'ca'), ('${B}', 'client-b', 'client', 'active', 'cb');
    INSERT INTO taxguard_identities(tenant_id, uid, user_data) SELECT tenant_id, uid, jsonb_strip_nulls(jsonb_build_object('id', uid, 'tenantId', tenant_id, 'role', role, 'status', status, 'clientId', client_id)) FROM taxguard_members WHERE uid <> 'nameless';
    UPDATE taxguard_identities SET user_data = user_data || '{"role":"admin"}' WHERE uid = 'promoted';
    UPDATE taxguard_identities SET user_data = user_data || '{"tenantId":"${B}"}' WHERE uid = 'moved';
    UPDATE taxguard_identities SET user_data = user_data || '{"status":"suspended"}' WHERE uid = 'disabled';`);
}, 240_000);
afterAll(async () => { await db?.stop(); });

describe('who may get a session', () => {
  it.each([
    ['a person of another practice', A, 'staff-b'], ['a client of another practice', A, 'client-b'], ['an unknown person', A, 'nobody'], ['an unknown practice', 'nowhere', 'staff-a'],
    ['a closed practice', 'closed', 'staff-c'], ['a person whose stored roles disagree', A, 'promoted'], ['a person whose stored practice disagrees', A, 'moved'],
    ['a member without an identity', A, 'nameless'], ['a person switched off in only one place', A, 'disabled'], ['a client linked to the file of another client', A, 'client-x'],
  ])('refuses %s and stores nothing', async (_name, tenant, uid) => {
    const before = await stored();
    expect(await open(tenant, uid)).toBe('SESSION_AUTHORITY_DENIED');
    expect(await stored()).toEqual(before);
  });
  it.each([['an end in the past', { p_expires_at: 1 }], ['an end too far away', { p_expires_at: Date.now() + 86_400_000 }], ['a sign-in in the future', { p_auth_time: now() + 3600 }], ['a missing sign-in time', { p_auth_time: null }],
    ['an unknown strength', { p_aal: 'aal3' }], ['a missing factor count', { p_verified_factor_count: null }], ['a token that is not a hash', { p_token_hash: 'plain-token' }], ['a name with spaces around it', { p_uid: ' staff-a' }]])(
    'refuses %s', async (_name, over) => { const before = await stored(); expect(await open(A, 'staff-a', over)).toBe('SESSION_INPUT_INVALID'); expect(await stored()).toEqual(before); });
  it('has no input for a role or a client: the caller cannot ask for more rights', async () => {
    const { rows } = await db.pool.query(`SELECT proargnames FROM pg_proc WHERE proname = 'taxguard_create_session'`);
    expect(rows).toEqual([{ proargnames: ['p_tenant', 'p_uid', 'p_token_hash', 'p_auth_time', 'p_expires_at', 'p_aal', 'p_verified_factor_count'] }]);
    expect(await open(A, 'staff-a')).toBe('created'); expect(await open(A, 'client-a', { p_aal: 'aal1', p_verified_factor_count: 0 })).toBe('created');
    expect((await db.pool.query(`SELECT actor_uid, actor_role FROM taxguard_audit_log WHERE action = 'SESSION_CREATED' ORDER BY 1`)).rows)
      .toEqual([{ actor_uid: 'client-a', actor_role: 'client' }, { actor_uid: 'staff-a', actor_role: 'accountant' }]);
  });
  it.each(['anon', 'authenticated'])('the database role %s cannot call it or read sessions', async role => {
    const c = await db.connect();
    try {
      await c.query(`SET ROLE ${role}`);
      await expect(c.query(`SELECT public.taxguard_create_session('${A}', 'staff-a', '${hash()}', ${now()}, ${Date.now() + 3_600_000}, 'aal2', 1)`)).rejects.toMatchObject({ code: '42501' });
      const seen = await c.query('SELECT count(*)::int n FROM public.taxguard_sessions').then(r => r.rows[0].n, e => e.code);
      expect([0, '42501']).toContain(seen);
    } finally { await c.query('RESET ROLE'); await c.end(); }
  });
  it('a person switched off at the same moment never keeps a session made afterwards', async () => {
    const c = await db.connect();
    try {
      await c.query('BEGIN'); await c.query(`UPDATE taxguard_members SET status = 'suspended' WHERE uid = 'staff-a'`);
      const asked = open(A, 'staff-a'); await new Promise(r => setTimeout(r, 200)); await c.query('COMMIT');
      expect(await asked).toBe('SESSION_AUTHORITY_DENIED');
    } finally { await c.end(); }
  });
});
