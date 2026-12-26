import type pg from 'pg';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { DIAGNOSTIC_CHECKS, FINDING_MOVES, FINDING_STATES } from '../shared/diagnosticCatalog';
import { resultsFrom } from '../server/diagnostics/evidence';

// Proposal 20261226160000 (diagnostics) on real PostgreSQL. Synthetic data only.
const T = 'diagA', T2 = 'diagB', N = 6, HASH: Record<string, string> = {};
let db: TestDatabase, connections: pg.Client[] = [], n = 0;
const rpc = async (name: string, args: Record<string, unknown>, on: pg.Pool | pg.Client = db.pool) => { const r = await pgRpc(on).rpc(name, args); return r.error ? { code: r.error.message } : r.data as any; };
const who = (actor: string, tenant = T) => ({ p_tenant: tenant, p_actor: actor, p_hash: HASH[tenant + actor] ?? 'f'.repeat(64) });
const result = (checkId: string, outcome: string, subjects?: Array<{ subject: string; detail?: string }>, more = {}) => ({ checkId, outcome, severity: 'HIGH', repair: 'HUMAN_ONLY', ...(subjects ? { subjects } : {}), ...more });
const diagnose = (results: unknown[], over: Record<string, unknown> = {}, on?: pg.Client) => rpc('taxguard_diagnostic_run_record', { ...who('adm1'), p_run: randomUUID(), p_commit: 'a'.repeat(40), p_results: results, ...over }, on);
const list = async (over = {}) => (await rpc('taxguard_diagnostic_findings_list', { ...who('adm1'), p_module: null, p_open: null, p_limit: 100, p_offset: 0, ...over }));
const get = (id: string, actor = 'adm1', tenant = T) => rpc('taxguard_diagnostic_finding_get', { ...who(actor, tenant), p_finding: id });
const find = async (subject: string) => (await list()).items.find((i: any) => i.subject === subject);
async function move(actor: string, subject: string, to: string, over: Record<string, unknown> = {}, on?: pg.Client) {
  const f = await find(subject);
  return rpc('taxguard_diagnostic_move', { ...who(actor), p_finding: f.findingId, p_to: to, p_version: f.version, p_note: 'Synthetic step ' + to, p_reference: ['REPAIRED', 'TESTED'].includes(to) ? 'synthetic-ref' : null, ...over }, on);
}
const upTo = async (subject: string, last: string) => { for (const [a, to] of [['adm1', 'INVESTIGATING'], ['adm1', 'VALIDATED'], ['adm1', 'RECOMMENDED'], ['adm2', 'APPROVED'], ['adm1', 'REPAIRED'], ['adm1', 'TESTED']]) { expect(await move(a, subject, to), to).toMatchObject({ state: to }); if (to === last) return; } };

beforeAll(async () => {
  db = await startDatabase(); connections = await Promise.all(Array.from({ length: N }, () => db.connect()));
  const people = [[T, 'adm1', 'admin'], [T, 'adm2', 'super_admin'], [T, 'mgr', 'practice_manager'], [T, 'acct', 'accountant'], [T, 'rev', 'reviewer'], [T, 'cl', 'client'], [T2, 'admB', 'admin']];
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name, status) VALUES ('${T}', 'Synthetic A', 'active'), ('${T2}', 'Synthetic B', 'active');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', 'c1', 'cl', 'Synthetic client'), ('${T2}', 'c1', 'other', 'Synthetic other client')`);
  for (const [tenant, uid, role] of people) {
    await db.pool.query(`INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ($1, $2, $3::varchar, 'active', CASE WHEN $3::varchar = 'client' THEN 'c1' END)`, [tenant, uid, role]);
    await db.pool.query(`INSERT INTO taxguard_identities(tenant_id, uid, user_data) VALUES ($1, $2, $3)`, [tenant, uid, JSON.stringify({ id: uid, tenantId: tenant, role, status: 'active', ...(role === 'client' ? { clientId: 'c1' } : {}) })]);
    HASH[tenant + uid] = (++n).toString(16).padStart(64, '0');
    expect(await rpc('taxguard_create_session', { p_tenant: tenant, p_uid: uid, p_token_hash: HASH[tenant + uid], p_auth_time: Math.floor(Date.now() / 1000), p_expires_at: Date.now() + 3_600_000, p_aal: 'aal2', p_verified_factor_count: 1 })).not.toHaveProperty('code');
  }
}, 240_000);
afterAll(async () => { await Promise.all(connections.map(c => c.end())); await db?.stop(); });

