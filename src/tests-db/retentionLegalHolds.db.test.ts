import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { createRetentionArchiveDurableRouter } from '../server/routes/retention-archive-durable.routes';
import { planCutover } from '../server/routeCutover';

// HTTP -> retention-archive durable router -> proposal 20270101110000 on real disposable PostgreSQL.
const T = 'tenantRet', C = 'RET1001';
const roles: Record<string, string> = { 'rt-mgr1': 'practice_manager', 'rt-mgr2': 'admin', 'rt-acct': 'accountant', 'rt-prep': 'accountant', 'rt-rev': 'reviewer' };
let db: TestDatabase;
let server: Server;
let origin = '';
let caseId = '';
let user: any = null;
const as = (uid: string) => { user = { id: uid, role: roles[uid], tenantId: T, status: 'active' }; };
const call = (method: 'GET' | 'POST', path: string, body?: unknown, headers?: Record<string, string>) =>
  fetch(origin + '/rt' + path, {
    method,
    headers: { 'content-type': 'application/json', ...(headers ?? {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  }).then(async r => ({ status: r.status, body: (await r.json()) as any }));

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`
    INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic RET');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'rt-client', 'Synthetic RET Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) SELECT '${T}', k, v, 'active' FROM (VALUES ${Object.entries(roles).map(([k, v]) => `('${k}','${v}')`).join(',')}) x(k, v);
    INSERT INTO taxguard_retention_policies(id, tenant_id, record_category, retention_years, legal_hold_active)
      VALUES ('ret-pol-1', '${T}', 'TAX_RETURN', 7, false);
  `);
  const practice = new PracticeStore(pgRpc(db.pool));
  const engId = (await practice.createEngagement(T, C, 'rt-mgr1', 'rt-eng-1', { title: 'Synthetic 2025', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'rt-mgr1', engId, 'active', 1);
  await practice.assign(T, C, 'rt-mgr1', 'rt-assign-p', { engagementId: engId, taxYear: 2025, role: 'preparer', userId: 'rt-prep', reason: 'Synthetic' });
  await practice.assign(T, C, 'rt-mgr1', 'rt-assign-r', { engagementId: engId, taxYear: 2025, role: 'reviewer', userId: 'rt-rev', reason: 'Synthetic' });
  caseId = (await new CaseStore(pgRpc(db.pool)).create(T, C, 'rt-mgr1', 'rt-case-1', { engagementId: engId, taxYear: 2025, returnFamily: '1040' }) as any).caseId;

  const app = express();
  app.use(express.json());
  app.use('/rt', createRetentionArchiveDurableRouter({
    client: () => pgRpc(db.pool),
    authenticate: (req: any, _res, next) => { req.user = user; next(); },
  }));
  server = createServer(app);
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}, 240_000);

afterAll(async () => {
  server?.closeAllConnections();
  await new Promise<void>(resolve => (server ? server.close(() => resolve()) : resolve()));
  await db?.stop();
});

describe('durable retention policies, legal holds & archive verification (proposal 20270101110000)', () => {
  it('restricts retention policies to managers, enforces maker-checker legal hold release, immutability, and cutover gating', async () => {
    expect(planCutover('retention-archive').eligible).toEqual([]);
    expect(planCutover('retention-archive', ['20261012250000', '20261018090000', '20270101110000']).eligible.map(r => r.key)).toEqual(['retention-archive']);

    // Non-manager refused
    as('rt-acct');
    expect((await call('GET', '/policies')).status).toBe(403);

    // Manager lists policies
    as('rt-mgr1');
    const pol = await call('GET', '/policies');
    expect(pol.status).toBe(200);
    expect(pol.body).toHaveLength(1);
    expect(pol.body[0].recordCategory).toBe('TAX_RETURN');
    expect(pol.body[0].retentionYears).toBe(7);

    // Place legal hold idempotently
    const placed = await call('POST', '/legal-hold', {
      clientId: C,
      scopeKind: 'CASE',
      scopeRef: caseId,
      reason: 'Pending synthetic audit correspondence',
    }, { 'idempotency-key': 'hold-req-0001' });
    expect(placed.status, JSON.stringify(placed.body)).toBe(201);
    const holdId = placed.body.holdId;
    expect((await call('POST', '/legal-hold', { clientId: C, scopeKind: 'CASE', scopeRef: caseId, reason: 'Replay' }, { 'idempotency-key': 'hold-req-0001' })).body.replayed).toBe(true);

    // Maker cannot self-release
    expect((await call('POST', `/legal-hold/${holdId}/release`, { reason: 'Trying self release' })).status).toBe(409);

    // Second manager releases hold; second release refused
    as('rt-mgr2');
    const rel = await call('POST', `/legal-hold/${holdId}/release`, { reason: 'Synthetic matter formally closed' });
    expect(rel.status).toBe(200);
    expect(rel.body.status).toBe('RELEASED');
    expect((await call('POST', `/legal-hold/${holdId}/release`, { reason: 'Repeat' })).status).toBe(409);

    // Archive verification recorded immutably
    const av = await call('POST', '/archive/verify', {
      caseId,
      manifestSha256: 'a'.repeat(64),
      artifactCount: 4,
      result: 'VERIFIED',
    });
    expect(av.status).toBe(201);
    expect(av.body.result).toBe('VERIFIED');

    // Immutability triggers block DELETE / TRUNCATE
    await expect(db.pool.query('DELETE FROM public.taxguard_legal_holds WHERE tenant_id=$1', [T])).rejects.toThrow(/LEGAL_HOLD_IMMUTABLE/);
    await expect(db.pool.query('DELETE FROM public.taxguard_archive_verifications WHERE tenant_id=$1', [T])).rejects.toThrow(/ARCHIVE_VERIFICATION_IMMUTABLE/);
  });
});
