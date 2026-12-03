import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { bookkeepingRouter } from '../server/routes/bookkeeping.routes';
import { db } from '../server/db';
import { SqlAccountingSyncStore, setAccountingSyncStoreForTesting } from '../server/taxguard/bookkeeping/accountingSyncStore';
import { AmbiguousProviderOutcomeError, accountingProvider, setAccountingProviderForTesting, type AccountingProviderAdapter, type ProviderWriteResult }
  from '../server/taxguard/bookkeeping/accountingProviders';
import { accountingSyncFixture, SYNC_PEOPLE as P, type AccountingSyncFixture } from './helpers/accountingSyncFixture';
import { pgliteRpc } from './helpers/pgliteRpc';

// DEF-014..DEF-018 over HTTP -> /api/bookkeeping/sync -> SqlAccountingSyncStore -> proposal 20261203000000 (PGlite).
// Providers are SYNTHETIC test adapters; nothing contacts QuickBooks or Xero.
let f: AccountingSyncFixture;
let server: Server; let origin: string;
let failFinishOnce = false;
let wrappedStore: SqlAccountingSyncStore;

const users: Record<string, { role: string; tenantId: string; clientId?: string }> = {
  [P.ownerA]: { role: 'client', tenantId: 'tA', clientId: 'c1' }, [P.ownerB]: { role: 'client', tenantId: 'tB', clientId: 'c1' },
  [P.preparer]: { role: 'accountant', tenantId: 'tA' }, [P.reviewer]: { role: 'reviewer', tenantId: 'tA' }, [P.senior]: { role: 'senior_reviewer', tenantId: 'tA' },
  [P.reviewerPreparer]: { role: 'reviewer', tenantId: 'tA' }, [P.recruiter]: { role: 'recruiter', tenantId: 'tA' },
  [P.preparerB]: { role: 'accountant', tenantId: 'tB' }, [P.reviewerB]: { role: 'reviewer', tenantId: 'tB' },
};

/** Synthetic adapter: records every call; behaviour is set per test. */
function syntheticAdapter() {
  const calls: Array<{ op: string; key?: string; entryIds?: readonly string[] }> = [];
  const adapter = {
    provider: 'QUICKBOOKS' as const, synthetic: true, supportsIdempotency: true,
    read: async () => ({ accounts: 3, transactions: 7 }) as { accounts: number; transactions: number },
    write: async (): Promise<ProviderWriteResult> => ({ outcome: 'COMMITTED', providerReference: 'qb-synthetic-1', committedCount: 2 }),
    lookup: async (): Promise<{ found: false } | { found: true; providerReference: string; committedCount: number }> => ({ found: false }),
    async readOnlySync() { calls.push({ op: 'read' }); return adapter.read(); },
    async writeEntries(_s: unknown, input: { providerIdempotencyKey: string; entryIds: readonly string[] }) { calls.push({ op: 'write', key: input.providerIdempotencyKey, entryIds: input.entryIds }); return adapter.write(); },
    async lookupWrite(_s: unknown, key: string) { calls.push({ op: 'lookup', key }); return adapter.lookup(); },
  };
  return { adapter, calls };
}
let provider: ReturnType<typeof syntheticAdapter>;

beforeAll(async () => {
  f = await accountingSyncFixture();
  const rpc = pgliteRpc(() => f.pg);
  wrappedStore = new SqlAccountingSyncStore({
    rpc(name, args) {
      if (failFinishOnce && name === 'taxguard_accounting_sync_finish_write') { failFinishOnce = false; return Promise.reject(new Error('synthetic store outage')); }
      return rpc.rpc(name, args);
    },
  });
  setAccountingSyncStoreForTesting(wrappedStore);
  const app = express(); app.use(express.json()); app.use('/api/bookkeeping', bookkeepingRouter);
  server = createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}, 120000);
