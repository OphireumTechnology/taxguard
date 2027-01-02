import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { createCaseResolutionsDurableRouter } from '../server/routes/case-resolutions-durable.routes';
import { planCutover } from '../server/routeCutover';

const T = 'tenantRes61', C = 'RES1001';
const roles: Record<string, string> = { 'rs-mgr': 'practice_manager', 'rs-prep': 'accountant', 'rs-rev': 'reviewer', 'rs-out': 'accountant' };
let db: TestDatabase; let server: Server; let origin = ''; let caseId = ''; let engId = ''; let user: any = null;
const as = (uid: string) => { user = { id: uid, role: roles[uid], tenantId: T, status: 'active' }; };
const call = (method: 'GET' | 'POST', path: string, body?: unknown, headers?: Record<string, string>) =>
  fetch(origin + '/rs' + path, { method, headers: { 'content-type': 'application/json', ...(headers ?? {}) },
    ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async r => ({ status: r.status, body: (await r.json()) as any }));

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic RES');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'rs-client', 'Synthetic RES Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) SELECT '${T}', k, v, 'active' FROM (VALUES ${Object.entries(roles).map(([k, v]) => `('${k}','${v}')`).join(',')}) x(k, v);`);
  const practice = new PracticeStore(pgRpc(db.pool));
  engId = (await practice.createEngagement(T, C, 'rs-mgr', 'rs-eng-1', { title: 'Synthetic 2025', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'rs-mgr', engId, 'active', 1);
  await practice.assign(T, C, 'rs-mgr', 'rs-assign-p', { engagementId: engId, taxYear: 2025, role: 'preparer', userId: 'rs-prep', reason: 'Synthetic' });
  await practice.assign(T, C, 'rs-mgr', 'rs-assign-r', { engagementId: engId, taxYear: 2025, role: 'reviewer', userId: 'rs-rev', reason: 'Synthetic' });
  caseId = (await new CaseStore(pgRpc(db.pool)).create(T, C, 'rs-mgr', 'rs-case-1', { engagementId: engId, taxYear: 2025, returnFamily: '1040' }) as any).caseId;
  await db.pool.query(`INSERT INTO taxguard_documents(document_id, tenant_id, client_id, engagement_id, tax_year, case_id, version, hash, mime_type, status, quarantine_status, created_by)
    VALUES ('doc-1', $1, $2, $3, 2025, $4, 1, repeat('1',64), 'application/pdf', 'VERIFIED', 'CLEAN', 'rs-client'),
           ('doc-pending', $1, $2, $3, 2025, $4, 1, repeat('2',64), 'application/pdf', 'PENDING', 'PENDING', 'rs-client'),
           ('doc-stale', $1, $2, $3, 2025, $4, 1, repeat('3',64), 'application/pdf', 'VERIFIED', 'CLEAN', 'rs-client')`, [T, C, engId, caseId]);
  const app = express(); app.use(express.json());
  app.use('/rs', createCaseResolutionsDurableRouter({ client: () => pgRpc(db.pool), authenticate: (req: any, _res, next) => { req.user = user; next(); } }));
  server = createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
}, 240_000);
afterAll(async () => { server?.closeAllConnections(); await new Promise<void>(r => (server ? server.close(() => r()) : r())); await db?.stop(); });

describe('durable Stage 14 resolution cases (proposal 20270101130000)', () => {
  it('exercises all 4 RPCs with case isolation, idempotency, maker-checker, immutability, and cutover gating', async () => {
    expect(planCutover('case-resolutions').eligible).toEqual([]);
    expect(planCutover('case-resolutions', ['20261012260000', '20261018090000', '20270101130000']).eligible.map(r => r.key)).toEqual(['case-resolutions']);
    as('rs-out');
    expect((await call('GET', `/cases/${caseId}/resolutions`)).status).toBe(404);
    as('rs-prep');
    const cr = await call('POST', `/cases/${caseId}/resolutions`, { kind: 'IRS_NOTICE', summary: 'Synthetic CP2000 resolution', evidenceIds: ['doc-1'] }, { 'idempotency-key': 'rs-key-0001' });
    expect(cr.status, JSON.stringify(cr.body)).toBe(201);
    const id = cr.body.resolution.resolutionId;
    expect(cr.body.resolution.evidenceVersions).toEqual({ 'doc-1': { version: 1, sha256: '1'.repeat(64) } });
    expect((await call('POST', `/cases/${caseId}/resolutions`, { kind: 'IRS_NOTICE', summary: 'Synthetic CP2000 resolution', evidenceIds: ['doc-1'] }, { 'idempotency-key': 'rs-key-0001' })).body.replayed).toBe(true);
    expect((await call('POST', `/cases/${caseId}/resolutions`, { kind: 'OTHER', summary: 'Tampered summary', evidenceIds: [] }, { 'idempotency-key': 'rs-key-0001' })).status).toBe(409);
    const list = await call('GET', `/cases/${caseId}/resolutions`);
    expect(list.status).toBe(200);
    expect(list.body).toEqual([expect.objectContaining({ resolutionId: id, status: 'OPEN' })]);
    expect((await call('POST', `/cases/${caseId}/resolutions/${id}/resolve`, { disposition: 'RESOLVED' })).status).toBe(409);
    as('rs-rev');
    expect((await call('GET', `/cases/${caseId}/resolutions/${id}`)).status).toBe(200);
    const dec = await call('POST', `/cases/${caseId}/resolutions/${id}/resolve`, { disposition: 'RESOLVED', note: 'Verified' });
    expect(dec.status).toBe(200);
    expect(dec.body.resolution.status).toBe('RESOLVED');
    expect((await call('POST', `/cases/${caseId}/resolutions/${id}/resolve`, { disposition: 'REJECTED' })).status).toBe(409);
    await expect(db.pool.query('DELETE FROM public.taxguard_case_resolutions WHERE tenant_id=$1', [T])).rejects.toThrow(/CASE_RESOLUTION_IMMUTABLE/);
  });
  it('rejects malformed, nonexistent and quarantined evidence and serializes identical key submissions', async () => {
    as('rs-prep');
    const path = `/cases/${caseId}/resolutions`;
    for (const evidenceIds of [null, ['doc-1', 'doc-1'], [123], 'doc-1']) {
      expect((await call('POST', path, { kind: 'OTHER', summary: 'Synthetic evidence input', evidenceIds }, { 'idempotency-key': 'rs-invalid-1' })).status).toBe(400);
    }
    for (const evidenceIds of [['doc-missing'], ['doc-pending']]) {
      const denied = await call('POST', path, { kind: 'OTHER', summary: 'Synthetic evidence input', evidenceIds }, { 'idempotency-key': 'rs-invalid-2' });
      expect(denied.status).toBe(422); expect(denied.body.code).toBe('CASE_RESOLUTION_EVIDENCE_UNAVAILABLE');
    }
    const outcomes = await Promise.all(Array.from({length: 5}, () => call('POST', path,
      { kind: 'OTHER', summary: 'Concurrent synthetic request', evidenceIds: ['doc-1'] }, { 'idempotency-key': 'rs-race-key-1' })));
    expect(outcomes.every(r => r.status === 201)).toBe(true);
    expect(new Set(outcomes.map(r => r.body.resolution.resolutionId)).size).toBe(1);
    expect(outcomes.filter(r => !r.body.replayed)).toHaveLength(1);
  });
  it('refuses a preparer decision, a missing evidence decision, and superseded evidence', async () => {
    const path = `/cases/${caseId}/resolutions`;
    as('rs-rev');
    const a = await call('POST', path, {kind:'OTHER',summary:'Reviewer-created synthetic item',evidenceIds:['doc-1']}, {'idempotency-key':'rs-role-key-1'});
    expect(a.status).toBe(201);
    as('rs-prep');
    expect((await call('POST', path + '/' + a.body.resolution.resolutionId + '/resolve', {disposition:'RESOLVED'})).body.code).toBe('CASE_RESOLUTION_REVIEWER_REQUIRED');
    const empty = await call('POST', path, {kind:'OTHER',summary:'Evidence not yet available'}, {'idempotency-key':'rs-empty-key-1'});
    const stale = await call('POST', path, {kind:'OTHER',summary:'Synthetic versioned evidence',evidenceIds:['doc-stale']}, {'idempotency-key':'rs-stale-key-1'});
    expect(empty.status).toBe(201); expect(stale.status).toBe(201);
    await db.pool.query(`INSERT INTO taxguard_documents(document_id,tenant_id,client_id,engagement_id,tax_year,case_id,version,hash,mime_type,status,quarantine_status,created_by)
      VALUES ('doc-stale',$1,$2,$3,2025,$4,2,repeat('4',64),'application/pdf','VERIFIED','CLEAN','rs-client')`, [T,C,engId,caseId]);
    as('rs-rev');
    expect((await call('POST', path + '/' + empty.body.resolution.resolutionId + '/resolve', {disposition:'RESOLVED'})).body.code).toBe('CASE_RESOLUTION_EVIDENCE_REQUIRED');
    expect((await call('POST', path + '/' + stale.body.resolution.resolutionId + '/resolve', {disposition:'RESOLVED'})).body.code).toBe('CASE_RESOLUTION_EVIDENCE_STALE');
  });
});
