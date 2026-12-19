import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { createClientPortalRouter } from '../server/routes/client-portal.routes';
import { DurableLiveWorkflowRepository } from '../server/taxguard/durableLiveWorkflow.repository';

// Master Recovery 23.3.1 phase 02/08: the client portal's durable workflow read (GET /api/client-portal/me/workflow)
// on real PostgreSQL with every migration and proposal applied, through the real client-portal router. The prior
// records are created by the real PracticeStore and CaseStore. SYNTHETIC tenants, people and engagements only.
const T = 'tenantPortalWf', T2 = 'tenantPortalWfOther', C = 'pwClient', C2 = 'pwClient2';
const ROLES: Record<string, string> = { 'pw-mgr': 'practice_manager', 'pw-prep': 'accountant', 'pw-rev': 'reviewer' };
let db: TestDatabase; let server: Server; let origin = ''; let user: any; let caseId = ''; let engagementId = '';
const asClient = (uid: string, clientId: string, tenantId = T) => { user = { id: uid, role: 'client', tenantId, clientId, status: 'active' }; };
const get = (taxYear: string | number) => fetch(`${origin}/portal/me/workflow?taxYear=${taxYear}`).then(async r => ({ status: r.status, body: await r.json() as any }));
const count = async (sql: string, v: unknown[] = []) => (await db.pool.query(`SELECT count(*)::int AS n FROM ${sql}`, v)).rows[0].n as number;

async function listen(pool = db.pool) {
  const app = express();
  app.use('/portal', createClientPortalRouter({ client: () => pgRpc(pool) as any, authenticate: (req: any, _res: any, next: any) => { req.user = user; next(); } }));
  const s = createServer(app); await new Promise<void>(r => s.listen(0, '127.0.0.1', r));
  return { s, origin: 'http://127.0.0.1:' + (s.address() as AddressInfo).port };
}
const close = (s: Server) => { s.closeAllConnections(); return new Promise<void>(r => s.close(() => r())); };

