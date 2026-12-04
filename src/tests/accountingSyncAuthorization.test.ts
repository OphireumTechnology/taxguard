import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { accountingSyncFixture, SYNC_PEOPLE as P, type AccountingSyncFixture } from './helpers/accountingSyncFixture';
import type { AccountingSyncScope } from '../server/taxguard/bookkeeping/accountingSyncStore';

// DEF-014..DEF-017: database-enforced accounting-sync write authorization and idempotent execution (PGlite, synthetic data).
let f: AccountingSyncFixture;
const A: AccountingSyncScope = { tenantId: 'tA', clientId: 'c1', provider: 'QUICKBOOKS' };
const B: AccountingSyncScope = { tenantId: 'tB', clientId: 'c1', provider: 'QUICKBOOKS' };
let seq = 0;

beforeAll(async () => { f = await accountingSyncFixture(); }, 120000);
afterAll(async () => { await f?.pg.close(); });

/** Drives one authorization to CONFIRMED in a scope; each call uses a fresh provider slot by cancelling leftovers. */
type Pipeline = { owner: string; preparer: string; reviewer: string };
async function confirmed(scope: AccountingSyncScope, people: Pipeline = { owner: P.ownerA, preparer: P.preparer, reviewer: P.reviewer }, entryIds = [`je-${++seq}-b`, `je-${seq}-a`]) {
  const s = f.store();
  const open = (await s.readState(scope, people.reviewer)).authorization;
  if (open && ['CLIENT_AUTHORIZED', 'PREPARED', 'APPROVED', 'CONFIRMED'].includes(open.status)) await s.cancel(scope, people.reviewer, { authorizationId: open.authorizationId, reason: 'Synthetic test reset' });
  if (open && ['EXECUTING', 'OUTCOME_UNKNOWN'].includes(open.status)) await f.pg.query(`UPDATE taxguard_accounting_write_authorizations SET status='FAILED' WHERE authorization_id=$1`, [open.authorizationId]);
  const auth = await s.clientAuthorize(scope, people.owner);
  const prepared = await s.prepare(scope, people.preparer, entryIds);
  await s.approve(scope, people.reviewer, { authorizationId: auth.authorizationId, payloadHash: prepared.payloadHash!, evidenceVersion: prepared.evidenceVersion });
  await s.confirm(scope, people.reviewer, { authorizationId: auth.authorizationId, confirmationPhrase: 'CONFIRM_WRITE_TO_LEDGER' });
  return { authorizationId: auth.authorizationId, payloadHash: prepared.payloadHash! };
}
const peopleB = { owner: P.ownerB, preparer: P.preparerB, reviewer: P.reviewerB };
const auditCount = async (action: string, metaKey: string, value: string) =>
  (await f.pg.query<{ n: number }>(`SELECT count(*)::int n FROM taxguard_audit_log WHERE action=$1 AND metadata->>$2=$3`, [action, metaKey, value])).rows[0].n;

