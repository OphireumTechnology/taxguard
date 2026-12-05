import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

// Isolated, disposable multi-connection PostgreSQL. No hosted Supabase credentials.
// Replays the production-safe, canonical subset on top of the complete schema
// before checking actual registration, tenant boundaries and RPC privileges.
let db: TestDatabase;
const tenant = 'tenantMaster22';
const user = 'master22-client';
const email = 'master22-client@example.test';
const bridge = fs.readFileSync('docs/recovery/sql/taxguard_master_recovery_22_onboarding_bridge.sql', 'utf8');

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(bridge);
  // Add a synthetic tenant only; do not create identities by direct INSERT.
  await db.pool.query('INSERT INTO public.taxguard_tenants(id,name) VALUES ($1,$2)', [tenant, 'Synthetic Master Recovery 22 tenant']);
});

afterAll(async () => { await db?.stop(); });

describe('Master Recovery 22: canonical minimal onboarding bridge', () => {
  const register = (uid = user, address = email, scope = tenant) =>
    pgRpc(db.pool).rpc('taxguard_register_client_with_onboarding', {
      p_tenant: scope, p_uid: uid, p_email: address, p_name: 'Synthetic Master 22 Client',
    });

  it('creates one durable identity, membership, client and draft across simultaneous registrations', async () => {
    const attempts = await Promise.all(Array.from({ length: 5 }, () => register()));
    for (const response of attempts) expect(response.error).toBeNull();
    const id = attempts[0].data.clientId as string;
    expect(id).toMatch(/^[0-9]{3,9}$/);
    expect(new Set(attempts.map(response => response.data.clientId)).size).toBe(1);
    expect(attempts.filter(response => response.data.resumed === false)).toHaveLength(1);
    const result = await db.pool.query(`SELECT
      (SELECT count(*)::int FROM public.taxguard_clients WHERE owner_uid=$1) AS clients,
      (SELECT count(*)::int FROM public.taxguard_identities WHERE uid=$1) AS identities,
      (SELECT count(*)::int FROM public.taxguard_members WHERE uid=$1) AS memberships,
      (SELECT count(*)::int FROM public.taxguard_client_onboarding
       WHERE tenant_id=$2 AND client_id=$3 AND owner_uid=$1 AND status='DRAFT' AND revision=1) AS drafts`, [user, tenant, id]);
    expect(result.rows[0]).toEqual({ clients: 1, identities: 1, memberships: 1, drafts: 1 });
    const replay = await register();
    expect(replay.error).toBeNull();
    expect(replay.data).toMatchObject({ clientId: id, resumed: true });
    // Repeated login never destroys or rewinds the already-created draft.
    expect((await db.pool.query('SELECT status,revision FROM public.taxguard_client_onboarding WHERE client_id=$1',[id])).rows[0])
      .toEqual({ status: 'DRAFT', revision: 1 });
  });

  it('keeps registration and onboarding locked to the server authority', async () => {
    const rights = await db.pool.query(`SELECT
      has_function_privilege('service_role','public.taxguard_register_client_with_onboarding(text,text,text,text)','EXECUTE') AS backend,
      has_function_privilege('anon','public.taxguard_register_client_with_onboarding(text,text,text,text)','EXECUTE') AS anonymous,
      has_function_privilege('authenticated','public.taxguard_register_client_with_onboarding(text,text,text,text)','EXECUTE') AS browser,
      has_function_privilege('anon','public.taxguard_onb_client_owner(text,text,text)','EXECUTE') AS owner_public,
      (SELECT relrowsecurity FROM pg_class WHERE oid='public.taxguard_client_onboarding'::regclass) AS rls,
      has_table_privilege('authenticated','public.taxguard_client_onboarding','INSERT') AS client_write`);
    expect(rights.rows[0]).toEqual({
      backend: true, anonymous: false, browser: false, owner_public: false, rls: true, client_write: false,
    });
    const collision = await register('master22-attacker', email);
    expect(collision.data).toBeNull();
    expect(collision.error?.message).toBe('CLIENT_IDENTITY_CONFLICT');
    const crossTenant = await register(user, email, 'foreign-tenant');
    expect(crossTenant.data).toBeNull();
    expect(crossTenant.error).not.toBeNull();
  });
});
