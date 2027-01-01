import express from 'express';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it, onTestFinished } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { CaseFollowUpStore, type ExceptionInput } from '../server/taxguard/practice/caseFollowUpStore';
import { createCasesRouter } from '../server/routes/cases.routes';
import { TaxEngineStore } from '../server/taxguard/taxEngine/taxEngineStore';
import { PgGovernanceDatabase } from '../server/ai/governance/SqlGovernanceStore';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';

// Proposal 20270101120000: open points of a case. That they stop a return is tested where returns are tested
// (taxReturnPreparation, taxReturnFinalAuthorization, taxReturnSignaturePackage). Synthetic data only.
const T = 'tenantPoints', T2 = 'tenantPointsOther', C = 'exClient', N = 8;
let db: TestDatabase, connections: pg.Client[] = [], points: CaseFollowUpStore, practice: PracticeStore, cases: CaseStore;
const caseOf: Record<string, string> = {}; let engagement = '';
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.code ?? String(e));
const point = (over: Partial<ExceptionInput> = {}): ExceptionInput => ({ kind: 'MISSING_INFORMATION', summary: 'Synthetic receipt is missing', ...over });
const audit = async (action: string, id: string) => (await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_audit_log WHERE action = $1 AND metadata::text LIKE '%' || $2 || '%'`, [action, id])).rows[0].n;
const move = (who: string, id: string, action: string, version: number, note = 'Synthetic note for the record') => points.moveException(T, caseOf.one, who, id, { action, version, note });
const list = () => points.listExceptions(T, caseOf.one, 'ex-rev');
const fresh = async (key: string, over: Partial<ExceptionInput> = {}) => (await points.openException(T, caseOf.one, 'ex-prep', key, point(over))).exceptionId;

async function openCase(tenant: string, label: string, taxYear: number) {
  engagement = (await practice.createEngagement(tenant, C, 'ex-mgr', 'ex-engagement-' + label, { title: 'Synthetic return ' + label, type: 'tax_preparation', taxYears: [taxYear] })).engagementId;
  await practice.setEngagementStatus(tenant, C, 'ex-mgr', engagement, 'active', 1);
  for (const [role, userId] of [['preparer', 'ex-prep'], ['reviewer', 'ex-rev']])
    await practice.assign(tenant, C, 'ex-mgr', `ex-assign-${label}-${role}`, { engagementId: engagement, taxYear, role, userId, reason: 'Initial staffing' });
  caseOf[label] = (await cases.create(tenant, C, 'ex-mgr', 'ex-case-' + label, { engagementId: engagement, taxYear, returnFamily: '1040' })).caseId;
}
beforeAll(async () => {
  db = await startDatabase(); connections = await Promise.all(Array.from({ length: N }, () => db.connect()));
  const members = (t: string) => ['practice_manager ex-mgr', 'accountant ex-prep', 'reviewer ex-rev', 'accountant ex-out'].map(m => { const [role, uid] = m.split(' '); return `('${t}', '${uid}', '${role}', 'active')`; }).join(',');
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'ex-c1', 'Synthetic Client'), ('${T2}', '${C}', 'ex-c2', 'Foreign Synthetic Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ${members(T)}, ${members(T2)}`);
  const rpc = pgRpc(db.pool); practice = new PracticeStore(rpc); cases = new CaseStore(rpc); points = new CaseFollowUpStore(rpc);
  await openCase(T2, 'foreign', 2024); await openCase(T, 'two', 2023); await openCase(T, 'http', 2022); await openCase(T, 'one', 2024);
}, 240_000);
afterAll(async () => { await Promise.all(connections.map(c => c.end())); await db?.stop(); });