describe('DEF-017 role enforcement in the database', () => {
  it('only the owning client records client authorization', async () => {
    const s = f.store();
    for (const actor of [P.preparer, P.reviewer, P.admin, P.ownerA2, P.ownerB, P.recruiter])
      await expect(s.clientAuthorize(A, actor)).rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_CLIENT_REQUIRED', status: 403 });
    await expect(s.clientAuthorize({ ...A, tenantId: 'tB' }, P.ownerA)).rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_CLIENT_REQUIRED' });
  });
  it('only assigned staff of the tenant prepare; clients, recruiters, unassigned and foreign staff are refused', async () => {
    const s = f.store();
    const auth = await s.clientAuthorize(A, P.ownerA);
    for (const actor of [P.ownerA, P.recruiter, P.unassigned, P.preparerB])
      await expect(s.prepare(A, actor, ['je-x-1'])).rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_ACCESS_DENIED', status: 403 });
    await s.cancel(A, P.ownerA, { authorizationId: auth.authorizationId, reason: 'Synthetic test reset' });
  });
  it('preparation requires a client authorization first', async () => {
    await expect(f.store().prepare({ ...A, clientId: 'c2' }, P.admin, ['je-1'])).rejects.toMatchObject({ code: 'ACCOUNTING_WRITE_CLIENT_AUTHORIZATION_REQUIRED', status: 409 });
  });
  it('approval, confirmation and execution require an assigned reviewer', async () => {
    const s = f.store();
    const auth = await s.clientAuthorize(A, P.ownerA);
    const prepared = await s.prepare(A, P.preparer, ['je-role-1']);
    const approval = { authorizationId: auth.authorizationId, payloadHash: prepared.payloadHash!, evidenceVersion: prepared.evidenceVersion };
    for (const actor of [P.preparer, P.ownerA, P.unassigned, P.recruiter])
      await expect(s.approve(A, actor, approval)).rejects.toMatchObject({ status: 403 });
    await expect(s.approve(A, P.reviewerB, approval)).rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_ACCESS_DENIED' });
    await s.approve(A, P.reviewer, approval);
    await expect(s.confirm(A, P.preparer, { authorizationId: auth.authorizationId, confirmationPhrase: 'CONFIRM_WRITE_TO_LEDGER' })).rejects.toMatchObject({ status: 403 });
    await expect(s.confirm(A, P.reviewer, { authorizationId: auth.authorizationId, confirmationPhrase: 'YES_WRITE' })).rejects.toMatchObject({ code: 'INVALID_CONFIRMATION_PHRASE' });
    await s.confirm(A, P.reviewer, { authorizationId: auth.authorizationId, confirmationPhrase: 'CONFIRM_WRITE_TO_LEDGER' });
    await expect(s.beginWrite(A, P.preparer, { authorizationId: auth.authorizationId, payloadHash: prepared.payloadHash!, idempotencyKey: 'ui-role-exec-0001' }))
      .rejects.toMatchObject({ status: 403 });
    await s.cancel(A, P.reviewer, { authorizationId: auth.authorizationId, reason: 'Synthetic test reset' });
  });
  it('status is readable by the owning client and assigned staff only', async () => {
    const s = f.store();
    expect((await s.readState(A, P.ownerA)).provider).toBe('QUICKBOOKS');
    expect((await s.readState(A, P.preparer)).provider).toBe('QUICKBOOKS');
    for (const actor of [P.ownerA2, P.ownerB, P.unassigned, P.recruiter, P.reviewerB])
      await expect(s.readState(A, actor)).rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_ACCESS_DENIED' });
  });
});