afterAll(async () => {
  setAccountingSyncStoreForTesting(null); setAccountingProviderForTesting('QUICKBOOKS', null);
  server?.closeAllConnections(); await new Promise<void>(r => server ? server.close(() => r()) : r()); await f?.pg.close();
});
beforeEach(() => {
  vi.stubEnv('NODE_ENV', 'test');
  provider = syntheticAdapter();
  setAccountingProviderForTesting('QUICKBOOKS', provider.adapter as unknown as AccountingProviderAdapter);
  for (const [id, u] of Object.entries(users)) {
    db.users.set(id, { id, name: 'Synthetic ' + u.role, email: id + '@example.test', role: u.role as any, tenantId: u.tenantId, ...(u.clientId ? { clientId: u.clientId } : {}),
      status: 'active', createdAt: '2025-01-01', isVerified: true } as any);
    db.sessions.set(id + '-token', { userId: id, expiresAt: Date.now() + 60_000 } as any);
    if (!u.clientId) db.clientAccountantAssignments.set(`acs-${id}`, { id: `acs-${id}`, clientId: 'c1', clientName: 'c1', accountantId: id, assignmentType: 'primary', status: 'active',
      accessScope: [], assignedBy: 'admin', assignedByName: 'Admin', assignedAt: '2025-01-01T00:00:00Z', effectiveDate: '2025-01-01T00:00:00Z' } as any);
  }
});
afterEach(() => {
  for (const id of Object.keys(users)) { db.users.delete(id); db.sessions.delete(id + '-token'); db.clientAccountantAssignments.delete(`acs-${id}`); }
  setAccountingProviderForTesting('QUICKBOOKS', null);
  vi.unstubAllEnvs();
});

const call = async (who: string, method: 'GET' | 'POST', path: string, body: Record<string, unknown> = {}, headers: Record<string, string> = {}) => {
  const query = method === 'GET' ? '?clientId=c1' : '';
  const response = await fetch(origin + '/api/bookkeeping/sync' + path + query, { method,
    headers: { Authorization: `Bearer ${who}-token`, 'Content-Type': 'application/json', ...headers },
    ...(method === 'POST' ? { body: JSON.stringify({ clientId: 'c1', ...body }) } : {}) });
  return { status: response.status, body: await response.json().catch(() => null) as any };
};
let seq = 0;
/** Drives the pipeline to CONFIRMED over HTTP for tenant A (or B) and returns what the commit needs. */
async function confirmedOverHttp(people = { owner: P.ownerA as string, preparer: P.preparer as string, reviewer: P.reviewer as string }) {
  const state = await call(people.reviewer, 'GET', '/state');
  const open = state.body?.authorization;
  if (open && ['CLIENT_AUTHORIZED', 'PREPARED', 'APPROVED', 'CONFIRMED'].includes(open.status))
    expect((await call(people.reviewer, 'POST', '/write-authorize/cancel', { authorizationId: open.authorizationId, reason: 'Synthetic test reset' })).status).toBe(200);
  if (open && ['EXECUTING', 'OUTCOME_UNKNOWN'].includes(open.status)) await f.pg.query(`UPDATE taxguard_accounting_write_authorizations SET status='FAILED' WHERE authorization_id=$1`, [open.authorizationId]);
  const auth = await call(people.owner, 'POST', '/write-authorize/client', { provider: 'QUICKBOOKS' });
  expect(auth.status).toBe(200);
  const prepared = await call(people.preparer, 'POST', '/write-authorize/accountant', { journalEntryIds: [`je-h${++seq}-b`, `je-h${seq}-a`] });
  expect(prepared.status).toBe(200);
  const { authorizationId, payloadHash, evidenceVersion } = prepared.body.authorization;
  expect((await call(people.reviewer, 'POST', '/write-authorize/reviewer', { authorizationId, payloadHash, evidenceVersion })).status).toBe(200);
  expect((await call(people.reviewer, 'POST', '/write-authorize/confirm', { authorizationId, confirmationPhrase: 'CONFIRM_WRITE_TO_LEDGER' })).status).toBe(200);
  return { authorizationId, payloadHash, entryIds: prepared.body.authorization.entryIds as string[] };
}
const commit = (who: string, body: Record<string, unknown>, key?: string) => call(who, 'POST', '/write-commit', body, key === undefined ? {} : { 'Idempotency-Key': key });
const executions = async (key: string) => (await f.pg.query<{ n: number }>(`SELECT count(*)::int n FROM taxguard_accounting_sync_executions WHERE idempotency_key=$1`, [key])).rows[0].n;

