import express from 'express';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import type { Server } from 'node:http';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createDiagnosticsRouter } from '../server/routes/diagnostics.routes';
import { repositoryResults, sealBundle } from '../server/diagnostics/evidence';
import { DIAGNOSTIC_CHECKS } from '../shared/diagnosticCatalog';

// The diagnostics interface with a recorded database client. The database rules have their own test on real PostgreSQL.
const TOKEN = 'tg_live_' + 'a'.repeat(64), COMMIT = 'c'.repeat(40);
let server: Server, base = '', user: any, calls: Array<{ name: string; args: any }>, answers: Record<string, any>, evidenceFile: string | undefined, dir: string, commit: string | null;
const probes = { database: async () => ({ state: 'OK' as const, schema: 'DATABASE_READY' }), identity: () => 'OK' as const, storage: () => 'OK' as const, scanner: async () => ({ state: 'OK' }),
  ai: () => ({ state: 'NOT_CONFIGURED', materialActions: 'BLOCKED' as const, providerCommissioned: false as const }), securityEvents: () => ({ mode: 'DURABLE', failed: 0, dropped: 0 }), environment: () => ({ nodeEnv: 'test', deployment: 'local', durableStore: true }) };
const DB_CHECKS = DIAGNOSTIC_CHECKS.filter(c => c.source === 'DATABASE'), RECORDS = ['DAG03-06', 'DAG05-05', 'DAG05-06', 'DAG05-07', 'DAG05-08'];
const passed = (records: boolean) => ({ data: DB_CHECKS.filter(c => RECORDS.includes(c.id) === records).map(c => ({ checkId: c.id, outcome: 'PASS' })), error: null });
const WORK = { waiting: { corrections: 1 }, steps: [] };
const request = async (method: string, url: string, body?: unknown, headers: Record<string, string> = {}) => {
  const r = await fetch(base + url, { method, headers: { 'content-type': 'application/json', ...headers }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  return { status: r.status, cache: r.headers.get('cache-control'), body: await r.json() as any };
};
const KEY = { 'idempotency-key': 'synthetic-key-1' };
const run = () => request('POST', '/runs', {}, KEY);
const recorded = () => calls.find(c => c.name === 'taxguard_diagnostic_run_record')!.args;

beforeAll(async () => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), 'tg-diag-'));
  const app = express(); app.use(express.json());
  app.use(createDiagnosticsRouter({ authenticate: (req: any, _res, next) => { req.user = user; req.token = TOKEN; next(); }, probes: () => probes, serverErrors: () => 0, commit: () => commit, evidenceFile: () => evidenceFile,
    client: () => ({ rpc: async (name: string, args: any) => { calls.push({ name, args }); const a = answers[name]; if (a instanceof Error) throw a; return a ?? { data: null, error: null }; } }) as any }));
  await new Promise<void>(done => { server = app.listen(0, '127.0.0.1', () => done()); });
  base = `http://127.0.0.1:${(server.address() as any).port}`;
});
afterAll(async () => { await new Promise(done => server.close(done)); fs.rmSync(dir, { recursive: true, force: true }); });
beforeEach(() => {
  user = { id: 'adm', tenantId: 't1', role: 'admin', status: 'active', sessionAssuranceLevel: 'aal2' }; calls = []; evidenceFile = undefined; commit = COMMIT;
  answers = { taxguard_diagnostic_collect: passed(false), taxguard_diagnostic_collect_records: passed(true), taxguard_diagnostic_work: { data: WORK, error: null }, taxguard_diagnostic_run_record: { data: { runId: 'r', created: true, newFindings: 0, reopened: 0 }, error: null },
    taxguard_diagnostic_overview: { data: { lastRun: null, history: [], openBySeverity: {}, casesByStage: {}, jobsByStatus: {}, agentJobsByStatus: {} }, error: null } };
});