describe('DEF-016 maker-checker from the recorded preparer', () => {
  it('records the authenticated preparer and refuses self-approval and self-confirmation', async () => {
    const s = f.store();
    const auth = await s.clientAuthorize(A, P.ownerA);
    const prepared = await s.prepare(A, P.reviewerPreparer, ['je-mc-1']);
    expect(prepared.preparedBy).toBe(P.reviewerPreparer);
    const approval = { authorizationId: auth.authorizationId, payloadHash: prepared.payloadHash!, evidenceVersion: prepared.evidenceVersion };
    await expect(s.approve(A, P.reviewerPreparer, approval)).rejects.toMatchObject({ code: 'MAKER_CHECKER_VIOLATION', status: 403 });
    await s.approve(A, P.senior, approval);
    await expect(s.confirm(A, P.reviewerPreparer, { authorizationId: auth.authorizationId, confirmationPhrase: 'CONFIRM_WRITE_TO_LEDGER' }))
      .rejects.toMatchObject({ code: 'MAKER_CHECKER_VIOLATION' });
    await s.cancel(A, P.ownerA, { authorizationId: auth.authorizationId, reason: 'Synthetic test reset' });
  });
  it('the database refuses a reviewer equal to the preparer even through a direct update', async () => {
    const s = f.store();
    const auth = await s.clientAuthorize(A, P.ownerA);
    await s.prepare(A, P.reviewerPreparer, ['je-mc-2']);
    await expect(f.pg.query(`UPDATE taxguard_accounting_write_authorizations SET reviewer_uid=preparer_uid WHERE authorization_id=$1`, [auth.authorizationId]))
      .rejects.toThrow(/ck_taxguard_accounting_write_auth_maker_checker/);
    await s.cancel(A, P.ownerA, { authorizationId: auth.authorizationId, reason: 'Synthetic test reset' });
  });
  it('binds approval to the exact payload hash and evidence version; re-preparation makes an approval stale', async () => {
    const s = f.store();
    const auth = await s.clientAuthorize(A, P.ownerA);
    const first = await s.prepare(A, P.preparer, ['je-st-1', 'je-st-2']);
    expect(first.payloadHash).toMatch(/^[a-f0-9]{64}$/);
    // Order-independent identity of the same payload.
    const same = await s.prepare(A, P.preparer, ['je-st-2', 'je-st-1']);
    expect(same.payloadHash).toBe(first.payloadHash);
    expect(same.evidenceVersion).toBe(first.evidenceVersion + 1);
    await expect(s.approve(A, P.reviewer, { authorizationId: auth.authorizationId, payloadHash: first.payloadHash!, evidenceVersion: first.evidenceVersion }))
      .rejects.toMatchObject({ code: 'ACCOUNTING_WRITE_EVIDENCE_STALE', status: 409 });
    await expect(s.approve(A, P.reviewer, { authorizationId: auth.authorizationId, payloadHash: 'f'.repeat(64), evidenceVersion: same.evidenceVersion }))
      .rejects.toMatchObject({ code: 'ACCOUNTING_WRITE_EVIDENCE_STALE' });
    const approved = await s.approve(A, P.reviewer, { authorizationId: auth.authorizationId, payloadHash: same.payloadHash!, evidenceVersion: same.evidenceVersion });
    expect(approved).toMatchObject({ status: 'APPROVED', approvedBy: P.reviewer, preparedBy: P.preparer });
    // The preparer changes the payload after approval: the approval is cleared and must be repeated.
    const changed = await s.prepare(A, P.preparer, ['je-st-1', 'je-st-3']);
    expect(changed).toMatchObject({ status: 'PREPARED', approvedBy: null });
    await expect(s.confirm(A, P.reviewer, { authorizationId: auth.authorizationId, confirmationPhrase: 'CONFIRM_WRITE_TO_LEDGER' }))
      .rejects.toMatchObject({ code: 'ACCOUNTING_WRITE_PIPELINE_INCOMPLETE' });
    await s.cancel(A, P.ownerA, { authorizationId: auth.authorizationId, reason: 'Synthetic test reset' });
  });
  it('an approval cannot be applied to another tenant\'s authorization', async () => {
    const own = await confirmed(A);
    await expect(f.store().approve(B, P.reviewerB, { authorizationId: own.authorizationId, payloadHash: own.payloadHash, evidenceVersion: 1 }))
      .rejects.toMatchObject({ code: 'ACCOUNTING_WRITE_AUTHORIZATION_NOT_FOUND' });
  });
});

