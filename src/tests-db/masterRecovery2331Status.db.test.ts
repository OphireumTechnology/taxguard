import fs from 'node:fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

let db: TestDatabase;
let ownedClient = '';
const tenant = 'tenantRecovery2331';
const actor = 'recovery2331-owner';
const other = 'recovery2331-other';
const rpc = (who: string, client = ownedClient, scope = tenant) =>
  pgRpc(db.pool).rpc('taxguard_portal_onboarding_status',
    { p_tenant: scope, p_client: client, p_actor: who });

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(fs.readFileSync(
    'docs/recovery/sql/taxguard_master_recovery_23_3_1_onboarding_status.sql', 'utf8'));
  await db.pool.query('INSERT INTO public.taxguard_tenants(id,name) VALUES ($1,$2)',
    [tenant, 'Isolated onboarding recovery']);
  const r = await pgRpc(db.pool).rpc('taxguard_provision_client_identity', {
    p_tenant: tenant, p_uid: actor, p_email: 'recovery2331@example.test',
    p_name: 'Synthetic Recovery Client',
  });
  expect(r.error).toBeNull();
  ownedClient = r.data.clientId;
  await db.pool.query(`INSERT INTO public.taxguard_client_onboarding
    (tenant_id,client_id,owner_uid,status,revision,internal_note)
    VALUES($1,$2,$3,'DRAFT',1,'CONFIDENTIAL STAFF NOTE')`,
    [tenant, ownedClient, actor]);
});
afterAll(async () => { await db?.stop(); });

describe('recovery 23.3.1 permanent client onboarding status', () => {
  it('returns actual durable status and revision without private financial or staff fields', async () => {
    const result = await rpc(actor);
    expect(result.error).toBeNull();
    expect(result.data).toMatchObject({ clientId: ownedClient, status: 'DRAFT', revision: 1 });
    const payload = JSON.stringify(result.data);
    expect(payload).not.toMatch(/CONFIDENTIAL|internalNote|tinLast4|ownerUid|decidedBy/);
    const stored = (await db.pool.query('SELECT count(*)::int AS n FROM public.taxguard_client_onboarding WHERE client_id=$1', [ownedClient])).rows[0].n;
    expect(stored).toBe(1);
  });

  it('denies impersonation, cross-tenant access and mismatched client ID', async () => {
    for (const result of [
      await rpc(other), await rpc(actor, 'unowned-client'), await rpc(actor, ownedClient, 'another-tenant'),
      await rpc(''), await rpc(actor, '../forbidden'),
    ]) {
      expect(result.data).toBeNull();
      expect(result.error?.message).toBe('ONBOARDING_ACCESS_DENIED');
    }
  });

  it('refuses browser execution and leaves all permanent client records untouched', async () => {
    const permissions = (await db.pool.query(`SELECT
      has_function_privilege('service_role','public.taxguard_portal_onboarding_status(text,text,text)','EXECUTE') AS service,
      has_function_privilege('anon','public.taxguard_portal_onboarding_status(text,text,text)','EXECUTE') AS anon,
      has_function_privilege('authenticated','public.taxguard_portal_onboarding_status(text,text,text)','EXECUTE') AS authenticated,
      has_table_privilege('anon','public.taxguard_client_onboarding','SELECT') AS browser_table`)).rows[0];
    expect(permissions).toEqual({ service: true, anon: false, authenticated: false, browser_table: false });
    await rpc(actor);
    await rpc(actor);
    expect((await db.pool.query('SELECT count(*)::int n FROM public.taxguard_clients')).rows[0].n).toBe(1);
    expect((await db.pool.query('SELECT count(*)::int n FROM public.taxguard_client_onboarding')).rows[0].n).toBe(1);
  });
});