describe('who is let in', () => {
  it.each(['client', 'accountant', 'reviewer', 'practice_manager'])('refuses %s before anything is read', async role => {
    user.role = role;
    for (const [m, u] of [['GET', '/'], ['POST', '/runs'], ['GET', '/findings'], ['GET', '/findings/00000000-0000-4000-8000-000000000001'], ['POST', '/findings/00000000-0000-4000-8000-000000000001/move']] as const)
      expect((await request(m, u, m === 'POST' ? {} : undefined, KEY)).status, u).toBe(403);
    expect(calls).toEqual([]);
  });
  it('refuses an administrator without a second factor', async () => { user.sessionAssuranceLevel = 'aal1'; expect(await request('GET', '/')).toMatchObject({ status: 403, body: { code: 'STAFF_MFA_REQUIRED' } }); expect(calls).toEqual([]); });
  it('sends the hash of the session as proof, never the session itself', async () => {
    const { createHash } = await import('node:crypto'); await request('GET', '/');
    expect(calls[0].args).toEqual({ p_tenant: 't1', p_actor: 'adm', p_hash: createHash('sha256').update(TOKEN).digest('hex') }); expect(JSON.stringify(calls)).not.toContain(TOKEN);
  });
});

describe('a diagnosis', () => {
  it('records an answer for every check, and NOT_MEASURED for everything without evidence', async () => {
    expect((await run()).status).toBe(201);
    const results = recorded().p_results; expect(results.map((r: any) => r.checkId).sort()).toEqual(DIAGNOSTIC_CHECKS.map(c => c.id).sort());
    for (const c of DIAGNOSTIC_CHECKS) { const r = results.find((x: any) => x.checkId === c.id); expect(r).toMatchObject({ severity: c.severity, repair: c.repair }); if (c.source === 'REPOSITORY') expect(r, c.id).toMatchObject({ outcome: 'NOT_MEASURED' }); }
    expect(recorded().p_commit).toBe(COMMIT); expect(results.every((r: any) => r.environment === 'local')).toBe(true);
    expect(results.filter((r: any) => RECORDS.includes(r.checkId)).map((r: any) => r.outcome)).toEqual(Array(5).fill('PASS'));
  });
  it('shows what waits for a person beside the last diagnosis', async () => { expect((await request('GET', '/')).body.work).toEqual(WORK); });
  it('uses the evidence of the running version only', async () => {
    const gaps: any[] = [], record = { commit: COMMIT, suites: Object.fromEntries(DIAGNOSTIC_CHECKS.flatMap(c => c.suites ?? []).map(s => [s, { status: 'PASSED' }])) };
    evidenceFile = path.join(dir, 'e.json'); fs.writeFileSync(evidenceFile, JSON.stringify(sealBundle({ commit: COMMIT, clean: true, collectedAt: new Date().toISOString(), results: repositoryResults({ commit: COMMIT, record, hosted: null, gaps }) })));
    await run(); expect(recorded().p_results.find((r: any) => r.checkId === 'DAG01-02').outcome).toBe('PASS'); expect((await request('GET', '/')).body.evidence).toMatchObject({ state: 'CURRENT', commit: COMMIT });
    for (const running of ['d'.repeat(40), null]) {
      calls = []; commit = running; await run(); expect(recorded().p_results.find((r: any) => r.checkId === 'DAG01-02')).toMatchObject({ outcome: 'NOT_MEASURED' });
      expect((await request('GET', '/')).body.evidence.state).toBe(running ? 'OTHER_VERSION' : 'VERSION_UNKNOWN');
    }
  });
  it('does not believe a damaged file or a strange answer of the database', async () => {
    evidenceFile = path.join(dir, 'bad.json'); fs.writeFileSync(evidenceFile, '{"commit":'); expect((await request('GET', '/')).body.evidence).toMatchObject({ state: 'EVIDENCE_INVALID' });
    evidenceFile = path.join(dir, 'absent.json'); expect((await request('GET', '/')).body.evidence).toMatchObject({ state: 'EVIDENCE_UNREADABLE' });
    calls = []; answers.taxguard_diagnostic_collect = { data: [{ checkId: 'DAG01-01', outcome: 'PASS' }], error: null };
    expect(await run()).toMatchObject({ status: 503, body: { code: 'DIAGNOSTICS_UNAVAILABLE' } }); expect(calls.map(c => c.name)).not.toContain('taxguard_diagnostic_run_record');
    // The same check from both, or an answer of the one that belongs to the other source, is not believed either.
    answers.taxguard_diagnostic_collect = passed(false); answers.taxguard_diagnostic_collect_records = passed(false); calls = [];
    expect(await run()).toMatchObject({ status: 503 }); expect(calls.map(c => c.name)).not.toContain('taxguard_diagnostic_run_record');
  });
  it('gives the same number to a repeated request, another to another person, and needs a key', async () => {
    await run(); const first = recorded().p_run; calls = []; await run(); expect(recorded().p_run).toBe(first); calls = []; user.id = 'other'; await run(); expect(recorded().p_run).not.toBe(first);
    calls = []; expect((await request('POST', '/runs', {})).body.code).toBe('IDEMPOTENCY_KEY_REQUIRED'); expect(calls).toEqual([]);
  });
});