describe('DEF-014 and DEF-015 scoped, durable idempotency', () => {
  it('identical keys in two tenants create independent executions and never replay across tenants', async () => {
    const key = 'ui-shared-key-0001';
    const a = await confirmed(A);
    const b = await confirmed(B, peopleB);
    const ea = await f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: key });
    const eb = await f.store().beginWrite(B, P.reviewerB, { ...b, idempotencyKey: key });
    expect(ea.replayed).toBe(false); expect(eb.replayed).toBe(false);
    expect(eb.executionId).not.toBe(ea.executionId);
    await f.store().finishWrite(A, P.reviewer, { executionId: ea.executionId, outcome: 'COMMITTED', providerReference: 'qb-ref-a', committedCount: 2 });
    const replayB = await f.store().beginWrite(B, P.reviewerB, { ...b, idempotencyKey: key });
    expect(replayB).toMatchObject({ executionId: eb.executionId, status: 'PENDING', providerReference: null });
    // Tenant B staff cannot reach tenant A's record with the same key: refused before any lookup.
    await expect(f.store().beginWrite(A, P.reviewerB, { ...a, idempotencyKey: key })).rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_ACCESS_DENIED' });
    // Tenant B presenting tenant A's authorization in its own scope finds nothing.
    await expect(f.store().beginWrite(B, P.reviewerB, { ...a, idempotencyKey: 'ui-cross-key-0002' })).rejects.toMatchObject({ status: 404 });
    const rows = (await f.pg.query<{ tenant_id: string }>(`SELECT tenant_id FROM taxguard_accounting_sync_executions WHERE idempotency_key=$1 ORDER BY tenant_id`, [key])).rows;
    expect(rows.map(r => r.tenant_id)).toEqual(['tA', 'tB']);
  });
  it('identical keys for two clients of one tenant are independent', async () => {
    const key = 'ui-client-key-0001';
    const c1 = await confirmed(A);
    const c2scope = { ...A, clientId: 'c2' };
    const c2 = await confirmed(c2scope, { owner: P.ownerA2, preparer: P.preparer, reviewer: P.reviewer });
    const e1 = await f.store().beginWrite(A, P.reviewer, { ...c1, idempotencyKey: key });
    const e2 = await f.store().beginWrite(c2scope, P.reviewer, { ...c2, idempotencyKey: key });
    expect([e1.replayed, e2.replayed]).toEqual([false, false]);
    expect(e2.executionId).not.toBe(e1.executionId);
    // The senior reviewer is assigned to c1 only: refused on c2 before any lookup of the shared key.
    await expect(f.store().beginWrite(c2scope, P.senior, { ...c2, idempotencyKey: key })).rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_ACCESS_DENIED' });
  });
  it('a valid retry with the same key and request replays the same execution and its recorded outcome', async () => {
    const a = await confirmed(A);
    const key = 'ui-retry-key-0001';
    const first = await f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: key });
    const again = await f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: key });
    expect(again).toMatchObject({ executionId: first.executionId, status: 'PENDING', replayed: true });
    await f.store().finishWrite(A, P.reviewer, { executionId: first.executionId, outcome: 'COMMITTED', providerReference: 'qb-ref-retry', committedCount: 2 });
    const replay = await f.store().beginWrite(A, P.senior, { ...a, idempotencyKey: key });
    expect(replay).toMatchObject({ executionId: first.executionId, status: 'COMMITTED', providerReference: 'qb-ref-retry', committedEntriesCount: 2, replayed: true });
    expect(await auditCount('ACCOUNTING_WRITE_EXECUTION_STARTED', 'executionId', first.executionId)).toBe(1);
    expect(await auditCount('ACCOUNTING_WRITE_COMMITTED', 'executionId', first.executionId)).toBe(1);
  });
  it('the same key with a different request fingerprint is an explicit conflict', async () => {
    const a = await confirmed(A);
    const key = 'ui-conflict-key-0001';
    const e = await f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: key });
    await f.store().finishWrite(A, P.reviewer, { executionId: e.executionId, outcome: 'FAILED', errorCode: 'PROVIDER_REJECTED' });
    const b = await confirmed(A);
    await expect(f.store().beginWrite(A, P.reviewer, { ...b, idempotencyKey: key })).rejects.toMatchObject({ code: 'ACCOUNTING_IDEMPOTENCY_CONFLICT', status: 409 });
    await expect(f.store().beginWrite(A, P.reviewer, { ...a, payloadHash: 'a'.repeat(64), idempotencyKey: key })).rejects.toMatchObject({ code: 'ACCOUNTING_IDEMPOTENCY_CONFLICT' });
  });
  it('a confirmed authorization is consumed once; a second key cannot execute it again', async () => {
    const a = await confirmed(A);
    await f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: 'ui-consume-key-0001' });
    await expect(f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: 'ui-consume-key-0002' }))
      .rejects.toMatchObject({ code: 'ACCOUNTING_WRITE_AUTHORIZATION_CONSUMED', status: 409 });
  });
  it('missing or malformed keys are refused', async () => {
    const a = await confirmed(A);
    for (const key of ['', 'short', 'has spaces in it', 'x'.repeat(129), 'bad/slash-key'])
      await expect(f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: key })).rejects.toMatchObject({ code: 'IDEMPOTENCY_KEY_REQUIRED', status: 400 });
  });
  it('an unconfirmed authorization cannot execute', async () => {
    const s = f.store();
    const open = (await s.readState(A, P.reviewer)).authorization;
    if (open && ['CLIENT_AUTHORIZED', 'PREPARED', 'APPROVED', 'CONFIRMED'].includes(open.status)) await s.cancel(A, P.reviewer, { authorizationId: open.authorizationId, reason: 'Synthetic test reset' });
    const auth = await s.clientAuthorize(A, P.ownerA);
    const prepared = await s.prepare(A, P.preparer, ['je-unconfirmed-1']);
    await expect(s.beginWrite(A, P.reviewer, { authorizationId: auth.authorizationId, payloadHash: prepared.payloadHash!, idempotencyKey: 'ui-unconfirmed-0001' }))
      .rejects.toMatchObject({ code: 'ACCOUNTING_WRITE_PIPELINE_INCOMPLETE' });
    await s.cancel(A, P.ownerA, { authorizationId: auth.authorizationId, reason: 'Synthetic test reset' });
  });
  it('sequential duplicate submissions in one database produce exactly one execution', async () => {
    const a = await confirmed(A);
    const key = 'ui-burst-key-0001';
    const results = await Promise.allSettled(Array.from({ length: 6 }, () => f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: key })));
    const ok = results.filter(r => r.status === 'fulfilled').map(r => (r as PromiseFulfilledResult<any>).value);
    expect(new Set(ok.map(r => r.executionId)).size).toBe(1);
    expect(ok.filter(r => r.replayed === false)).toHaveLength(1);
    expect((await f.pg.query<{ n: number }>(`SELECT count(*)::int n FROM taxguard_accounting_sync_executions WHERE tenant_id='tA' AND idempotency_key=$1`, [key])).rows[0].n).toBe(1);
  });
});

