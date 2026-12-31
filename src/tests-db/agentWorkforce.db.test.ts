import fs from 'node:fs';
import { sameA10Instant } from '../shared/a10ReviewTime';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { DocumentVaultStore } from '../server/taxguard/documents/documentVaultStore';
import { PgGovernanceDatabase, type TransactionalSql } from '../server/ai/governance/SqlGovernanceStore';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { A10DuplicateWorkflowService } from '../server/ai/workforce/a10DuplicateWorkflow';
import { listPracticeAgentResults } from '../server/ai/workforce/practiceResults';
import { listAuthorizedCaseDocuments } from '../server/ai/workforce/caseDocuments';
import { ALL_WORKFORCE_AGENT_SPECS, WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';
import { DOC_1, DOC_2, PAYLOAD_BY_AGENT } from '../tests/helpers/workforcePerAgentHarness';

// Every agent on the real schema, with the people a practice can really assign to a case and documents that were really
// uploaded. The unit tests replace the database and assign anybody; what only works there is found here. Synthetic data only.
const T = 'tenantAgents', C = 'agentsClient', YEAR = 2025, ACTIVE = ALL_WORKFORCE_AGENT_SPECS.filter(s => s.agent_id !== 'A39');
// The two assigned people of a case are the preparer and the reviewer. These agents may be run by the reviewer only, and
// their result must be judged by somebody who neither ran the agent nor prepared the case: nobody is left. Widening this is
// a decision of the owner, so the refusal is recorded here and not repaired.
const NOBODY_CAN_DECIDE = ['A34', 'A35', 'A37', 'A38'];
let db: TestDatabase, database: PgGovernanceDatabase, scope: { tenant_id: string; client_id: string; tax_case_id: string; tax_year: number }, documents: string[] = [], n = 0;
const session = async (token: string) => ({ tenant_id: T, uid: token });
const on = (sql: TransactionalSql) => new WorkforceDispatcher(new PgWorkforceEnvironment(sql, session), new SqlWorkforceStore(sql));
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: { code?: string }) => e?.code ?? String(e));
const count = async (sql: string, values: unknown[]) => (await db.pool.query(`SELECT count(*)::int AS n FROM ${sql}`, values)).rows[0].n as number;
// A14 and A16 name a document for each figure. The examples name documents of the unit tests, so the uploaded ones take their place.
const reads = (id: string) => ACTIVE.find(s => s.agent_id === id)!.requires_evidence || id === 'A14' || id === 'A16';
const payload = (id: string) => JSON.parse(JSON.stringify(PAYLOAD_BY_AGENT[id] ?? {}).replaceAll(DOC_1, documents[0]).replaceAll(DOC_2, documents[1]));
const input = (id: string, over: Record<string, unknown> = {}) => { const spec = ACTIVE.find(s => s.agent_id === id)!; return { request_id: 'agents-' + ++n, agent_id: spec.agent_id, scope, workflow_stage: spec.workflow_stages[0], evidence_source_ids: reads(id) ? documents : [], payload: payload(id), idempotency_key: 'agents-key-' + ++n, ...over } as never; };
const stage = (value: number) => db.pool.query('UPDATE taxguard_cases SET active_stage = $1 WHERE case_id = $2', [value, scope.tax_case_id]);
const decide = (actor: string, a: { advisory_id: string; evidence_fingerprint: string; permitted_decisions: readonly string[] }) => on(database).recordHumanDecision(actor, { request_id: 'agents-decision-' + ++n, scope, advisory_id: a.advisory_id,
  decision: a.permitted_decisions[0], rationale: 'Synthetic review of the result.', expected_evidence_fingerprint: a.evidence_fingerprint } as never);
const people = (id: string) => { const spec = ACTIVE.find(s => s.agent_id === id)!; if (!spec.requires_case_scope) return { runs: 'ag-admin', decides: 'ag-admin2' };
  return id === 'A11' || !spec.allowed_roles.includes('accountant') ? { runs: 'ag-rev', decides: 'ag-prep' } : { runs: 'ag-prep', decides: 'ag-rev' }; };