describe('the overview', () => {
  it('shows live states with their time, a summary only when there is a diagnosis, and no score', async () => {
    const empty = await request('GET', '/'); expect(empty).toMatchObject({ status: 200, cache: 'no-store', body: { modules: null, live: { database: { state: 'OK' } }, evidence: { state: 'NOT_CONFIGURED' } } });
    expect(empty.body.live.checkedAt).toMatch(/^\d{4}-/); expect(JSON.stringify(empty.body)).not.toMatch(/score|"health"/i);
    answers.taxguard_diagnostic_overview.data.lastRun = { runId: 'r', at: '2026-12-26T10:00:00Z', startedBy: 'adm', serverCommit: COMMIT, results: [{ checkId: 'DAG01-01', outcome: 'PASS' }] };
    expect((await request('GET', '/')).body.modules).toHaveLength(10);
  });
});

describe('findings', () => {
  const ID = '00000000-0000-4000-8000-000000000001';
  it('passes on only known filters', async () => {
    answers.taxguard_diagnostic_findings_list = { data: { total: 0, items: [] }, error: null };
    expect((await request('GET', '/findings?module=DAG03&open=true&limit=10&offset=20')).status).toBe(200); expect(calls[0].args).toMatchObject({ p_module: 'DAG03', p_open: true, p_limit: 10, p_offset: 20 });
    calls = []; for (const q of ['module=DAG11', 'open=maybe', 'limit=0', 'limit=101', 'offset=-1', 'module=DAG01&module=DAG02']) expect((await request('GET', '/findings?' + q)).body.code, q).toBe('DIAGNOSTIC_INPUT_INVALID'); expect(calls).toEqual([]);
  });
  it.each([['DIAGNOSTIC_SECOND_PERSON_REQUIRED', 403], ['DIAGNOSTIC_VERSION_CONFLICT', 409], ['DIAGNOSTIC_STEP_INVALID', 409], ['DIAGNOSTIC_NOT_YET_CLEAR', 409], ['DIAGNOSTIC_FINDING_NOT_FOUND', 404], ['DIAGNOSTIC_NOTE_REQUIRED', 400], ['SESSION_AUTHORITY_DENIED', 403]])('answers %s with %i', async (code, status) => {
    answers.taxguard_diagnostic_move = { data: null, error: { code: 'P0001', message: code } };
    expect(await request('POST', `/findings/${ID}/move`, { to: 'APPROVED', version: 1, note: 'Synthetic note' })).toMatchObject({ status, body: { code } });
  });
  it('checks the form of a step and hides what the database says about itself', async () => {
    for (const bad of [{}, { to: 'DONE', version: 1, note: 'x' }, { to: 'APPROVED', version: 'one', note: 'x' }, { to: 'APPROVED', version: 1, note: 5 }]) expect((await request('POST', `/findings/${ID}/move`, bad)).body.code).toBe('DIAGNOSTIC_INPUT_INVALID');
    expect((await request('GET', '/findings/not-an-id')).body.code).toBe('DIAGNOSTIC_FINDING_NOT_FOUND'); expect(calls).toEqual([]);
    answers.taxguard_diagnostic_finding_get = { data: null, error: { code: '42P01', message: 'relation "secret_table" does not exist' } };
    const r = await request('GET', `/findings/${ID}`); expect(r).toMatchObject({ status: 503, body: { code: 'DIAGNOSTICS_UNAVAILABLE' } }); expect(JSON.stringify(r)).not.toContain('secret_table');
    answers.taxguard_diagnostic_finding_get = new Error('connection string'); expect(await request('GET', `/findings/${ID}`)).toMatchObject({ status: 503, body: { code: 'DIAGNOSTICS_UNAVAILABLE' } });
  });
});