describe('DEF-018 no fabricated synchronization results', () => {
  it('reports an uncommissioned provider explicitly and never invents counts', async () => {
    setAccountingProviderForTesting('QUICKBOOKS', null);
    const r = await call(P.preparer, 'POST', '/read-only', { provider: 'QUICKBOOKS', idempotencyKey: 'sync_1700000000000' });
    expect(r.status).toBe(503);
    expect(r.body).toEqual({ success: false, code: 'ACCOUNTING_PROVIDER_NOT_COMMISSIONED', error: 'ACCOUNTING_PROVIDER_NOT_COMMISSIONED', provider: 'QUICKBOOKS', readOnly: true });
    expect(JSON.stringify(r.body)).not.toMatch(/\b(38|142)\b/);
    const xero = await call(P.preparer, 'POST', '/read-only', { provider: 'XERO' });
    expect(xero.body.code).toBe('ACCOUNTING_PROVIDER_NOT_COMMISSIONED');
  });
  it('returns provider-derived counts only, labelled synthetic for a test adapter', async () => {
    const r = await call(P.preparer, 'POST', '/read-only', { provider: 'QUICKBOOKS' });
    expect(r.status).toBe(200);
    expect(r.body).toEqual({ success: true, provider: 'QUICKBOOKS', readOnly: true, syncedAccounts: 3, syncedTransactions: 7, synthetic: true });
  });
  it('an unavailable provider or a malformed provider result is a failure, not a sync', async () => {
    provider.adapter.read = async () => { throw new Error('synthetic outage'); };
    expect((await call(P.preparer, 'POST', '/read-only', {})).body).toMatchObject({ success: false, code: 'ACCOUNTING_PROVIDER_UNAVAILABLE' });
    provider.adapter.read = async () => ({ accounts: -1, transactions: 1.5 });
    expect((await call(P.preparer, 'POST', '/read-only', {})).status).toBe(502);
  });
  it('synthetic adapters are never used in production', () => {
    expect(accountingProvider('QUICKBOOKS')).not.toBeNull();
    vi.stubEnv('NODE_ENV', 'production');
    expect(accountingProvider('QUICKBOOKS')).toBeNull();
  });
  it('status reports the durable state and whether a provider is commissioned, with no counts', async () => {
    const r = await call(P.ownerA, 'GET', '/state');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ provider: 'QUICKBOOKS', readOnly: true, providerCommissioned: true, synthetic: true });
    expect(Object.keys(r.body)).not.toEqual(expect.arrayContaining(['syncedAccountsCount', 'syncedTransactionsCount']));
    setAccountingProviderForTesting('QUICKBOOKS', null);
    expect((await call(P.ownerA, 'GET', '/state')).body.providerCommissioned).toBe(false);
  });
  it('fails closed when durable storage is not configured', async () => {
    setAccountingSyncStoreForTesting(null);
    try {
      expect((await call(P.ownerA, 'POST', '/write-authorize/client', {})).body).toEqual({ code: 'ACCOUNTING_SYNC_STORE_UNAVAILABLE', error: 'ACCOUNTING_SYNC_STORE_UNAVAILABLE' });
      expect((await call(P.ownerA, 'GET', '/state')).status).toBe(503);
    } finally {
      setAccountingSyncStoreForTesting(wrappedStore);
    }
  });
});