describe('restart recovery and ambiguous outcomes', () => {
  it('after a restart, an expired PENDING execution becomes OUTCOME_UNKNOWN instead of being executed again', async () => {
    const a = await confirmed(A);
    const key = 'ui-restart-key-0001';
    const started = await f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: key });
    // Simulated crash: no outcome was recorded and the lease expired.
    await f.pg.query(`UPDATE taxguard_accounting_sync_executions SET created_at = now() - interval '10 minutes' WHERE execution_id=$1`, [started.executionId]);
    const restarted = f.store();
    const after = await restarted.beginWrite(A, P.reviewer, { ...a, idempotencyKey: key });
    expect(after).toMatchObject({ executionId: started.executionId, status: 'OUTCOME_UNKNOWN', errorCode: 'EXECUTION_LEASE_EXPIRED', replayed: true });
    expect((await restarted.readState(A, P.reviewer)).authorization?.status).toBe('OUTCOME_UNKNOWN');
    expect(await auditCount('ACCOUNTING_WRITE_OUTCOME_UNKNOWN', 'executionId', started.executionId)).toBe(1);
    // Within the lease the same retry reports PENDING (in progress), not a new execution.
    const b = await confirmed(A);
    const fresh = await restarted.beginWrite(A, P.reviewer, { ...b, idempotencyKey: 'ui-restart-key-0002' });
    expect((await restarted.beginWrite(A, P.reviewer, { ...b, idempotencyKey: 'ui-restart-key-0002' })).status).toBe('PENDING');
    await restarted.finishWrite(A, P.reviewer, { executionId: fresh.executionId, outcome: 'OUTCOME_UNKNOWN', errorCode: 'PROVIDER_TIMEOUT' });
  });
  it('an unknown outcome is resolved only by reconciliation, and only once', async () => {
    const a = await confirmed(A);
    const e = await f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: 'ui-reconcile-key-0001' });
    await f.store().finishWrite(A, P.reviewer, { executionId: e.executionId, outcome: 'OUTCOME_UNKNOWN', errorCode: 'PROVIDER_TIMEOUT' });
    await expect(f.store().finishWrite(A, P.reviewer, { executionId: e.executionId, outcome: 'COMMITTED', providerReference: 'x', committedCount: 1 }))
      .rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_EXECUTION_NOT_PENDING' });
    await expect(f.store().reconcile(A, P.preparer, { executionId: e.executionId, outcome: 'COMMITTED', providerReference: 'x', committedCount: 1 }))
      .rejects.toMatchObject({ status: 403 });
    const done = await f.store().reconcile(A, P.reviewer, { executionId: e.executionId, outcome: 'COMMITTED', providerReference: 'qb-found', committedCount: 2 });
    expect(done).toMatchObject({ status: 'COMMITTED', providerReference: 'qb-found' });
    await expect(f.store().reconcile(A, P.reviewer, { executionId: e.executionId, outcome: 'FAILED' })).rejects.toMatchObject({ code: 'ACCOUNTING_SYNC_EXECUTION_NOT_UNKNOWN' });
    await expect(f.store().reconcile(B, P.reviewerB, { executionId: e.executionId, outcome: 'FAILED' })).rejects.toMatchObject({ status: 404 });
  });
  it('an executing or unknown authorization cannot be cancelled', async () => {
    const a = await confirmed(A);
    await f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: 'ui-nocancel-key-0001' });
    await expect(f.store().cancel(A, P.ownerA, { authorizationId: a.authorizationId, reason: 'Synthetic attempt' })).rejects.toMatchObject({ code: 'ACCOUNTING_WRITE_NOT_CANCELLABLE' });
  });
});