describe('who may use it', () => {
  const calls = (w: ReturnType<typeof who>): Array<[string, Record<string, unknown>]> => [['taxguard_diagnostic_collect', w], ['taxguard_diagnostic_overview', w], ['taxguard_diagnostic_run_record', { ...w, p_run: randomUUID(), p_commit: null, p_results: [result('DAG01-01', 'PASS')] }],
    ['taxguard_diagnostic_findings_list', { ...w, p_module: null, p_open: null, p_limit: 10, p_offset: 0 }], ['taxguard_diagnostic_finding_get', { ...w, p_finding: randomUUID() }],
    ['taxguard_diagnostic_move', { ...w, p_finding: randomUUID(), p_to: 'INVESTIGATING', p_version: 1, p_note: 'Synthetic note', p_reference: null }]];
  it.each(['mgr', 'acct', 'rev', 'cl'])('refuses %s everywhere', async actor => { for (const [name, args] of calls(who(actor))) expect((await rpc(name, args)).code, name).toBe('DIAGNOSTICS_ACCESS_DENIED'); });
  it('refuses an administrator without a live session, and a session of another practice', async () => {
    for (const w of [{ ...who('adm1'), p_hash: 'e'.repeat(64) }, { ...who('adm1'), p_hash: HASH[T2 + 'admB'] }]) for (const [name, args] of calls(w)) expect((await rpc(name, args)).code, name).toBe('SESSION_AUTHORITY_DENIED');
  });
});

describe('collecting', () => {
  it('answers each of its checks once, in the form the server accepts', async () => {
    const answers = await rpc('taxguard_diagnostic_collect', who('adm1'));
    expect(resultsFrom('DATABASE', answers)).toEqual(answers);
    // The rest is answered by taxguard_diagnostic_collect_records; diagnosticRecords.db.test.ts proves that nothing is missing.
    const own = answers.map((a: any) => a.checkId), all = DIAGNOSTIC_CHECKS.filter(c => c.source === 'DATABASE').map(c => c.id);
    expect(own).toHaveLength(13); expect(new Set(own).size).toBe(13); expect(own.every((id: string) => all.includes(id))).toBe(true);
  });
  it('finds real mistakes in the structure, and passes again when they are gone', async () => {
    const answer = async (id: string) => (await rpc('taxguard_diagnostic_collect', who('adm1'))).find((a: any) => a.checkId === id);
    const names = async (id: string) => ((await answer(id)).subjects ?? []).map((s: any) => s.subject);
    await db.pool.query(`CREATE TABLE public.diag_probe(x int); GRANT INSERT ON public.diag_probe TO authenticated; ALTER TABLE public.diag_probe ADD CONSTRAINT diag_probe_x CHECK (x > 0) NOT VALID;
      CREATE FUNCTION public.diag_probe_fn() RETURNS int LANGUAGE sql SECURITY DEFINER AS 'SELECT 1'; GRANT EXECUTE ON FUNCTION public.diag_probe_fn() TO anon`);
    try {
      for (const id of ['DAG02-01', 'DAG02-05', 'DAG03-02']) expect(await names(id), id).toContain('diag_probe');
      expect(await names('DAG02-04')).toContain('diag_probe.diag_probe_x'); for (const id of ['DAG02-02', 'DAG03-01']) expect(await names(id), id).toContain('diag_probe_fn()');
    } finally { await db.pool.query('DROP FUNCTION public.diag_probe_fn(); DROP TABLE public.diag_probe'); }
    for (const id of ['DAG02-01', 'DAG02-02', 'DAG02-05', 'DAG03-01', 'DAG03-02']) expect((await names(id)).join(), id).not.toContain('diag_probe');
  });
  it('sees the work of its own practice only', async () => {
    await db.pool.query(`INSERT INTO taxguard_durable_jobs(id, tenant_id, job_type, status, last_error_code) VALUES ('diag-job-a', '${T}', 'SYNTHETIC', 'DEAD_LETTER', 'SYNTHETIC_ERROR'), ('diag-job-b', '${T2}', 'SYNTHETIC', 'FAILED', 'SYNTHETIC_ERROR')`);
    const jobs = async (tenant: string) => (await rpc('taxguard_diagnostic_collect', who(tenant === T ? 'adm1' : 'admB', tenant))).find((a: any) => a.checkId === 'DAG05-03').subjects;
    expect(await jobs(T)).toEqual([{ subject: 'diag-job-a', detail: 'SYNTHETIC: SYNTHETIC_ERROR' }]); expect(await jobs(T2)).toEqual([{ subject: 'diag-job-b', detail: 'SYNTHETIC: SYNTHETIC_ERROR' }]);
  });
  it('finds agent jobs that failed or stopped halfway, but not one that is at work now', async () => {
    const id = (k: number) => `00000000-0000-4000-8000-0000000000${k}`;
    for (const [k, tenant, status, minutes, code] of [[71, T, 'FAILED', 0, 'SYNTHETIC_LOSS'], [72, T, 'PROCESSING', 16, null], [73, T, 'QUEUED', 16, null], [74, T, 'PROCESSING', 1, null], [75, T, 'COMPLETED', 99, null], [76, T2, 'PROCESSING', 99, null]] as const)
      await db.pool.query(`INSERT INTO ai_workforce_jobs(job_id, idempotency_key, tenant_id, client_id, tax_case_id, tax_year, case_record_id, agent_id, workflow_stage, requested_by, status, error_code, updated_at)
        VALUES ($1::uuid, $1::text, $2, 'c1', 'case1', 2025, 'r1', 'A01', 1, 'acct', $3, $4, now() - make_interval(mins => $5))`, [id(k), tenant, status, code, minutes]);
    const found = (await rpc('taxguard_diagnostic_collect', who('adm1'))).find((a: any) => a.checkId === 'DAG04-03');
    expect(found.outcome).toBe('FINDING'); expect([...found.subjects].sort((x: any, y: any) => x.subject.localeCompare(y.subject))).toEqual([{ subject: id(71), detail: 'A01: SYNTHETIC_LOSS' }, { subject: id(72), detail: 'A01: stopped halfway' }, { subject: id(73), detail: 'A01: stopped halfway' }]);
    await db.pool.query('DELETE FROM ai_workforce_jobs WHERE tenant_id = ANY($1)', [[T, T2]]);
  });
});