describe('DEF-017 role enforcement at the route', () => {
  it('refuses every operation to the wrong role before touching the store', async () => {
    const before = (await f.pg.query<{ n: number }>(`SELECT count(*)::int n FROM taxguard_audit_log WHERE action LIKE 'ACCOUNTING_WRITE_%'`)).rows[0].n;
    const denied = [
      await call(P.preparer, 'POST', '/write-authorize/client', {}),
      await call(P.reviewer, 'POST', '/write-authorize/client', {}),
      await call(P.ownerA, 'POST', '/write-authorize/accountant', { journalEntryIds: ['je-1'] }),
      await call(P.ownerA, 'POST', '/write-authorize/reviewer', { authorizationId: '00000000-0000-4000-8000-000000000000', payloadHash: 'a'.repeat(64), evidenceVersion: 1 }),
      await call(P.preparer, 'POST', '/write-authorize/reviewer', { authorizationId: '00000000-0000-4000-8000-000000000000', payloadHash: 'a'.repeat(64), evidenceVersion: 1 }),
      await call(P.preparer, 'POST', '/write-authorize/confirm', { authorizationId: '00000000-0000-4000-8000-000000000000', confirmationPhrase: 'CONFIRM_WRITE_TO_LEDGER' }),
      await call(P.preparer, 'POST', '/write-commit', { authorizationId: '00000000-0000-4000-8000-000000000000', payloadHash: 'a'.repeat(64) }, { 'Idempotency-Key': 'ui-role-0001' }),
      await call(P.ownerA, 'POST', '/write-commit', { authorizationId: '00000000-0000-4000-8000-000000000000', payloadHash: 'a'.repeat(64) }, { 'Idempotency-Key': 'ui-role-0002' }),
      await call(P.ownerA, 'POST', '/read-only', {}),
      await call(P.preparer, 'POST', '/write-reconcile', { executionId: '00000000-0000-4000-8000-000000000000' }),
    ];
    for (const r of denied) expect(r).toMatchObject({ status: 403, body: { code: 'ACCOUNTING_SYNC_ROLE_DENIED' } });
    for (const path of ['/state', '/read-only']) expect((await call(P.recruiter, path === '/state' ? 'GET' : 'POST', path)).status).toBe(403);
    expect((await f.pg.query<{ n: number }>(`SELECT count(*)::int n FROM taxguard_audit_log WHERE action LIKE 'ACCOUNTING_WRITE_%'`)).rows[0].n).toBe(before);
    expect(provider.calls).toEqual([]);
  });
  it('the authorized roles succeed for each stage, cancellation and status', async () => {
    const { authorizationId } = await confirmedOverHttp();
    expect((await call(P.ownerA, 'GET', '/state')).body.authorization).toMatchObject({ authorizationId, status: 'CONFIRMED', preparedBy: P.preparer, approvedBy: P.reviewer });
    expect((await call(P.ownerA, 'POST', '/write-authorize/cancel', { authorizationId, reason: 'Client withdrew consent' })).body.authorization.status).toBe('CANCELLED');
  });
  it('a client cannot act for another client, and the tenant always comes from the session', async () => {
    const other = await call(P.ownerA, 'POST', '/write-authorize/client', { clientId: 'c2' });
    expect(other).toMatchObject({ status: 403, body: { code: 'CLIENT_ACCESS_DENIED' } });
    const foreign = await call(P.ownerB, 'POST', '/write-authorize/client', { tenantId: 'tA' });
    expect(foreign.status).toBe(200);
    expect((await f.pg.query(`SELECT tenant_id FROM taxguard_accounting_write_authorizations WHERE authorization_id=$1`, [foreign.body.authorization.authorizationId])).rows[0])
      .toEqual({ tenant_id: 'tB' });
  });
});