describe('open points of a case', () => {
  it('a point is stored once, also when it is sent again or several times at the same moment', async () => {
    const answers = await Promise.all(connections.map(c => new CaseFollowUpStore(pgRpc(c)).openException(T, caseOf.one, 'ex-prep', 'ex-point-key-1', point())));
    expect(new Set(answers.map(a => a.exceptionId)).size).toBe(1); expect(answers.filter(a => a.created)).toHaveLength(1);
    expect(await audit('CASE_EXCEPTION_OPENED', answers[0].exceptionId)).toBe(1);
    for (const other of [{ summary: 'Another synthetic text' }, { kind: 'OTHER' }, { documentId: 'ex-doc' }]) expect(await code(points.openException(T, caseOf.one, 'ex-prep', 'ex-point-key-1', point(other)))).toBe('CASE_EXCEPTION_CONFLICT');
  });
  it.each([['an unknown kind', { kind: 'URGENT' }], ['no kind', { kind: undefined as any }], ['a short text', { summary: 'abc' }], ['no text', { summary: undefined as any }], ['a taxpayer number', { summary: 'Synthetic number 123-45-6789 here' }]])('refuses %s', async (_name, over) => {
    expect(await code(points.openException(T, caseOf.one, 'ex-prep', 'ex-point-bad-1', point(over)))).toBe('CASE_EXCEPTION_INPUT_INVALID');
  });
  it('names only a clean document of the same case, with its version', async () => {
    await db.pool.query(`INSERT INTO taxguard_documents(document_id, tenant_id, client_id, engagement_id, tax_year, case_id, version, hash, mime_type, status, quarantine_status, created_by)
      VALUES ('ex-doc', $1, $2, $3, 2024, $4, 1, repeat('1', 64), 'application/pdf', 'VERIFIED', 'CLEAN', 'ex-c1'), ('ex-scan', $1, $2, $3, 2024, $4, 1, repeat('2', 64), 'application/pdf', 'PENDING', 'PENDING', 'ex-c1')`, [T, C, engagement, caseOf.one]);
    for (const documentId of ['ex-scan', 'ex-nothing']) expect(await code(points.openException(T, caseOf.one, 'ex-prep', 'ex-point-doc-' + documentId, point({ documentId })))).toBe('CASE_EXCEPTION_DOCUMENT_UNAVAILABLE');
    expect(await code(points.openException(T, caseOf.two, 'ex-prep', 'ex-point-doc-two', point({ documentId: 'ex-doc' })))).toBe('CASE_EXCEPTION_DOCUMENT_UNAVAILABLE');
    const id = await fresh('ex-point-doc-ok', { documentId: 'ex-doc' });
    expect((await list()).find(x => x.exceptionId === id)).toMatchObject({ documentId: 'ex-doc', documentVersion: 1, status: 'OPEN', canClose: false });
  });
  it('people outside the case, another practice and another case neither see nor change it', async () => {
    const id = await fresh('ex-point-private');
    for (const act of [() => points.listExceptions(T, caseOf.one, 'ex-out'), () => points.openException(T, caseOf.one, 'ex-out', 'ex-point-out-1', point()), () => points.listExceptions(T2, caseOf.one, 'ex-mgr'), () => move('ex-out', id, 'answer', 1)]) expect(await code(act())).toBe('CASE_NOT_FOUND');
    expect(await code(points.moveException(T, caseOf.two, 'ex-prep', id, { action: 'answer', version: 1, note: 'Synthetic note' }))).toBe('CASE_EXCEPTION_NOT_FOUND');
  });
  it('is closed by the reviewer or a manager who did not write the answer; an answer can be sent back and every text stays', async () => {
    const id = await fresh('ex-point-steps');
    expect(await code(move('ex-rev', id, 'close', 1))).toBe('CASE_EXCEPTION_STATUS_INVALID'); expect(await code(move('ex-prep', id, 'answer', 1, 'no'))).toBe('CASE_EXCEPTION_INPUT_INVALID');
    expect(await code(move('ex-prep', id, 'delete', 1))).toBe('CASE_EXCEPTION_INPUT_INVALID'); expect(await code(move('ex-prep', id, 'answer', 9))).toBe('CASE_EXCEPTION_VERSION_CONFLICT');
    await move('ex-rev', id, 'answer', 1, 'Answer of the reviewer');
    expect(await code(move('ex-rev', id, 'close', 2))).toBe('CASE_EXCEPTION_REVIEWER_REQUIRED'); expect(await code(move('ex-prep', id, 'return', 2))).toBe('CASE_EXCEPTION_REVIEWER_REQUIRED');
    await move('ex-mgr', id, 'return', 2, 'Please name the source'); await move('ex-prep', id, 'answer', 3, 'The source is named');
    expect((await list()).find(x => x.exceptionId === id)).toMatchObject({ status: 'ANSWERED', canClose: true, version: 4 });
    expect((await points.listExceptions(T, caseOf.one, 'ex-prep')).find(x => x.exceptionId === id)?.canClose).toBe(false);
    await move('ex-rev', id, 'close', 4, 'Checked with the source');
    expect((await list()).find(x => x.exceptionId === id)).toMatchObject({ status: 'CLOSED', canClose: false, history: [{ action: 'ANSWERED', note: 'Answer of the reviewer', by: 'ex-rev' }, { action: 'RETURNED', by: 'ex-mgr' }, { action: 'ANSWERED', by: 'ex-prep' }, { action: 'CLOSED', by: 'ex-rev' }] });
    expect(await code(move('ex-rev', id, 'return', 5))).toBe('CASE_EXCEPTION_STATUS_INVALID'); expect(await audit('CASE_EXCEPTION_MOVED', id)).toBe(4);
  });
  it('of several answers at the same moment one is stored', async () => {
    const id = await fresh('ex-point-race');
    const results = await Promise.all(connections.map((c, n) => code(new CaseFollowUpStore(pgRpc(c)).moveException(T, caseOf.one, 'ex-prep', id, { action: 'answer', version: 1, note: 'Synthetic answer ' + n }))));
    expect(results.filter(r => r === 'OK')).toHaveLength(1); expect(results.filter(r => r === 'CASE_EXCEPTION_VERSION_CONFLICT')).toHaveLength(N - 1);
  });
  it('an answered point is in the review list, and its writer cannot decide on it', async () => {
    const id = await fresh('ex-point-queue', { summary: 'Synthetic point for the list' }), engine = new TaxEngineStore(pgRpc(db.pool)), entry = async (who: string) => ((await engine.caseReviewQueue(T, who, caseOf.one)) as any).waiting.find((w: any) => w.id === id);
    expect(await entry('ex-rev')).toBeUndefined(); await move('ex-prep', id, 'answer', 1);
    expect(await entry('ex-rev')).toMatchObject({ kind: 'EXCEPTION', title: 'Answered: Synthetic point for the list', preparedBy: 'ex-prep', canDecide: true }); expect(await entry('ex-prep')).toMatchObject({ canDecide: false });
    await move('ex-rev', id, 'close', 2); expect(await entry('ex-rev')).toBeUndefined();
  });
  it('a reviewer whose assignment ended can no longer close, and a closed case takes no new points', async () => {
    const id = (await points.openException(T, caseOf.two, 'ex-prep', 'ex-point-ended', point())).exceptionId, step = (who: string, action: string, version: number) => code(points.moveException(T, caseOf.two, who, id, { action, version, note: 'Synthetic note' }));
    expect(await step('ex-prep', 'answer', 1)).toBe('OK');
    await db.pool.query(`UPDATE taxguard_staff_assignments SET status = 'REVOKED' WHERE tenant_id = $1 AND tax_year = 2023 AND user_id = 'ex-rev'`, [T]);
    expect(['CASE_NOT_FOUND', 'CASE_EXCEPTION_REVIEWER_REQUIRED']).toContain(await step('ex-rev', 'close', 2));
    await db.pool.query(`UPDATE taxguard_cases SET status = 'CANCELLED' WHERE tenant_id = $1 AND case_id = $2`, [T, caseOf.two]);
    expect(await code(points.openException(T, caseOf.two, 'ex-mgr', 'ex-point-late', point()))).toBe('CASE_NOT_ACTIVE'); expect(await step('ex-mgr', 'close', 2)).toBe('CASE_NOT_ACTIVE');
  });
  it('keeps open points of a case: answered by one person, closed by another', async () => {
    let uid = ''; const as = (id: string) => { uid = id; }, app = express();
    app.use(express.json()); app.use('/cases', createCasesRouter({ store: () => cases, followUp: () => points, authenticate: (req: any, _res, next) => { req.user = { id: uid, role: 'accountant', tenantId: T, status: 'active' }; next(); } }));
    const server = createServer(app); await new Promise<void>(done => server.listen(0, '127.0.0.1', done)); onTestFinished(() => { server.closeAllConnections(); server.close(); });
    const call = (method: string, path: string, body?: unknown, key?: string) => fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/cases${path}`, { method, headers: { 'content-type': 'application/json', ...(key ? { 'idempotency-key': key } : {}) },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async r => ({ status: r.status, body: await r.json().catch(() => ({})) as any }));
    const point = { kind: 'MISSING_INFORMATION', summary: 'Synthetic receipt is missing' };
    as('ex-out'); expect((await call('GET', `/${caseOf.http}/exceptions`)).body.code).toBe('CASE_NOT_FOUND');
    as('ex-prep');
    expect((await call('POST', `/${caseOf.http}/exceptions`, point, 'short')).body.code).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(await call('POST', `/${caseOf.http}/exceptions`, { ...point, kind: 'URGENT' }, 'cw-point-key-0')).toEqual({ status: 400, body: { code: 'CASE_EXCEPTION_INPUT_INVALID' } });
    const first = await call('POST', `/${caseOf.http}/exceptions`, point, 'cw-point-key-1'); expect(first.status).toBe(201);
    expect((await call('POST', `/${caseOf.http}/exceptions`, point, 'cw-point-key-1')).body).toEqual({ exceptionId: first.body.exceptionId, created: false });
    const step = (action: string, version: number, note = 'Synthetic note') => call('POST', `/${caseOf.http}/exceptions/${first.body.exceptionId}/${action}`, { version, note });
    expect((await step('close', 1)).body.code).toBe('CASE_EXCEPTION_STATUS_INVALID'); expect((await step('delete', 1)).status).toBe(404);
    expect((await step('answer', 1)).status).toBe(200);
    expect(await step('close', 2)).toEqual({ status: 403, body: { code: 'CASE_EXCEPTION_REVIEWER_REQUIRED' } });
    as('ex-rev'); expect((await step('close', 1)).body.code).toBe('CASE_EXCEPTION_VERSION_CONFLICT'); expect((await step('close', 2)).status).toBe(200);
    expect((await call('POST', `/${caseOf.http}/exceptions/not-a-number/close`, { version: 1, note: 'Synthetic note' })).status).toBe(400);
    expect((await call('GET', `/${caseOf.http}/exceptions`)).body.items).toMatchObject([{ status: 'CLOSED', canClose: false, history: [{ action: 'ANSWERED', by: 'ex-prep' }, { action: 'CLOSED', by: 'ex-rev' }] }]);
  });
  it('A29 counts the open points itself: a typed zero does not help, and an old checklist cannot be acknowledged', async () => {
    await openCase(T, 'agent', 2021);
    const scope = { tenant_id: T, client_id: C, tax_case_id: caseOf.agent, tax_year: 2021 }, database = new PgGovernanceDatabase(db.pool); let n = 0;
    await db.pool.query('UPDATE taxguard_cases SET active_stage = 10 WHERE tenant_id = $1 AND case_id = $2', [T, caseOf.agent]);
    const agents = new WorkforceDispatcher(new PgWorkforceEnvironment(database, async uid => ({ uid, tenant_id: T })), new SqlWorkforceStore(database));
    const run = async (key?: string) => (await agents.executeAgent('ex-rev', { request_id: 'ex-run-' + ++n, idempotency_key: key ?? 'ex-run-key-' + n, agent_id: 'A29', scope, workflow_stage: 10, evidence_source_ids: [], payload: { open_blocking_exceptions: 0, approved_calculation_run: true } } as never)) as any;
    const decide = (a: any, decision: string) => code(agents.recordHumanDecision('ex-prep', { request_id: 'ex-decide-' + ++n, scope, advisory_id: a.advisory_id, decision, rationale: 'Synthetic review of the checklist.', expected_evidence_fingerprint: a.evidence_fingerprint } as never));
    const clear = await run(); expect(clear.structured_data).toMatchObject({ recorded_case_facts: { open_points: 0, approved_calculations: 0 }, checks: { open_blocking_exceptions: true, approved_calculation_run: false } });
    const same = await run('ex-run-repeated'); expect((await run('ex-run-repeated')).advisory_id).toBe(same.advisory_id); // nothing changed: the same answer again
    const id = (await points.openException(T, caseOf.agent, 'ex-prep', 'ex-point-agent', point())).exceptionId, step = (who: string, action: string, version: number) => points.moveException(T, caseOf.agent, who, id, { action, version, note: 'Synthetic note for the record' });
    expect(await decide(clear, 'ACKNOWLEDGE')).toBe('STALE_EVIDENCE_CONFLICT');
    expect(await code(run('ex-run-repeated'))).toBe('STALE_EVIDENCE_CONFLICT'); // a repeated request does not bring back the clean checklist
    await step('ex-prep', 'answer', 1); // an answer that nobody checked is still open
    const open = await run(); expect(open.structured_data).toMatchObject({ recorded_case_facts: { open_points: 1 }, checks: { open_blocking_exceptions: false } });
    expect(await decide(open, 'ACKNOWLEDGE')).toBe('OK');
    // A32 and A33 get the same count from the records, whatever the person enters.
    await db.pool.query('UPDATE taxguard_cases SET active_stage = 12 WHERE tenant_id = $1 AND case_id = $2', [T, caseOf.agent]);
    const ask = async (agent_id: string, key: string, payload: unknown) => (await agents.executeAgent('ex-rev', { request_id: 'ex-run-' + ++n, idempotency_key: key, agent_id, scope, workflow_stage: 12, evidence_source_ids: [], payload } as never)) as any;
    const risk = { gross_income_cents: 1000, disputed_position_cents: 0, has_foreign_reporting: false, open_exceptions: 0 };
    const none = await ask('A32', 'ex-run-a32', { exceptions: [] }), low = await ask('A33', 'ex-run-a33', risk);
    expect(none).toMatchObject({ status: 'EVIDENCE_REQUIRED', structured_data: { recorded_open_point_count: 1, count_gap: 'FEWER_DRAFTS_THAN_RECORDED_OPEN_POINTS', official_exceptions_cleared: false } });
    expect(low).toMatchObject({ status: 'EVIDENCE_REQUIRED', structured_data: { recorded_open_point_count: 1, risk_score: null } });
    expect((await ask('A32', 'ex-run-a32', { exceptions: [] })).advisory_id).toBe(none.advisory_id);
    await db.pool.query('UPDATE taxguard_cases SET active_stage = 10 WHERE tenant_id = $1 AND case_id = $2', [T, caseOf.agent]);
    await step('ex-rev', 'close', 2); expect((await run()).structured_data.recorded_case_facts.open_points).toBe(0);
    expect(await decide(clear, 'RETURN_FOR_CORRECTION')).toBe('OK');
  });
  it('stored points and texts cannot be changed, deleted or read around the server', async () => {
    for (const sql of [`UPDATE taxguard_case_exceptions SET summary = 'Changed text', version = version + 1`, `DELETE FROM taxguard_case_exceptions`, `UPDATE taxguard_case_exceptions SET status = 'CLOSED', version = version + 1, closed_by = 'x', closed_at = now() WHERE status = 'OPEN'`,
      `UPDATE taxguard_case_exception_events SET note = 'Changed'`, `DELETE FROM taxguard_case_exception_events`, `TRUNCATE taxguard_case_exception_events`, `TRUNCATE taxguard_case_exceptions CASCADE`]) await expect(db.pool.query(sql), sql).rejects.toThrow('CASE_EXCEPTION_IMMUTABLE');
    for (const role of ['anon', 'authenticated', 'service_role']) for (const table of ['taxguard_case_exceptions', 'taxguard_case_exception_events'])
      expect((await db.pool.query(`SELECT has_table_privilege($1, $2, 'SELECT,INSERT,UPDATE,DELETE') AS ok`, [role, table])).rows[0].ok, role + table).toBe(false);
  });
});