describe('audit integrity and privileges', () => {
  it('every stage writes exactly one audit record attributed to the authenticated actor', async () => {
    const a = await confirmed(A);
    const e = await f.store().beginWrite(A, P.reviewer, { ...a, idempotencyKey: 'ui-audit-key-0001' });
    await f.store().finishWrite(A, P.reviewer, { executionId: e.executionId, outcome: 'COMMITTED', providerReference: 'qb-audit', committedCount: 2 });
    const rows = (await f.pg.query<{ action: string; actor_uid: string }>(`SELECT action, actor_uid FROM taxguard_audit_log
      WHERE tenant_id='tA' AND metadata->>'authorizationId'=$1 ORDER BY event_sequence`, [a.authorizationId])).rows;
    expect(rows.map(r => [r.action, r.actor_uid])).toEqual([
      ['ACCOUNTING_WRITE_CLIENT_AUTHORIZED', P.ownerA], ['ACCOUNTING_WRITE_PREPARED', P.preparer], ['ACCOUNTING_WRITE_APPROVED', P.reviewer],
      ['ACCOUNTING_WRITE_CONFIRMED', P.reviewer], ['ACCOUNTING_WRITE_EXECUTION_STARTED', P.reviewer], ['ACCOUNTING_WRITE_COMMITTED', P.reviewer]]);
  });
  it('a refused stage writes no audit record and changes nothing', async () => {
    const before = (await f.pg.query<{ n: number }>(`SELECT count(*)::int n FROM taxguard_audit_log WHERE action LIKE 'ACCOUNTING_WRITE_%'`)).rows[0].n;
    await expect(f.store().clientAuthorize(A, P.preparer)).rejects.toBeTruthy();
    await expect(f.store().prepare(A, P.ownerA, ['je-1'])).rejects.toBeTruthy();
    expect((await f.pg.query<{ n: number }>(`SELECT count(*)::int n FROM taxguard_audit_log WHERE action LIKE 'ACCOUNTING_WRITE_%'`)).rows[0].n).toBe(before);
  });
  it('tables are not reachable by client-facing roles; RPCs are service_role only; helpers are internal', async () => {
    for (const role of ['anon', 'authenticated']) for (const table of ['taxguard_accounting_write_authorizations', 'taxguard_accounting_sync_executions'])
      for (const privilege of ['SELECT', 'INSERT', 'UPDATE', 'DELETE'])
        expect((await f.pg.query<{ ok: boolean }>(`SELECT has_table_privilege($1, $2, $3) ok`, [role, 'public.' + table, privilege])).rows[0].ok, `${role} ${privilege} ${table}`).toBe(false);
    const fns = (await f.pg.query<{ proname: string; sig: string }>(`SELECT p.proname, p.oid::regprocedure::text sig FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname LIKE 'taxguard\\_accounting\\_sync\\_%'`)).rows;
    const entry = new Set(['taxguard_accounting_sync_client_authorize', 'taxguard_accounting_sync_prepare', 'taxguard_accounting_sync_approve', 'taxguard_accounting_sync_confirm',
      'taxguard_accounting_sync_cancel', 'taxguard_accounting_sync_begin_write', 'taxguard_accounting_sync_finish_write', 'taxguard_accounting_sync_reconcile', 'taxguard_accounting_sync_read_state']);
    expect(fns.length).toBeGreaterThan(entry.size);
    for (const fn of fns) {
      const can = async (role: string) => (await f.pg.query<{ ok: boolean }>(`SELECT has_function_privilege($1, $2, 'EXECUTE') ok`, [role, fn.sig])).rows[0].ok;
      expect(await can('anon'), fn.sig).toBe(false);
      expect(await can('authenticated'), fn.sig).toBe(false);
      expect(await can('service_role'), fn.sig).toBe(entry.has(fn.proname));
    }
    const definers = (await f.pg.query<{ proname: string }>(`SELECT p.proname FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
      WHERE n.nspname='public' AND p.proname LIKE 'taxguard\\_accounting\\_sync\\_%' AND p.prosecdef
        AND NOT EXISTS (SELECT 1 FROM unnest(p.proconfig) c WHERE c LIKE 'search_path=pg_catalog, public, pg_temp')`)).rows;
    expect(definers).toEqual([]);
  });
});