describe('DEF-016 maker-checker cannot be spoofed by the caller', () => {
  it('ignores a caller-supplied accountantUid and refuses the real preparer as reviewer', async () => {
    await confirmedOverHttp(); // leaves a fresh slot after cancel below
    const state = (await call(P.reviewer, 'GET', '/state')).body.authorization;
    await call(P.reviewer, 'POST', '/write-authorize/cancel', { authorizationId: state.authorizationId, reason: 'Synthetic test reset' });
    await call(P.ownerA, 'POST', '/write-authorize/client', {});
    const prepared = (await call(P.reviewerPreparer, 'POST', '/write-authorize/accountant', { journalEntryIds: ['je-spoof-1'], accountantUid: 'someone-else', preparerUid: 'someone-else' })).body.authorization;
    expect(prepared.preparedBy).toBe(P.reviewerPreparer);
    const self = await call(P.reviewerPreparer, 'POST', '/write-authorize/reviewer', { authorizationId: prepared.authorizationId, payloadHash: prepared.payloadHash,
      evidenceVersion: prepared.evidenceVersion, accountantUid: 'accountant_alice' });
    expect(self).toMatchObject({ status: 403, body: { code: 'MAKER_CHECKER_VIOLATION' } });
    const stale = await call(P.senior, 'POST', '/write-authorize/reviewer', { authorizationId: prepared.authorizationId, payloadHash: 'b'.repeat(64), evidenceVersion: prepared.evidenceVersion });
    expect(stale).toMatchObject({ status: 409, body: { code: 'ACCOUNTING_WRITE_EVIDENCE_STALE' } });
    const ok = await call(P.senior, 'POST', '/write-authorize/reviewer', { authorizationId: prepared.authorizationId, payloadHash: prepared.payloadHash, evidenceVersion: prepared.evidenceVersion });
    expect(ok.body.authorization).toMatchObject({ status: 'APPROVED', approvedBy: P.senior, preparedBy: P.reviewerPreparer });
    await call(P.senior, 'POST', '/write-authorize/cancel', { authorizationId: prepared.authorizationId, reason: 'Synthetic test reset' });
  });
});

describe('DEF-015 durable retry protection', () => {
  it('requires a valid Idempotency-Key header and never generates one', async () => {
    const c = await confirmedOverHttp();
    const body = { authorizationId: c.authorizationId, payloadHash: c.payloadHash, idempotencyKey: 'ui-body-only-key-0001' };
    for (const key of [undefined, '', 'short', 'bad key with spaces', 'x'.repeat(129)])
      expect(await commit(P.reviewer, body, key)).toMatchObject({ status: 400, body: { code: 'IDEMPOTENCY_KEY_REQUIRED' } });
    expect((await f.pg.query<{ n: number }>(`SELECT count(*)::int n FROM taxguard_accounting_sync_executions WHERE authorization_id=$1`, [c.authorizationId])).rows[0].n).toBe(0);
    expect(provider.calls).toEqual([]);
  });
  it('an uncommissioned provider does not consume a confirmed authorization', async () => {
    const c = await confirmedOverHttp();
    setAccountingProviderForTesting('QUICKBOOKS', null);
    expect((await commit(P.reviewer, c, 'ui-nocommission-0001')).body.code).toBe('ACCOUNTING_PROVIDER_NOT_COMMISSIONED');
    expect((await call(P.reviewer, 'GET', '/state')).body.authorization.status).toBe('CONFIRMED');
  });
  it('commits once, passes a deterministic provider idempotency key, and replays the recorded result on retry', async () => {
    const c = await confirmedOverHttp();
    const first = await commit(P.reviewer, { authorizationId: c.authorizationId, payloadHash: c.payloadHash }, 'ui-commit-key-0001');
    expect(first).toMatchObject({ status: 200, body: { success: true, synthetic: true, execution: { status: 'COMMITTED', providerReference: 'qb-synthetic-1', committedEntriesCount: 2, replayed: false } } });
    expect(provider.calls).toEqual([{ op: 'write', key: `taxguard-${first.body.execution.executionId}`, entryIds: [...c.entryIds].sort() }]);
    const retry = await commit(P.senior, { authorizationId: c.authorizationId, payloadHash: c.payloadHash }, 'ui-commit-key-0001');
    expect(retry).toMatchObject({ status: 200, body: { success: true, execution: { executionId: first.body.execution.executionId, replayed: true } } });
    expect(provider.calls).toHaveLength(1);
    const conflict = await commit(P.reviewer, { authorizationId: c.authorizationId, payloadHash: 'c'.repeat(64) }, 'ui-commit-key-0001');
    expect(conflict).toMatchObject({ status: 409, body: { code: 'ACCOUNTING_IDEMPOTENCY_CONFLICT' } });
    expect((await commit(P.reviewer, { authorizationId: c.authorizationId, payloadHash: c.payloadHash }, 'ui-commit-key-0002')).body.code).toBe('ACCOUNTING_WRITE_AUTHORIZATION_CONSUMED');
    expect(provider.calls).toHaveLength(1);
  });
  it('concurrent duplicate requests reach the provider exactly once', async () => {
    const c = await confirmedOverHttp();
    let release!: () => void;
    const gate = new Promise<void>(r => { release = r; });
    provider.adapter.write = async () => { await gate; return { outcome: 'COMMITTED', providerReference: 'qb-concurrent', committedCount: 2 }; };
    const inflight = Array.from({ length: 5 }, () => commit(P.reviewer, { authorizationId: c.authorizationId, payloadHash: c.payloadHash }, 'ui-concurrent-key-0001'));
    await vi.waitFor(() => expect(provider.calls.length).toBe(1));
    await new Promise(r => setTimeout(r, 100));
    release();
    const results = await Promise.all(inflight);
    expect(provider.calls).toHaveLength(1);
    expect(results.filter(r => r.status === 200)).toHaveLength(1);
    for (const r of results.filter(r => r.status !== 200)) expect(r).toMatchObject({ status: 409, body: { code: 'ACCOUNTING_WRITE_IN_PROGRESS' } });
    expect(await executions('ui-concurrent-key-0001')).toBe(1);
  });
  it('a definitive provider rejection is recorded as FAILED and is not retried', async () => {
    const c = await confirmedOverHttp();
    provider.adapter.write = async () => ({ outcome: 'REJECTED', code: 'ACCOUNT_CLOSED' });
    expect(await commit(P.reviewer, c, 'ui-rejected-key-0001')).toMatchObject({ status: 422, body: { code: 'ACCOUNTING_PROVIDER_REJECTED', execution: { status: 'FAILED', errorCode: 'ACCOUNT_CLOSED' } } });
    expect((await commit(P.reviewer, c, 'ui-rejected-key-0001')).status).toBe(422);
    expect(provider.calls).toHaveLength(1);
  });
});