beforeAll(async () => {
  db = await startDatabase(); database = new PgGovernanceDatabase(db.pool);
  const members = ['practice_manager ag-mgr', 'accountant ag-prep', 'senior_reviewer ag-rev', 'admin ag-admin', 'admin ag-admin2', 'operations ag-ops', 'bookkeeper ag-books'].map(m => { const [role, uid] = m.split(' '); return `('${T}', '${uid}', '${role}', 'active', NULL)`; }).join(',');
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic agents practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name, status) VALUES ('${T}', '${C}', 'owner-${C}', 'Synthetic Client', 'active');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ${members}, ('${T}', 'owner-${C}', 'client', 'active', '${C}')`);
  const rpc = pgRpc(db.pool), practice = new PracticeStore(rpc);
  const engagement = (await practice.createEngagement(T, C, 'ag-mgr', 'agents-engagement-1', { title: 'Synthetic return', type: 'tax_preparation', taxYears: [YEAR] })).engagementId;
  await practice.setEngagementStatus(T, C, 'ag-mgr', engagement, 'active', 1);
  for (const [role, userId] of [['preparer', 'ag-prep'], ['reviewer', 'ag-rev'], ['bookkeeper', 'ag-books']]) await practice.assign(T, C, 'ag-mgr', 'agents-assign-' + role, { engagementId: engagement, taxYear: YEAR, role, userId, reason: 'Initial staffing' });
  scope = { tenant_id: T, client_id: C, tax_case_id: (await new CaseStore(rpc).create(T, C, 'ag-mgr', 'agents-case-1', { engagementId: engagement, taxYear: YEAR, returnFamily: '1040' })).caseId, tax_year: YEAR };
  const vault = new DocumentVaultStore(rpc, { async put() {} } as never, { name: 'synthetic', async scan() { return 'CLEAN'; } } as never);
  for (const text of ['one', 'two']) {
    const d = await vault.upload(T, C, 'owner-' + C, { engagementId: engagement, taxYear: YEAR, category: 'income', fileName: text + '.pdf', mimeType: 'application/pdf', idempotencyKey: 'agents-upload-' + text }, Buffer.from(`%PDF-1.4\n${text}\n%%EOF`));
    await vault.review(T, C, 'ag-mgr', d.documentId, 1, 'approve', 3, 'Synthetic note');
  }
  documents = (await listAuthorizedCaseDocuments(new PgWorkforceEnvironment(database, session), 'ag-prep', scope)).map(d => d.source_id); expect(documents).toHaveLength(2);
}, 240_000);
afterAll(async () => { await db?.stop(); });

describe('every agent with its real people, documents and tables', () => {
  it.each(ACTIVE.map(s => s.agent_id))('%s stores one result with its record, repeats it, and waits for another person', async id => {
    const spec = ACTIVE.find(s => s.agent_id === id)!, who = people(id), run = input(id); if (spec.requires_case_scope) await stage(spec.workflow_stages[0]);
    const result = await on(database).executeAgent(who.runs, run);
    expect(result).toMatchObject({ agent_id: id, human_review_required: true, authoritative_mutation: false, external_submission_allowed: false }); expect(result.evidence_pins).toHaveLength(reads(id) ? 2 : 0);
    expect((await db.pool.query('SELECT status, advisory_id FROM ai_workforce_jobs WHERE job_id = $1', [result.job_id])).rows).toEqual([{ status: 'COMPLETED', advisory_id: result.advisory_id }]);
    expect((await on(database).executeAgent(who.runs, run)).advisory_id).toBe(result.advisory_id);
    expect(await count(`taxguard_audit_log WHERE action = 'AI_WORKFORCE_ADVISORY_RECORDED' AND metadata->>'advisoryId' = $1 AND actor_uid = $2`, [result.advisory_id, who.runs])).toBe(1);
    const stored = (await new SqlWorkforceStore(database).getAdvisory(T, result.advisory_id))!; expect({ ...stored, created_at: '' }).toEqual({ ...result, created_at: '' });
    expect(await code(decide(who.runs, result))).not.toBe('OK');
    const judged = await code(decide(who.decides, result));
    if (id === 'A10') expect(judged).toBe('A10_LIVE_DECISION_PENDING_OWNER_APPROVAL'); // by design, until the owner names the reviewers
    else if (id === 'A09') expect(judged).toBe('COLLECTION_REVIEW_UNAVAILABLE'); // nothing was requested from this client; judged results: a09DocumentCollection
    else if (NOBODY_CAN_DECIDE.includes(id)) expect(judged).toMatch(/^WORKFORCE_(MAKER_CHECKER|REVIEWER_ROLE)/);
    else { expect(judged).toBe('OK'); expect(await count(`taxguard_audit_log WHERE action = 'AI_WORKFORCE_DECISION_RECORDED' AND metadata->>'advisoryId' = $1 AND actor_uid = $2`, [result.advisory_id, who.decides])).toBe(1); }
    expect(await count('ai_workforce_decisions WHERE advisory_id = $1', [result.advisory_id])).toBe(judged === 'OK' ? 1 : 0);
  });

  it('shows the results about the practice to a second administrator, with their decisions, and to nobody else', async () => {
    const seen = async (uid: string) => listPracticeAgentResults(new PgWorkforceEnvironment(database, session), new SqlWorkforceStore(database), uid);
    await on(database).executeAgent('ag-admin', input('A55')); const [last, ...others] = await seen('ag-admin2');
    expect(last).toMatchObject({ advisory: { agent_id: 'A55', requested_by: 'ag-admin' }, decisions: [], own: false }); expect((await seen('ag-admin'))[0].own).toBe(true);
    expect(await code(decide('ag-admin', last.advisory))).not.toBe('OK'); expect(await code(decide('ag-admin2', last.advisory))).toBe('OK');
    expect((await seen('ag-admin'))[0].decisions).toMatchObject([{ reviewer_uid: 'ag-admin2', decision: last.advisory.permitted_decisions[0] }]);
    for (const r of others) expect(ACTIVE.find(s => s.agent_id === r.advisory.agent_id)!.requires_case_scope).toBe(false);
    // The reviewer may run A57 only among these agents, and sees no other. The rest of the staff see nothing.
    expect([...new Set((await seen('ag-rev')).map(r => r.advisory.agent_id))].every(id => ACTIVE.find(s => s.agent_id === id)!.allowed_roles.includes('senior_reviewer'))).toBe(true);
    for (const uid of ['ag-ops', 'ag-books', 'ag-prep', 'owner-' + C, 'nobody']) expect(await code(seen(uid)), uid).not.toBe('OK');
  });

  it('keeps results and decisions as they were stored', async () => {
    for (const table of ['ai_workforce_advisories', 'ai_workforce_decisions']) { const rows = await count(table, []); expect(rows).toBeGreaterThan(50);
      for (const change of [`UPDATE ${table} SET agent_id = agent_id`, `DELETE FROM ${table}`]) await expect(db.pool.query(change), change).rejects.toThrow(/AI_[A-Z_]*(IMMUTABLE|HISTORY|APPEND)/);
      expect(await count(table, [])).toBe(rows); }
  });

  it('refuses staff whose role a practice cannot assign to a case', async () => {
    await stage(3); for (const uid of ['ag-ops', 'ag-books', 'ag-mgr', 'ag-admin']) expect(await code(on(database).executeAgent(uid, input('A00'))), uid).toBe('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED');
  });
});

describe('each agent, one question at a time', () => {
  const facts: Record<string, Record<string, unknown>> = {}, keep = (id: string, name: string, value: unknown) => { (facts[id] ??= {})[name] = value; };
  const stop = (id: string) => db.pool.query(`INSERT INTO ai_kill_switches(tenant_id, scope, target, agent_id, reason, activated_by) VALUES ($1, 'AGENT', $2, $2, 'Synthetic emergency stop', 'ag-admin') ON CONFLICT (tenant_id, scope, target) DO UPDATE SET enabled = true, deactivated_by = NULL, deactivated_at = NULL`, [T, id]);
  const resume = (id: string) => db.pool.query(`UPDATE ai_kill_switches SET enabled = false, deactivated_by = 'ag-admin', deactivated_at = now() WHERE tenant_id = $1 AND target = $2`, [T, id]);
  const stored = (id: string) => count('ai_workforce_advisories WHERE agent_id = $1', [id]);
  afterAll(() => { if (process.env.AGENT_DEEP_OUT) fs.writeFileSync(process.env.AGENT_DEEP_OUT, JSON.stringify(ACTIVE.map(s => ({ agent: s.agent_id, stages: s.workflow_stages, needsCase: s.requires_case_scope, readsDocuments: s.requires_evidence, ...facts[s.agent_id] })), null, 1) + '\n'); });

  it.each(ACTIVE.map(s => s.agent_id))('%s keeps to its case, year and practice, stores one result of many starts, and obeys the emergency stop', async id => {
    const spec = ACTIVE.find(s => s.agent_id === id)!, who = people(id), before = await stored(id); if (spec.requires_case_scope) await stage(spec.workflow_stages[0]);
    const other = async (over: Record<string, unknown>) => code(on(database).executeAgent(who.runs, input(id, { scope: { ...scope, ...over } })));
    expect(await other({ tenant_id: 'tenantElsewhere' })).not.toBe('OK'); keep(id, 'otherPracticeRefused', true);
    if (spec.requires_case_scope) {
      expect(await other({ tax_year: YEAR - 1 })).not.toBe('OK'); expect(await other({ client_id: 'another-client' })).not.toBe('OK'); expect(await other({ tax_case_id: 'another-case' })).not.toBe('OK');
      expect(await code(on(database).executeAgent('ag-mgr', input(id)))).not.toBe('OK');
      const wrong = Array.from({ length: 18 }, (_, i) => i + 1).find(v => !spec.workflow_stages.includes(v)); if (wrong) { await stage(wrong); expect(await code(on(database).executeAgent(who.runs, input(id)))).toBe('WORKFORCE_STAGE_MISMATCH'); await stage(spec.workflow_stages[0]); }
      keep(id, 'otherYearClientCaseStageRefused', true);
    }
    expect(await stored(id)).toBe(before);
    const same = input(id), answers = await Promise.all(Array.from({ length: 5 }, () => on(database).executeAgent(who.runs, same).then(a => a.advisory_id, (e: { code?: string }) => e.code)));
    const ids = new Set(answers.filter(a => /^[0-9a-f-]{36}$/.test(String(a)))); expect(ids.size, JSON.stringify(answers)).toBe(1); expect(await stored(id)).toBe(before + 1); keep(id, 'fiveStartsAtOnce', '1 result');
    await stop(id); try { expect(await code(on(database).executeAgent(who.runs, input(id)))).toBe('WORKFORCE_KILL_SWITCH_ACTIVE'); } finally { await resume(id); }
    // The stop comes while the agent is at work: nothing is kept.
    const real = new PgWorkforceEnvironment(database, session); let asked = 0; const late = Object.create(real); late.getKillSwitches = async (t: string) => { const state = await real.getKillSwitches(t); if (++asked === 1) await stop(id); return state; };
    try { expect(await code(new WorkforceDispatcher(late, new SqlWorkforceStore(database)).executeAgent(who.runs, input(id)))).toBe('WORKFORCE_KILL_SWITCH_ACTIVE'); } finally { await resume(id); }
    expect(await stored(id)).toBe(before + 1); keep(id, 'emergencyStop', 'before and during the work');
    expect(await code(on(database).executeAgent(who.runs, input(id)))).toBe('OK');
  });

  it.each(ACTIVE.filter(s => s.requires_case_scope).map(s => s.agent_id))('%s keeps nothing when the assignment ends during the work', async id => {
    const spec = ACTIVE.find(s => s.agent_id === id)!, who = people(id), before = await stored(id); await stage(spec.workflow_stages[0]);
    const real = new PgWorkforceEnvironment(database, session); let asked = 0; const ends = Object.create(real); ends.isStaffAssigned = async (a: never, c: never) => (++asked === 1 ? real.isStaffAssigned(a, c) : false);
    expect(await code(new WorkforceDispatcher(ends, new SqlWorkforceStore(database)).executeAgent(who.runs, input(id)))).toBe('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED'); expect(await stored(id)).toBe(before); keep(id, 'assignmentEndsDuringWork', 'nothing kept');
  });

  it('A39 stays reserved and refuses everybody', async () => {
    expect(await code(on(database).executeAgent('ag-admin', { request_id: 'agents-39', agent_id: 'A39', scope, workflow_stage: 13, evidence_source_ids: [], payload: {} } as never))).toBe('AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION'); expect(await stored('A39')).toBe(0);
  });
});

describe('a server that stops in the middle', () => {
  /** The connection is lost at the first statement that matches. */
  const lost = (pattern: RegExp): TransactionalSql => ({ transaction: work => database.transaction(sql => work({ query: async (text: string, params?: unknown[]) => { if (pattern.test(text)) throw new Error('synthetic loss'); return sql.query(text, params as unknown[]); } } as never)) });
  const age = (key: string, minutes: number) => db.pool.query(`UPDATE ai_workforce_jobs SET created_at = now() - $2 * interval '1 minute', updated_at = now() - $2 * interval '1 minute' WHERE idempotency_key = $1`, [key, minutes]);
  const job = async (key: string) => (await db.pool.query('SELECT status, advisory_id FROM ai_workforce_jobs WHERE idempotency_key = $1', [key])).rows[0];
  const results = () => count(`ai_workforce_advisories WHERE agent_id = 'A45'`, []);

  it('stores the result and the end of the job together or not at all', async () => {
    const before = await results(), key = 'agents-lost-1'; expect(await code(on(lost(/UPDATE ai_workforce_jobs/)).executeAgent('ag-prep', input('A45', { idempotency_key: key })))).not.toBe('OK');
    expect(await results()).toBe(before); expect(await job(key)).toEqual({ status: 'PROCESSING', advisory_id: null });
  });

  it('lets the same request finish an abandoned job once, and leaves a running one alone', async () => {
    const key = 'agents-lost-1', before = await results(), again = () => on(database).executeAgent('ag-prep', input('A45', { idempotency_key: key }));
    expect(await code(again())).toBe('WORKFORCE_EXECUTION_IN_PROGRESS'); await age(key, 6);
    const answers = await Promise.all([again(), again(), again()].map(p => p.then(a => a.advisory_id, (e: { code?: string }) => e.code)));
    const done = await job(key); expect(done.status).toBe('COMPLETED'); expect(await results()).toBe(before + 1);
    expect(answers).toContain(done.advisory_id); for (const a of answers) expect([done.advisory_id, 'WORKFORCE_EXECUTION_IN_PROGRESS', '40001', 'WORKFORCE_JOB_CLAIM_CONFLICT']).toContain(a);
    expect((await again()).advisory_id).toBe(done.advisory_id); expect(await results()).toBe(before + 1);
  });

  it('gives the times of a job as exact text, which the check for copies compares', async () => {
    await stage(3); const store = new SqlWorkforceStore(database), service = new A10DuplicateWorkflowService(new PgWorkforceEnvironment(database, session), store);
    const { job: made } = await service.submitDuplicateCheckJob('ag-prep', { request_id: 'agents-times', scope, evidence_source_ids: documents, idempotency_key: 'agents-times' });
    const exact = (await db.pool.query(`SELECT to_char(created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US') AS t FROM ai_workforce_jobs WHERE job_id = $1`, [made.job_id])).rows[0].t;
    for (const read of [made, await store.getJob(T, made.job_id)]) expect(sameA10Instant(read!.created_at, exact + 'Z')).toBe(true);
    const done = await service.processDuplicateCheckJob('ag-prep', T, made.job_id);
    expect(done.job.status).toBe('COMPLETED'); expect(sameA10Instant(done.job.created_at, exact + 'Z')).toBe(true);
    expect((await service.processDuplicateCheckJob('ag-prep', T, made.job_id)).replayed).toBe(true);
  });

  it('does the same for a check for copies', async () => {
    await stage(3); const service = (sql: TransactionalSql) => new A10DuplicateWorkflowService(new PgWorkforceEnvironment(sql, session), new SqlWorkforceStore(sql)), key = 'agents-lost-a10';
    const { job: made } = await service(database).submitDuplicateCheckJob('ag-prep', { request_id: 'agents-a10', scope, evidence_source_ids: documents, idempotency_key: key });
    await db.pool.query(`UPDATE ai_workforce_jobs SET status = 'PROCESSING', metadata_payload = metadata_payload || jsonb_build_object('processing_claim', $2::text) WHERE job_id = $1`, [made.job_id, randomUUID()]);
    expect(await code(service(database).processDuplicateCheckJob('ag-prep', T, made.job_id))).toBe('WORKFORCE_JOB_CLAIM_CONFLICT'); await age(key, 6);
    const { advisory } = await service(database).processDuplicateCheckJob('ag-prep', T, made.job_id); expect(await job(key)).toEqual({ status: 'COMPLETED', advisory_id: advisory.advisory_id });
  });
});