describe('recording a diagnosis', () => {
  it('stores it once, also when it is sent several times at the same moment; the first one stays', async () => {
    const run = randomUUID(), results = [result('DAG01-01', 'FINDING', [{ subject: 'once' }]), result('DAG01-02', 'NOT_MEASURED')];
    const answers = await Promise.all(connections.map(c => diagnose(results, { p_run: run }, c)));
    expect(answers.filter(a => a.created)).toHaveLength(1); expect((await get((await find('once')).findingId)).events).toHaveLength(1);
    expect(await diagnose([result('DAG01-01', 'PASS')], { p_run: run })).toMatchObject({ created: false }); expect(await find('once')).toMatchObject({ present: true });
    expect(await diagnose(results, { ...who('adm2'), p_run: run })).toEqual({ code: 'DIAGNOSTIC_RUN_CONFLICT' });
    expect((await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_audit_log WHERE action = 'DIAGNOSTIC_RUN_RECORDED' AND metadata->>'runId' = $1`, [run])).rows[0].n).toBe(1);
  });
  it('different diagnoses at the same moment make one finding of the same thing', async () => {
    const answers = await Promise.all(connections.map(c => diagnose([result('DAG01-02', 'FINDING', [{ subject: 'same-moment' }])], {}, c)));
    expect(answers.map(a => a.newFindings).sort()).toEqual([0, 0, 0, 0, 0, 1]);
  });
  it.each([['an empty list', []], ['an unknown check', [result('DAG11-01', 'PASS')]], ['a check twice', [result('DAG01-01', 'PASS'), result('DAG01-01', 'PASS')]], ['a finding without a subject', [result('DAG01-01', 'FINDING')]],
    ['a pass with subjects', [result('DAG01-01', 'PASS', [{ subject: 'x' }])]], ['an unknown severity', [result('DAG01-01', 'PASS', undefined, { severity: 'FATAL' })]], ['an empty subject', [result('DAG01-01', 'FINDING', [{ subject: '' }])]]])('refuses %s', async (_name, results) => {
    expect(await diagnose(results)).toEqual({ code: 'DIAGNOSTIC_INPUT_INVALID' });
  });
  it('a check that was not made changes nothing; one that was made says when a finding is gone or back', async () => {
    await diagnose([result('DAG01-03', 'FINDING', [{ subject: 'comes-and-goes' }])]);
    await diagnose([result('DAG01-03', 'NOT_MEASURED')]); expect(await find('comes-and-goes')).toMatchObject({ present: true });
    await diagnose([result('DAG01-03', 'FINDING', [{ subject: 'another' }], { truncated: true })]); expect(await find('comes-and-goes')).toMatchObject({ present: true }); // an incomplete list proves nothing
    await diagnose([result('DAG01-03', 'PASS')]); await diagnose([result('DAG01-03', 'PASS')]); expect(await find('comes-and-goes')).toMatchObject({ present: false, state: 'DETECTED' });
    await diagnose([result('DAG01-03', 'FINDING', [{ subject: 'comes-and-goes' }])]);
    expect((await get((await find('comes-and-goes')).findingId)).events.map((e: any) => e.action)).toEqual(['DETECTED', 'NO_LONGER_SEEN', 'SEEN_AGAIN']);
  });
  it('the history cannot be changed or deleted, not even by the owner of the tables', async () => {
    for (const table of ['taxguard_diagnostic_runs', 'taxguard_diagnostic_events']) for (const sql of [`UPDATE ${table} SET tenant_id = tenant_id`, `DELETE FROM ${table}`, `TRUNCATE ${table} CASCADE`])
      await expect(db.pool.query(sql), sql).rejects.toMatchObject({ message: 'DIAGNOSTIC_HISTORY_IMMUTABLE' });
  });
});

describe('from detected to reported', () => {
  let s = ''; beforeEach(async () => { s = 'way-' + ++n; await diagnose([result('DAG02-06', 'FINDING', [{ subject: s, detail: 'first' }])]); });
  const clear = () => diagnose([result('DAG02-06', 'PASS')]);
  it('allows exactly the steps of the shared table', async () => {
    const { findingId } = await find(s);
    for (const from of FINDING_STATES) for (const to of FINDING_STATES) {
      const ready = ['APPROVED', 'REPAIRED', 'TESTED', 'VERIFIED', 'REPORTED'].includes(from);
      await db.pool.query(`UPDATE taxguard_diagnostic_findings SET state = $1, version = 1, present = false, recommended_by = $3, approved_by = $4, repaired_by = 'x', repaired_at = '2020-01-01', verified_by = NULL, false_positive_proposed_by = NULL, false_positive_by = NULL WHERE finding_id = $2`,
        [from, findingId, ready || from === 'RECOMMENDED' ? 'x' : null, ready ? 'y' : null]);
      const answer = await rpc('taxguard_diagnostic_move', { ...who('adm1'), p_finding: findingId, p_to: to, p_version: 1, p_note: 'Synthetic step', p_reference: 'ref' });
      expect(answer.state ?? answer.code, `${from} to ${to}`).toBe(FINDING_MOVES[from].includes(to) ? to : 'DIAGNOSTIC_STEP_INVALID');
    }
  });
  it('needs a second person for the approval and the verification', async () => {
    await upTo(s, 'RECOMMENDED'); expect(await move('adm1', s, 'APPROVED')).toEqual({ code: 'DIAGNOSTIC_SECOND_PERSON_REQUIRED' });
    await move('adm2', s, 'APPROVED'); await move('adm1', s, 'REPAIRED'); await move('adm1', s, 'TESTED'); await clear();
    expect(await move('adm1', s, 'VERIFIED')).toEqual({ code: 'DIAGNOSTIC_SECOND_PERSON_REQUIRED' }); expect(await move('adm2', s, 'VERIFIED')).toMatchObject({ state: 'VERIFIED' });
    expect(await move('adm1', s, 'REPORTED')).toMatchObject({ state: 'REPORTED' });
    expect(await get((await find(s)).findingId)).toMatchObject({ recommendedBy: 'adm1', approvedBy: 'adm2', repairedBy: 'adm1', verifiedBy: 'adm2', rootCause: 'Synthetic step VALIDATED', repairReference: 'synthetic-ref' });
  });
  it('is verified only by a diagnosis made after the repair', async () => {
    await clear(); // gone before anybody repaired it: that proves nothing about the repair
    await upTo(s, 'TESTED'); expect(await move('adm2', s, 'VERIFIED')).toEqual({ code: 'DIAGNOSTIC_NOT_YET_CLEAR' });
    await diagnose([result('DAG02-06', 'NOT_MEASURED')]); expect(await move('adm2', s, 'VERIFIED')).toEqual({ code: 'DIAGNOSTIC_NOT_YET_CLEAR' });
    await diagnose([result('DAG02-06', 'FINDING', [{ subject: s, detail: 'first' }])]); expect(await move('adm2', s, 'VERIFIED')).toEqual({ code: 'DIAGNOSTIC_NOT_YET_CLEAR' });
    await clear(); expect(await move('adm2', s, 'VERIFIED')).toMatchObject({ state: 'VERIFIED' });
  });
  it('starts again when a repaired finding returns, without its old approval', async () => {
    await upTo(s, 'TESTED'); await clear(); await move('adm2', s, 'VERIFIED');
    expect(await diagnose([result('DAG02-06', 'FINDING', [{ subject: s, detail: 'first' }])])).toMatchObject({ reopened: 1, newFindings: 0 });
    expect(await get((await find(s)).findingId)).toMatchObject({ state: 'DETECTED', timesReopened: 1, approvedBy: null, recommendedBy: null, repairReference: null });
  });
  it('a false alarm needs a second person, stays closed for the same evidence and opens again for other evidence', async () => {
    await move('adm1', s, 'INVESTIGATING'); await move('adm1', s, 'FALSE_POSITIVE_PROPOSED'); expect(await move('adm1', s, 'FALSE_POSITIVE')).toEqual({ code: 'DIAGNOSTIC_SECOND_PERSON_REQUIRED' });
    await move('adm2', s, 'FALSE_POSITIVE');
    await diagnose([result('DAG02-06', 'FINDING', [{ subject: s, detail: 'first' }])]); expect(await find(s)).toMatchObject({ state: 'FALSE_POSITIVE', timesReopened: 0 });
    await diagnose([result('DAG02-06', 'FINDING', [{ subject: s, detail: 'second' }])]); expect(await find(s)).toMatchObject({ state: 'DETECTED', timesReopened: 1 });
  });
  it('needs a note and, for repair and test, a reference; taxpayer numbers are refused', async () => {
    expect(await move('adm1', s, 'INVESTIGATING', { p_note: ' ' })).toEqual({ code: 'DIAGNOSTIC_NOTE_REQUIRED' }); expect(await move('adm1', s, 'INVESTIGATING', { p_note: 'Number 123-45-6789' })).toEqual({ code: 'DIAGNOSTIC_INPUT_INVALID' });
    await upTo(s, 'APPROVED'); expect(await move('adm1', s, 'REPAIRED', { p_reference: ' ' })).toEqual({ code: 'DIAGNOSTIC_REFERENCE_REQUIRED' });
  });
  it('two people at the same moment: one step is saved, the other is told', async () => {
    const f = await find(s), step = (actor: string, c: pg.Client) => rpc('taxguard_diagnostic_move', { ...who(actor), p_finding: f.findingId, p_to: 'INVESTIGATING', p_version: f.version, p_note: 'Synthetic step', p_reference: null }, c);
    const both = await Promise.all([step('adm1', connections[0]), step('adm2', connections[1])]);
    expect(both.map(a => a.state ?? a.code).sort()).toEqual(['DIAGNOSTIC_VERSION_CONFLICT', 'INVESTIGATING']);
  });
  it('another practice neither sees nor changes it', async () => {
    const f = await find(s); expect(await get(f.findingId, 'admB', T2)).toEqual({ code: 'DIAGNOSTIC_FINDING_NOT_FOUND' });
    expect(await rpc('taxguard_diagnostic_move', { ...who('admB', T2), p_finding: f.findingId, p_to: 'INVESTIGATING', p_version: 1, p_note: 'Synthetic step', p_reference: null })).toEqual({ code: 'DIAGNOSTIC_FINDING_NOT_FOUND' });
    expect(await rpc('taxguard_diagnostic_overview', who('admB', T2))).toMatchObject({ lastRun: null, history: [], openBySeverity: {}, jobsByStatus: { FAILED: 1 } });
  });
});

it('the overview shows the last diagnosis, its history and only counted figures', async () => {
  await diagnose([result('DAG01-01', 'PASS'), result('DAG01-02', 'NOT_MEASURED')]);
  const o = await rpc('taxguard_diagnostic_overview', who('adm2'));
  expect(o.lastRun.results).toHaveLength(2); expect(o.history.at(-1)).toMatchObject({ passed: 1, findings: 0, notMeasured: 1 }); expect(o.history.length).toBeLessThanOrEqual(30); expect(o.jobsByStatus).toEqual({ DEAD_LETTER: 1 });
  const page = await list({ p_limit: 2, p_module: 'DAG02', p_open: true }); expect(page.items.length).toBeLessThanOrEqual(2); expect(page.items.every((i: any) => i.checkId.startsWith('DAG02'))).toBe(true);
  expect(await list({ p_limit: 101 })).toEqual({ code: 'DIAGNOSTIC_INPUT_INVALID' });
});