describe('ambiguous provider outcomes are reconciled, never blindly retried', () => {
  it('records OUTCOME_UNKNOWN on a timeout, refuses to re-send on retry, and reconciles from provider evidence', async () => {
    const c = await confirmedOverHttp();
    provider.adapter.write = async () => { throw new AmbiguousProviderOutcomeError('PROVIDER_TIMEOUT'); };
    const first = await commit(P.reviewer, c, 'ui-ambiguous-key-0001');
    expect(first).toMatchObject({ status: 202, body: { success: false, code: 'RECONCILIATION_REQUIRED', execution: { status: 'OUTCOME_UNKNOWN', errorCode: 'PROVIDER_TIMEOUT' } } });
    expect((await commit(P.reviewer, c, 'ui-ambiguous-key-0001')).status).toBe(202);
    expect(provider.calls.filter(x => x.op === 'write')).toHaveLength(1);
    expect((await call(P.preparer, 'POST', '/write-reconcile', { executionId: first.body.execution.executionId })).status).toBe(403);
    provider.adapter.lookup = async () => ({ found: true, providerReference: 'qb-found-later', committedCount: 2 });
    const reconciled = await call(P.reviewer, 'POST', '/write-reconcile', { executionId: first.body.execution.executionId });
    expect(reconciled).toMatchObject({ status: 200, body: { success: true, execution: { status: 'COMMITTED', providerReference: 'qb-found-later' } } });
    expect(provider.calls.at(-1)).toEqual({ op: 'lookup', key: `taxguard-${first.body.execution.executionId}` });
    expect((await commit(P.reviewer, c, 'ui-ambiguous-key-0001')).body.execution.status).toBe('COMMITTED');
  });
  it('an unexpected provider error or unrecognized result is treated as unknown', async () => {
    const c = await confirmedOverHttp();
    provider.adapter.write = async () => ({ outcome: 'MAYBE' } as any);
    expect((await commit(P.reviewer, c, 'ui-unrecognized-key-0001')).body.execution).toMatchObject({ status: 'OUTCOME_UNKNOWN', errorCode: 'PROVIDER_RESULT_UNRECOGNIZED' });
    const d = await confirmedOverHttp();
    provider.adapter.write = async () => { throw new Error('ECONNRESET'); };
    expect((await commit(P.reviewer, d, 'ui-reset-key-0001')).body.execution).toMatchObject({ status: 'OUTCOME_UNKNOWN', errorCode: 'PROVIDER_OUTCOME_UNKNOWN' });
  });
  it('if the outcome cannot be recorded after the provider call, the response says reconcile and the lease expires to unknown', async () => {
    const c = await confirmedOverHttp();
    failFinishOnce = true;
    const r = await commit(P.reviewer, c, 'ui-unrecorded-key-0001');
    expect(r).toMatchObject({ status: 202, body: { code: 'RECONCILIATION_REQUIRED', execution: { errorCode: 'OUTCOME_NOT_RECORDED' } } });
    await f.pg.query(`UPDATE taxguard_accounting_sync_executions SET created_at = now() - interval '10 minutes' WHERE idempotency_key='ui-unrecorded-key-0001'`);
    expect((await commit(P.reviewer, c, 'ui-unrecorded-key-0001')).body.execution).toMatchObject({ status: 'OUTCOME_UNKNOWN', errorCode: 'EXECUTION_LEASE_EXPIRED' });
    expect(provider.calls.filter(x => x.op === 'write')).toHaveLength(1);
  });
  it('reconciliation is unavailable without a provider lookup', async () => {
    const c = await confirmedOverHttp();
    provider.adapter.write = async () => { throw new AmbiguousProviderOutcomeError(); };
    const r = await commit(P.reviewer, c, 'ui-nolookup-key-0001');
    (provider.adapter as any).lookupWrite = undefined;
    expect((await call(P.reviewer, 'POST', '/write-reconcile', { executionId: r.body.execution.executionId })).body.code).toBe('ACCOUNTING_RECONCILIATION_UNAVAILABLE');
  });
});