beforeAll(async () => {
  db = await startDatabase({ durable: true });
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic portal practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'pw-client', 'Synthetic Portal Client'),
      ('${T}', '${C2}', 'pw-client2', 'Other Synthetic Client'), ('${T2}', '${C}', 'pw-foreign', 'Same id, other tenant');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ${Object.entries(ROLES).map(([u, r]) => `('${T}', '${u}', '${r}', 'active', NULL)`).join(', ')},
      ('${T}', 'pw-client', 'client', 'active', '${C}'), ('${T}', 'pw-client2', 'client', 'active', '${C2}'), ('${T2}', 'pw-foreign', 'client', 'active', '${C}');`);
  const practice = new PracticeStore(pgRpc(db.pool));
  engagementId = (await practice.createEngagement(T, C, 'pw-mgr', 'pw-engagement-1', { title: 'Synthetic 2025 return', type: 'tax_preparation', taxYears: [2025, 2026] })).engagementId;
  await practice.setEngagementStatus(T, C, 'pw-mgr', engagementId, 'active', 1);
  for (const [role, userId] of [['preparer', 'pw-prep'], ['reviewer', 'pw-rev']])
    await practice.assign(T, C, 'pw-mgr', `pw-assign-${role}`, { engagementId, taxYear: 2025, role, userId, reason: 'Synthetic staffing' });
  ({ s: server, origin } = await listen());
}, 240_000);
afterAll(async () => { if (server) await close(server); await db?.stop(); });

describe('durable client portal workflow (23.3.1)', () => {
  it('reports a year without an engagement and an engagement year the practice has not opened, creating nothing', async () => {
    asClient('pw-client', C);
    expect(await get(2024)).toEqual({ status: 200, body: { state: 'NO_ENGAGEMENT_FOR_YEAR', clientId: C, taxYear: 2024, availableTaxYears: [2026, 2025] } });
    expect(await get(2025)).toEqual({ status: 200, body: { state: 'AWAITING_PRACTICE_INITIALIZATION', clientId: C, taxYear: 2025, engagementId, engagementStatus: 'active' } });
    expect(await count('taxguard_cases WHERE tenant_id = $1', [T])).toBe(0);
    expect(await count('taxguard_stage_states WHERE tenant_id = $1', [T])).toBe(0);
  });

  it('returns the canonical case with only its active stage open once the practice opens it', async () => {
    caseId = ((await new CaseStore(pgRpc(db.pool)).create(T, C, 'pw-mgr', 'pw-case-key-1', { engagementId, taxYear: 2025, returnFamily: '1040' })) as any).caseId;
    asClient('pw-client', C);
    const r = await get(2025);
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ state: 'ACTIVE', clientId: C, taxYear: 2025, engagementId, caseStatus: 'ACTIVE', activeStage: 1, eligibleStage: 1, completedStages: [] });
    expect(r.body.stages[0]).toEqual({ stage: 1, status: 'IN_PROGRESS', completedAt: null });
    expect(r.body.stages.slice(1).every((s: any) => s.status === 'LOCKED')).toBe(true);
    expect(r.body.stages.map((s: any) => s.stage)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(JSON.stringify(r.body)).not.toMatch(/pw-prep|pw-rev|preparer|reviewer/);
  });

  it('keeps the case after a refresh, a new connection pool and a new server (restart persistence)', async () => {
    asClient('pw-client', C);
    const first = (await get(2025)).body;
    // A real PostgreSQL restart and a new application server: nothing lives in process memory.
    await close(server);
    await db.restart();
    ({ s: server, origin } = await listen());
    expect((await get(2025)).body).toEqual(first);
  });

  // The database answers a foreign client or tenant as not found, never revealing that the record exists.
  it('never lets one client read another client or tenant, nor staff use the client route', async () => {
    asClient('pw-client2', C); expect(await get(2025)).toEqual({ status: 404, body: { code: 'WORKFLOW_NOT_FOUND' } });
    asClient('pw-client', C2); expect(await get(2025)).toEqual({ status: 404, body: { code: 'WORKFLOW_NOT_FOUND' } });
    asClient('pw-foreign', C, T2); expect((await get(2025)).body).toMatchObject({ state: 'NO_ENGAGEMENT_FOR_YEAR', availableTaxYears: [] });
    asClient('pw-client', C, T2); expect(await get(2025)).toEqual({ status: 403, body: { code: 'WORKFLOW_ACCESS_DENIED' } }); // not a member there
    user = { id: 'pw-mgr', role: 'practice_manager', tenantId: T, clientId: C, status: 'active' };
    expect((await get(2025))).toEqual({ status: 403, body: { code: 'WORKFLOW_ACCESS_DENIED' } });
    user = { id: 'pw-client', role: 'client', tenantId: T, clientId: C, status: 'suspended' };
    expect((await get(2025)).status).toBe(403);
    asClient('pw-client', C); expect((await get('20x5')).body).toEqual({ code: 'WORKFLOW_INPUT_INVALID' });
  });

  it('answers concurrent reads identically and records nothing', async () => {
    asClient('pw-client', C);
    const auditBefore = await count('taxguard_audit_log WHERE tenant_id = $1', [T]);
    const all = await Promise.all(Array.from({ length: 8 }, () => get(2025)));
    expect(new Set(all.map(a => JSON.stringify(a)))).toEqual(new Set([JSON.stringify(all[0])]));
    expect(await count('taxguard_audit_log WHERE tenant_id = $1', [T])).toBe(auditBefore);
    expect(await count('taxguard_cases WHERE tenant_id = $1', [T])).toBe(1);
  });

  it('fails closed with 503 when the canonical functions are not available, and refuses client stage completion', async () => {
    const missing = { rpc: async () => ({ data: null, error: { code: 'PGRST202', message: 'Could not find the function' } }) };
    await expect(new DurableLiveWorkflowRepository(missing).getWorkflow({ tenantId: T, clientId: C, actorUid: 'pw-client', taxYear: 2025 }))
      .rejects.toMatchObject({ code: 'WORKFLOW_STORE_UNAVAILABLE', status: 503 });
    await expect(new DurableLiveWorkflowRepository(pgRpc(db.pool) as any).completeStage()).rejects.toMatchObject({ code: 'STAGE_ADVANCE_REQUIRES_PRACTICE', status: 403 });
    for (const role of ['anon', 'authenticated'])
      for (const fn of ['taxguard_portal_engagements(text,text,text)', 'taxguard_portal_case_stages(text,text,text,text,integer)'])
        expect((await db.pool.query(`SELECT has_function_privilege($1, 'public.${fn}', 'EXECUTE') AS ok`, [role])).rows[0].ok, `${role} ${fn}`).toBe(false);
  });
});
