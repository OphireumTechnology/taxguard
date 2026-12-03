import { afterAll, beforeAll, expect, it } from 'vitest';
import { SqlAccountingSyncStore, type AccountingSyncScope } from '../server/taxguard/bookkeeping/accountingSyncStore';
import { pgRpc, startDatabase, type TestDatabase } from './harness';

// DEF-014/DEF-015 on a disposable local PostgreSQL server with the full composed schema (every migration and proposal),
// independent connections racing on the same idempotency key. Synthetic data only; no provider is contacted.
let db: TestDatabase;
const A: AccountingSyncScope = { tenantId: 'acs-db-a', clientId: 'client-1', provider: 'QUICKBOOKS' };
const B: AccountingSyncScope = { tenantId: 'acs-db-b', clientId: 'client-1', provider: 'QUICKBOOKS' };
const store = () => new SqlAccountingSyncStore(pgRpc(db.pool));

beforeAll(async () => {
  db = await startDatabase({ verifyReplayFiles: ['20261203000000_taxguard_accounting_sync_authorization.sql'] });
  await db.pool.query(`INSERT INTO taxguard_tenants(id,name) VALUES('acs-db-a','Synthetic A'),('acs-db-b','Synthetic B');
    INSERT INTO taxguard_clients(tenant_id,client_id,owner_uid,name) VALUES('acs-db-a','client-1','owner-a','Synthetic'),('acs-db-b','client-1','owner-b','Synthetic');
    INSERT INTO taxguard_members(tenant_id,uid,role,status) VALUES('acs-db-a','prep-a','accountant','active'),('acs-db-a','rev-a','reviewer','active'),
      ('acs-db-b','prep-b','accountant','active'),('acs-db-b','rev-b','reviewer','active');
    INSERT INTO taxguard_staff_assignments(id,tenant_id,client_id,role,user_id,assigned_by,effective_from) VALUES
      ('acs-db-1','acs-db-a','client-1','accountant','prep-a','test',now()-interval '1 day'),('acs-db-2','acs-db-a','client-1','reviewer','rev-a','test',now()-interval '1 day'),
      ('acs-db-3','acs-db-b','client-1','accountant','prep-b','test',now()-interval '1 day'),('acs-db-4','acs-db-b','client-1','reviewer','rev-b','test',now()-interval '1 day');`);
});
afterAll(async () => { await db?.stop(); });

async function confirmed(scope: AccountingSyncScope, owner: string, preparer: string, reviewer: string, entry: string) {
  const s = store();
  const auth = await s.clientAuthorize(scope, owner);
  const prepared = await s.prepare(scope, preparer, [entry]);
  await s.approve(scope, reviewer, { authorizationId: auth.authorizationId, payloadHash: prepared.payloadHash!, evidenceVersion: prepared.evidenceVersion });
  await s.confirm(scope, reviewer, { authorizationId: auth.authorizationId, confirmationPhrase: 'CONFIRM_WRITE_TO_LEDGER' });
  return { authorizationId: auth.authorizationId, payloadHash: prepared.payloadHash! };
}

it('eight simultaneous identical commits on separate connections create exactly one execution and one audit record', async () => {
  const c = await confirmed(A, 'owner-a', 'prep-a', 'rev-a', 'je-db-1');
  const connections = await Promise.all(Array.from({ length: 8 }, () => db.connect()));
  try {
    const results = await Promise.allSettled(connections.map(conn =>
      new SqlAccountingSyncStore(pgRpc(conn)).beginWrite(A, 'rev-a', { ...c, idempotencyKey: 'ui-db-race-key-0001' })));
    const ok = results.filter(r => r.status === 'fulfilled').map(r => (r as PromiseFulfilledResult<any>).value);
    const refused = results.filter(r => r.status === 'rejected').map(r => (r as PromiseRejectedResult).reason);
    expect(ok.filter(r => r.replayed === false)).toHaveLength(1);
    expect(new Set(ok.map(r => r.executionId)).size).toBe(1);
    for (const reason of refused) expect(reason).toMatchObject({ code: 'ACCOUNTING_SYNC_BUSY', status: 409 });
    const counts = (await db.pool.query(`SELECT
      (SELECT count(*)::int FROM taxguard_accounting_sync_executions WHERE tenant_id='acs-db-a' AND idempotency_key='ui-db-race-key-0001') executions,
      (SELECT count(*)::int FROM taxguard_audit_log WHERE action='ACCOUNTING_WRITE_EXECUTION_STARTED' AND metadata->>'authorizationId'=$1) audits`, [c.authorizationId])).rows[0];
    expect(counts).toEqual({ executions: 1, audits: 1 });
  } finally { await Promise.all(connections.map(conn => conn.end())); }
});

it('two tenants racing with the same key each get their own execution', async () => {
  const a = await confirmed(A, 'owner-a', 'prep-a', 'rev-a', 'je-db-2').catch(async () => {
    // The first test consumed tenant A's authorization; record its outcome so a new one can open.
    await db.pool.query(`UPDATE taxguard_accounting_write_authorizations SET status='FAILED' WHERE tenant_id='acs-db-a' AND status='EXECUTING'`);
    return confirmed(A, 'owner-a', 'prep-a', 'rev-a', 'je-db-2');
  });
  const b = await confirmed(B, 'owner-b', 'prep-b', 'rev-b', 'je-db-2');
  const [ca, cb] = await Promise.all([db.connect(), db.connect()]);
  try {
    const [ea, eb] = await Promise.all([
      new SqlAccountingSyncStore(pgRpc(ca)).beginWrite(A, 'rev-a', { ...a, idempotencyKey: 'ui-db-shared-key-0001' }),
      new SqlAccountingSyncStore(pgRpc(cb)).beginWrite(B, 'rev-b', { ...b, idempotencyKey: 'ui-db-shared-key-0001' })]);
    expect([ea.replayed, eb.replayed]).toEqual([false, false]);
    expect(ea.executionId).not.toBe(eb.executionId);
    await expect(store().beginWrite(A, 'rev-b', { ...a, idempotencyKey: 'ui-db-shared-key-0001' })).rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_ACCESS_DENIED' });
  } finally { await Promise.all([ca.end(), cb.end()]); }
});

it('the composed schema enforces one execution per key and scope even for direct inserts', async () => {
  const row = (await db.pool.query(`SELECT * FROM taxguard_accounting_sync_executions WHERE tenant_id='acs-db-a' AND idempotency_key='ui-db-race-key-0001'`)).rows[0];
  await expect(db.pool.query(`INSERT INTO taxguard_accounting_sync_executions(tenant_id,client_id,provider,operation,idempotency_key,request_hash,authorization_id,actor_uid,status)
    VALUES('acs-db-a','client-1','QUICKBOOKS','WRITE_BACK','ui-db-race-key-0001',$1,$2,'rev-a','PENDING')`, [row.request_hash, row.authorization_id])).rejects.toMatchObject({ code: '23505' });
});