describe('DEF-014 identical keys across tenants over HTTP', () => {
  it('tenant B reusing tenant A\'s key gets its own execution and never sees tenant A\'s result', async () => {
    const key = 'ui-http-shared-0001';
    const a = await confirmedOverHttp();
    const ra = await commit(P.reviewer, a, key);
    expect(ra.status).toBe(200);
    db.clientAccountantAssignments.set(`acs-${P.preparerB}`, { id: `acs-${P.preparerB}`, clientId: 'c1', clientName: 'c1', accountantId: P.preparerB, assignmentType: 'primary', status: 'active',
      accessScope: [], assignedBy: 'admin', assignedByName: 'Admin', assignedAt: '2025-01-01T00:00:00Z', effectiveDate: '2025-01-01T00:00:00Z' } as any);
    provider.adapter.write = async () => ({ outcome: 'COMMITTED', providerReference: 'qb-tenant-b', committedCount: 2 });
    // The development-only client resolver matches client ids across tenants in process memory and refuses staff of the
    // second tenant (fail closed). Remove tenant A's client user here; identical client ids per tenant are covered in the database suite.
    db.users.delete(P.ownerA);
    const b = await confirmedOverHttp({ owner: P.ownerB, preparer: P.preparerB, reviewer: P.reviewerB });
    const rb = await commit(P.reviewerB, b, key);
    expect(rb).toMatchObject({ status: 200, body: { execution: { replayed: false, providerReference: 'qb-tenant-b' } } });
    expect(rb.body.execution.executionId).not.toBe(ra.body.execution.executionId);
    // Tenant B replaying with tenant A's authorization in its own scope finds nothing of tenant A.
    expect((await commit(P.reviewerB, a, 'ui-http-shared-0002')).status).toBe(404);
    expect(provider.calls.filter(x => x.op === 'write')).toHaveLength(2);
  });
});
