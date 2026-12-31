import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { createTaxEngineRouter } from '../server/routes/taxEngine.routes';
import { TaxEngineStore } from '../server/taxguard/taxEngine/taxEngineStore';
import { syntheticRuleSet, SYNTHETIC_SOURCE_ID } from '../server/taxguard/taxEngine/syntheticFixtures';

// HTTP -> /api/tax-engine plans -> TaxEngineStore -> proposal 20261231090000 (review only) on real PostgreSQL with every proposal
// applied: the server calculates each scenario with the rules of a stored calculation, and the independent reviewer decides.
// SYNTHETIC sources, rule sets and documents only: nothing here is tax law or advice.
const T = 'tenantCasePlans', C = 'plnClient', C2 = 'plnOther';
const roles: Record<string, string> = { 'pln-mgr': 'practice_manager', 'pln-prep': 'accountant', 'pln-rev': 'reviewer', 'pln-out': 'accountant' };
let db: TestDatabase; let caseId = '', engagementId = '', ruleSetId = '', runId = '';
let server: Server; let origin = ''; let user: any = null;
const as = (uid: string) => { user = { id: uid, role: roles[uid], tenantId: T, status: 'active' }; };
const call = (method: 'GET' | 'POST', path: string, body?: unknown) => fetch(origin + '/tax' + path, { method, headers: { 'content-type': 'application/json' },
  ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async r => ({ status: r.status, body: await r.json() as any }));
// Documents of the case's engagement and year; another client's document belongs to that client's own engagement.
const doc = (id: string, version: number, status: string, client = C) => db.pool.query(`INSERT INTO taxguard_documents(document_id, tenant_id, client_id,
    engagement_id, tax_year, case_id, version, hash, mime_type, status, quarantine_status, created_by)
  VALUES ($1, $2, $3, $4, 2025, $5, $6, repeat($7, 64), 'application/pdf', $8, 'CLEAN', 'pln-client')`,
  [id, T, client, client === C ? engagementId : 'pln-foreign-engagement', client === C ? caseId : null, version, String(version), status]);
const inputs = (value: string, ...evidenceIds: string[]) => [{ factPath: 'synthetic.income_a', value, evidenceIds }];
const calculate = (value: string, ...evidenceIds: string[]) => { as('pln-prep'); return call('POST', `/cases/${caseId}/runs`, { ruleSetId, inputs: inputs(value, ...evidenceIds) }); };

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic planning practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'pln-client', 'Synthetic Planning Client'),
      ('${T}', '${C2}', 'pln-other-client', 'Other Synthetic Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) SELECT '${T}', k, v, 'active' FROM (VALUES ${Object.entries(roles).map(([k, v]) => `('${k}','${v}')`).join(',')}) x(k, v);`);
  const practice = new PracticeStore(pgRpc(db.pool));
  engagementId = (await practice.createEngagement(T, C, 'pln-mgr', 'pln-engagement-1', { title: 'Synthetic 2025 return', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'pln-mgr', engagementId, 'active', 1);
  await practice.assign(T, C, 'pln-mgr', 'pln-assign-preparer', { engagementId, taxYear: 2025, role: 'preparer', userId: 'pln-prep', reason: 'Synthetic staffing' });
  await practice.assign(T, C, 'pln-mgr', 'pln-assign-reviewer', { engagementId, taxYear: 2025, role: 'reviewer', userId: 'pln-rev', reason: 'Synthetic staffing' });
  caseId = (await new CaseStore(pgRpc(db.pool)).create(T, C, 'pln-mgr', 'pln-case-key-1', { engagementId, taxYear: 2025, returnFamily: '1040' }) as any).caseId;
  const app = express();
  app.use('/tax', createTaxEngineRouter({ store: () => new TaxEngineStore(pgRpc(db.pool)), authenticate: (req: any, _res, next) => { req.user = user; next(); } }));
  server = createServer(app); await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  // An approved synthetic rule set, through the same maker-checker path as production.
  as('pln-prep');
  expect((await call('POST', '/sources', { sourceId: SYNTHETIC_SOURCE_ID, jurisdiction: 'state', jurisdictionCode: 'ZZ', authorityType: 'synthetic_test',
    title: 'Synthetic fixture source (not tax law)', issuer: 'Synthetic test issuer', citation: 'Synthetic fixture', taxYears: [2025] })).status).toBe(201);
  as('pln-rev'); await call('POST', `/sources/${SYNTHETIC_SOURCE_ID}/verify`, { documentSha256: 'a'.repeat(64) });
  as('pln-prep');
  ruleSetId = (await call('POST', '/rule-sets', { definition: syntheticRuleSet() })).body.ruleSetId;
  for (const [filingStatus, expected] of [[undefined, { synthetic_base: '4000.00', synthetic_amount: '290.00' }], ['synthetic_joint', { synthetic_base: '3000.00', synthetic_amount: '217.50' }]] as const)
    expect((await call('POST', `/rule-sets/${ruleSetId}/tests`, { name: 'Synthetic worked example ' + (filingStatus ?? 'single'), sourceId: SYNTHETIC_SOURCE_ID,
      citation: 'Synthetic fixture example', ...(filingStatus ? { filingStatus } : {}), inputs: inputs('5000.00', 'doc:rule-test-fixture'), expected })).status).toBe(201);
  expect((await call('POST', `/rule-sets/${ruleSetId}/run-tests`)).body.allPassed).toBe(true);
  expect((await call('POST', `/rule-sets/${ruleSetId}/submit`)).body.status).toBe('PENDING_REVIEW');
  as('pln-rev'); expect((await call('POST', `/rule-sets/${ruleSetId}/approve`)).body.status).toBe('APPROVED');
  // Evidence: one reviewed document. The stored calculation rests on it.
  await doc('pln-w2', 1, 'VERIFIED');
  const run = await calculate('5000.00', 'document:pln-w2'); expect(run.status, run.body?.code).toBe(201); runId = run.body.run_id;
}, 240_000);
const plan = (over: Record<string, unknown> = {}) => ({ title: 'Synthetic second income', question: 'What changes with a second synthetic income?', assessment: 'Synthetic assessment for the test only.',
  baselineRunId: runId, scenarios: [{ name: 'Second income', assumptions: 'A second synthetic income of 1,000.', changes: [{ factPath: 'synthetic.income_b', value: '1000.00' }] }], ...over });
const scenario = (changes: unknown, name = 'Changed') => ({ scenarios: [{ name, assumptions: 'Synthetic assumption text.', changes }] });
const write = (body: unknown, uid = 'pln-prep') => { as(uid); return call('POST', `/cases/${caseId}/plans`, body); };
const decide = (id: string, decision: string, note: string, uid = 'pln-rev') => { as(uid); return call('POST', `/plans/${id}/${decision}`, { note }); };
const count = async (table: string) => (await db.pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [T])).rows[0].n;
const waiting = async () => { as('pln-rev'); return (await call('GET', `/cases/${caseId}/review-queue`)).body.waiting.filter((x: any) => x.kind === 'PLAN'); };
let planId = '';
afterAll(async () => { server?.closeAllConnections(); await new Promise<void>(r => server ? server.close(() => r()) : r()); await db?.stop(); });

