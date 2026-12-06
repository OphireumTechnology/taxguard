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

it('reads a canonical LIVE case over HTTP with PostgreSQL ownership and handles loss of the database', async () => {
  const { default: express } = await import('express');
  const { createServer } = await import('node:http');
  const { PostgresTransactionRunner } = await import('../server/taxguard/durableTransactionContext');
  const { createDurableLiveWorkflowRouter } = await import('../server/routes/durable-live-workflow.routes');
  await db.pool.query("INSERT INTO public.taxguard_engagements (tenant_id,client_id,engagement_id) VALUES ($1,$2,'eng-proof')", [tenant, ownedClient]);
  await db.pool.query("INSERT INTO public.taxguard_tax_years (tenant_id,client_id,engagement_id,tax_year) VALUES ($1,$2,'eng-proof',2026)", [tenant, ownedClient]);
  await db.pool.query(`INSERT INTO public.taxguard_cases
    (tenant_id,client_id,engagement_id,tax_year,case_id,client_uid,preparer_uid,reviewer_uid,created_by,updated_by,active_stage)
    VALUES ($1,$2,'eng-proof',2026,'case-proof',$3,'preparer','reviewer',$3,$3,2)`, [tenant, ownedClient, actor]);
  await db.pool.query(`INSERT INTO public.taxguard_stage_states (tenant_id,case_id,stage_number,status)
    VALUES ($1,'case-proof',1,'COMPLETED'),($1,'case-proof',2,'IN_PROGRESS'),($1,'case-proof',3,'LOCKED')`, [tenant]);
  const app = express();
  let user = { id: actor, tenantId: tenant, clientId: ownedClient, role: 'client', status: 'active' };
  const runner = new PostgresTransactionRunner(db.pool);
  let connection = runner;
  app.use(createDurableLiveWorkflowRouter({
    authenticate: (req, _res, next) => { Object.assign(req, { user }); next(); },
    transactions: { run: (...args) => connection.run(...args) },
  }));
  const server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  try {
    const address = server.address() as import('node:net').AddressInfo;
    const get = (path: string) => fetch(`http://127.0.0.1:${address.port}/${path}?taxYear=2026`);
    const owned = await get('workflow');
    expect(owned.status).toBe(200);
    expect(await owned.json()).toMatchObject({
      caseId: 'case-proof', workflow: { stage1: { status: 'COMPLETED' } },
      eligibility: { eligibility: { stage2: true, stage3: false } },
    });
    user = { ...user, tenantId: 'another-tenant' };
    expect((await get('state')).status).toBe(403);
    user = { ...user, tenantId: tenant };
    connection = new PostgresTransactionRunner({ connect: async () => { throw new Error('database offline'); } });
    const unavailable = await get('eligibility');
    expect(unavailable.status).toBe(503);
    expect(await unavailable.json()).toEqual({ code: 'LIVE_WORKFLOW_UNAVAILABLE' });
  } finally {
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
});