describe('tax planning of a case', () => {
  it('calculates each scenario on the server, keeps it apart from calculation runs and sends it for review', async () => {
    const runs = await count('taxguard_tax_calc_runs');
    // Results that the browser sends along are ignored.
    const made = await write({ ...plan(), baselineOutputs: { synthetic_amount: '0.00' }, scenarios: [{ ...plan().scenarios[0], outputs: { synthetic_base: '1.00', synthetic_amount: '1.00' } }] });
    expect(made.status, JSON.stringify(made.body)).toBe(201);
    planId = made.body.planId;
    expect(made.body).toMatchObject({ number: 1, status: 'SUBMITTED', preparedBy: 'pln-prep', baselineRunId: runId, baselineStatus: 'COMPUTED', synthetic: true, stale: [], returnUse: 'BLOCKED',
      baselineOutputs: { synthetic_base: '4000.00', synthetic_amount: '290.00' },
      scenarios: [{ changes: [{ factPath: 'synthetic.income_b', value: '1000.00', from: null }], outputs: { synthetic_base: '5000.00', synthetic_amount: '362.50' }, differences: { synthetic_base: '1000.00', synthetic_amount: '72.50' } }] });
    expect(await count('taxguard_tax_calc_runs')).toBe(runs);
    // The same request again gives the same plan, also when both arrive at once.
    const again = await Promise.all([write(plan()), write(plan())]);
    expect(again.map(r => r.body.planId)).toEqual([planId, planId]);
    expect(await count('taxguard_case_plans')).toBe(1);
    expect(await waiting()).toMatchObject([{ id: planId, preparedBy: 'pln-prep', canDecide: true }]);
  });

  it('refuses what is no plan of this case, and stores nothing', async () => {
    const change = [{ factPath: 'synthetic.income_b', value: '1000.00' }];
    const cases: Array<[string, unknown, number, string]> = [
      ['another calculation', plan({ baselineRunId: '00000000-0000-4000-8000-000000000000' }), 404, 'PLAN_BASELINE_NOT_FOUND'],
      ['no scenario', plan({ scenarios: [] }), 400, 'PLAN_INPUT_INVALID'],
      ['no change', plan(scenario([])), 400, 'PLAN_INPUT_INVALID'],
      ['the stored amount', plan(scenario([{ factPath: 'synthetic.income_a', value: '5000' }])), 400, 'PLAN_NOTHING_CHANGED'],
      ['the same fact twice', plan(scenario([...change, ...change])), 422, 'TAX_ENGINE_INPUT_INVALID'],
      ['an unknown fact', plan(scenario([{ factPath: 'synthetic.other', value: '1.00' }])), 422, 'TAX_ENGINE_INPUT_INVALID'],
      ['a short title', plan({ title: 'x' }), 400, 'PLAN_INPUT_INVALID'],
      ['two equal names', plan({ scenarios: [scenario(change, 'Same').scenarios[0], scenario(change, 'same').scenarios[0]] }), 400, 'PLAN_INPUT_INVALID'],
    ];
    for (const [name, body, status, code] of cases) expect(await write(body), name).toMatchObject({ status, body: { code } });
    expect(await count('taxguard_case_plans')).toBe(1);
  });

  it('lets only the live preparer write, only the live reviewer decide, and hides it from everyone else', async () => {
    for (const uid of ['pln-rev', 'pln-mgr']) expect((await write(plan(), uid)).body.code, uid).toBe('PLAN_PREPARER_REQUIRED');
    expect((await write(plan(), 'pln-out')).status).toBe(404);
    as('pln-out'); expect((await call('GET', `/cases/${caseId}/plans`)).status).toBe(404);
    expect(await decide(planId, 'approve', '', 'pln-out')).toMatchObject({ status: 404, body: { code: 'PLAN_NOT_FOUND' } });
    for (const uid of ['pln-prep', 'pln-mgr']) expect((await decide(planId, 'approve', '', uid)).body.code, uid).toBe('PLAN_REVIEWER_REQUIRED');
    expect((await decide('not-a-plan', 'approve', '')).status).toBe(404);
    as('pln-mgr'); expect((await call('GET', `/cases/${caseId}/plans`)).body.items).toHaveLength(1);
    // Neither the browser roles nor the server role reach the table itself.
    const grants = await db.pool.query(`SELECT r, has_table_privilege(r, 'public.taxguard_case_plans', 'SELECT, INSERT, UPDATE, DELETE') AS can FROM unnest(ARRAY['anon','authenticated','service_role']) r`);
    expect(grants.rows.every(g => g.can === false)).toBe(true);
  });

  it('approves only on an approved calculation, once, and never changes what was written', async () => {
    expect((await decide(planId, 'approve', '')).body.code).toBe('PLAN_BASELINE_NOT_APPROVED');
    expect((await decide(planId, 'return', 'short')).body.code).toBe('PLAN_INPUT_INVALID');
    as('pln-rev'); expect((await call('POST', `/runs/${runId}/approve`, { note: 'Synthetic inputs traced to evidence' })).body.status).toBe('REVIEW_APPROVED');
    expect((await decide(planId, 'approve', '')).body).toMatchObject({ status: 'APPROVED', reviewedBy: 'pln-rev', baselineStatus: 'REVIEW_APPROVED' });
    expect((await decide(planId, 'approve', '')).status).toBe(200);
    expect((await decide(planId, 'return', 'Changed my mind afterwards')).body.code).toBe('PLAN_ALREADY_DECIDED');
    as('pln-prep'); expect((await call('POST', `/plans/${planId}/withdraw`)).body.code).toBe('PLAN_ALREADY_DECIDED');
    for (const sql of [`UPDATE taxguard_case_plans SET assessment = 'Something else entirely'`, `UPDATE taxguard_case_plans SET status = 'SUBMITTED', reviewed_by = NULL, reviewed_at = NULL`, 'DELETE FROM taxguard_case_plans', 'TRUNCATE taxguard_case_plans'])
      await expect(db.pool.query(sql), sql).rejects.toThrow('PLAN_IMMUTABLE');
    expect(await waiting()).toEqual([]);
    const audit = (await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_audit_log WHERE tenant_id = $1 AND action = 'PLAN_APPROVED'`, [T])).rows[0].n;
    expect(audit).toBe(1);
  });

  it('can be returned or withdrawn, and only one of two decisions made at once counts', async () => {
    const second = (await write(plan({ title: 'Synthetic lower income', ...scenario([{ factPath: 'synthetic.income_a', value: '500.00' }]) }))).body;
    expect(second).toMatchObject({ number: 2, scenarios: [{ outputs: { synthetic_base: '0', synthetic_amount: '0.00' }, differences: { synthetic_base: '-4000.00', synthetic_amount: '-290.00' }, changes: [{ from: '5000.00' }] }] });
    const both = await Promise.all([decide(second.planId, 'approve', ''), decide(second.planId, 'return', 'Explain the lower income')]);
    expect(both.map(r => r.status).sort()).toEqual([200, 409]);
    const third = (await write(plan({ title: 'Synthetic third idea' }))).body;
    as('pln-prep'); expect((await call('POST', `/plans/${third.planId}/withdraw`)).body).toMatchObject({ number: 3, status: 'WITHDRAWN', reviewedBy: null });
    expect((await decide(third.planId, 'approve', '')).body.code).toBe('PLAN_ALREADY_DECIDED');
  });

  it('is part of the sealed case file once it was decided', async () => {
    const sealed = (await db.pool.query(`SELECT taxguard_case_file_contents($1, $2, $3) AS f`, [T, C, caseId])).rows[0].f.filter((x: any) => x.kind === 'CASE_PLAN');
    // The first plan was approved and the second was decided; the withdrawn one was never decided.
    expect(sealed.map((x: any) => x.version).sort()).toEqual([1, 2]);
    expect(sealed.find((x: any) => x.version === 1)).toMatchObject({ id: planId, sha256: expect.stringMatching(/^[0-9a-f]{64}$/) });
  });

  it('seals the stored ledger reports of the client and year with the case, and of no other client or year', async () => {
    const save = (client: string, year: number, key: string) => db.pool.query(`SELECT taxguard_ledger_report_save($1, $2, 'pln-admin', $3, NULL, NULL, $4) AS r`, [T, client, year, key]).then(r => r.rows[0].r);
    await db.pool.query(`INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ($1, 'pln-admin', 'admin', 'active')`, [T]);
    const mine = await save(C, 2025, 'pln-report-key-1'); await save(C, 2024, 'pln-report-key-2'); await save(C2, 2025, 'pln-report-key-3');
    const sealed = (await db.pool.query(`SELECT taxguard_case_file_contents($1, $2, $3) AS f`, [T, C, caseId])).rows[0].f.filter((x: any) => x.kind === 'LEDGER_REPORT');
    expect(sealed).toEqual([{ kind: 'LEDGER_REPORT', id: mine.reportId, version: 1, sha256: mine.checksum }]);
  });

  it('says that a plan is out of date when its evidence is replaced, and refuses to approve it', async () => {
    const open = (await write(plan({ title: 'Synthetic late idea' }))).body;
    await doc('pln-w2', 2, 'PENDING_REVIEW');
    as('pln-rev'); const items = (await call('GET', `/cases/${caseId}/plans`)).body.items;
    expect(items.find((p: any) => p.planId === open.planId).stale).toEqual(['EVIDENCE_CHANGED']);
    expect(items.find((p: any) => p.planId === planId)).toMatchObject({ status: 'APPROVED', stale: ['EVIDENCE_CHANGED'] });
    expect(await decide(open.planId, 'approve', '')).toMatchObject({ status: 409, body: { code: 'PLAN_STALE', detail: 'EVIDENCE_CHANGED' } });
    expect((await write(plan({ title: 'Synthetic idea on old evidence' }))).body.code).toBe('TAX_CALC_EVIDENCE_UNRESOLVED');
    expect((await decide(open.planId, 'return', 'The document was replaced')).body.status).toBe('RETURNED');
  });

  it('ends access with the assignment', async () => {
    await db.pool.query(`UPDATE taxguard_members SET status = 'suspended' WHERE tenant_id = $1 AND uid = 'pln-rev'`, [T]);
    as('pln-rev'); expect((await call('GET', `/cases/${caseId}/plans`)).status).toBeGreaterThanOrEqual(403);
  });
});
