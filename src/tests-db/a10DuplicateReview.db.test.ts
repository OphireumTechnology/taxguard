import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { DocumentVaultStore } from '../server/taxguard/documents/documentVaultStore';
import { PgGovernanceDatabase, type TransactionalSql } from '../server/ai/governance/SqlGovernanceStore';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { A10DuplicateWorkflowService } from '../server/ai/workforce/a10DuplicateWorkflow';
import { listAuthorizedCaseDocuments } from '../server/ai/workforce/caseDocuments';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';

// A10 on the real schema: PostgreSQL itself reads its SQL here, which the simulated connections of the unit tests do not. Synthetic data only.
const T = 'tenantA10', T2 = 'tenantA10Other', C = 'a10Client', C2 = 'a10Client2', YEAR = 2025;
const DECIDED = 'AI_WORKFORCE_DECISION_RECORDED', RECORDED = 'AI_WORKFORCE_ADVISORY_RECORDED', FLAG = 'TAXGUARD_ALLOW_A10_SYNTHETIC_STAGING_DECISIONS';
let db: TestDatabase, database: PgGovernanceDatabase, a10: A10DuplicateWorkflowService, practice: PracticeStore, cases: CaseStore, vault: DocumentVaultStore;
const caseOf: Record<string, string> = {}, engagementOf: Record<string, string> = {}, tenantOf: Record<string, string> = {}, clientOf: Record<string, string> = {};
const revoked = new Set<string>(), flag = process.env[FLAG]; let n = 0;
const session = async (token: string) => { const [tenant_id, uid] = token.split('/'); return revoked.has(token) ? null : { tenant_id, uid }; };
const service = (sql: TransactionalSql) => new A10DuplicateWorkflowService(new PgWorkforceEnvironment(sql, session), new SqlWorkforceStore(sql));
const scope = (label: string) => ({ tenant_id: tenantOf[label], client_id: clientOf[label], tax_case_id: caseOf[label], tax_year: YEAR });
const token = (label: string, uid: string) => `${tenantOf[label]}/${uid}`;
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.code ?? String(e));
const count = async (table: string, where: string, values: unknown[]) => (await db.pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE ${where}`, values)).rows[0].n as number;
const audits = (action: string) => count('taxguard_audit_log', 'action = $1', [action]);
const results = (label: string) => count('ai_workforce_advisories', 'tenant_id = $1 AND tax_case_id = $2', [tenantOf[label], caseOf[label]]);
const decisions = (id: string) => count('ai_workforce_decisions', 'advisory_id = $1', [id]);

async function openCase(label: string, tenant: string, client: string) {
  tenantOf[label] = tenant; clientOf[label] = client;
  const engagement = engagementOf[label] = (await practice.createEngagement(tenant, client, 'a10-mgr', 'a10-engagement-' + label, { title: 'Synthetic return ' + label, type: 'tax_preparation', taxYears: [YEAR] })).engagementId;
  await practice.setEngagementStatus(tenant, client, 'a10-mgr', engagement, 'active', 1);
  for (const [role, userId] of [['preparer', 'a10-prep'], ['reviewer', 'a10-rev']]) await practice.assign(tenant, client, 'a10-mgr', `a10-assign-${label}-${role}`, { engagementId: engagement, taxYear: YEAR, role, userId, reason: 'Initial staffing' });
  caseOf[label] = (await cases.create(tenant, client, 'a10-mgr', 'a10-case-' + label, { engagementId: engagement, taxYear: YEAR, returnFamily: '1040' })).caseId;
  await db.pool.query('UPDATE taxguard_cases SET active_stage = 3 WHERE tenant_id = $1 AND case_id = $2', [tenant, caseOf[label]]);
}
/** Uploaded as the pages do it: the document names its engagement and year, not its case. */
async function source(label: string, text: string) {
  const [t, c] = [tenantOf[label], clientOf[label]];
  const d = await vault.upload(t, c, 'owner-' + c, { engagementId: engagementOf[label], taxYear: YEAR, category: 'income', fileName: 'synthetic.pdf', mimeType: 'application/pdf', idempotencyKey: 'a10-upload-' + ++n }, Buffer.from('%PDF-1.4\n' + text + '\n%%EOF'));
  await vault.review(t, c, 'a10-mgr', d.documentId, 1, 'approve', 3, 'Synthetic note');
  const listed = await listAuthorizedCaseDocuments(new PgWorkforceEnvironment(database, session), token(label, 'a10-prep'), scope(label));
  const { source_id } = listed.find(x => x.document_id === d.documentId)!;
  return (await db.pool.query('SELECT source_id, document_record_id FROM ai_evidence_sources WHERE source_id = $1', [source_id])).rows[0] as { source_id: string; document_record_id: string };
}
const submit = (label: string, sources: { source_id: string }[], uid = 'a10-prep', over: Record<string, unknown> = {}, on = a10) =>
  on.submitDuplicateCheckJob(token(label, uid), { request_id: 'a10-request-' + ++n, scope: scope(label), evidence_source_ids: sources.map(s => s.source_id), ...over });
const check = async (label: string, sources: { source_id: string }[]) => {
  const { job } = await submit(label, sources, 'a10-prep', { idempotency_key: 'a10-key-' + ++n });
  return a10.processDuplicateCheckJob(token(label, 'a10-prep'), tenantOf[label], job.job_id);
};
const decide = (label: string, advisory: { advisory_id: string; evidence_fingerprint: string }, uid = 'a10-rev', over: Record<string, unknown> = {}, on = a10) =>
  on.recordDuplicateDecision(token(label, uid), { request_id: 'a10-decision-' + ++n, scope: scope(label), advisory_id: advisory.advisory_id, decision: 'ACKNOWLEDGE',
    rationale: 'Synthetic review of the copies.', expected_evidence_fingerprint: advisory.evidence_fingerprint, ...over } as never);
const failing = (pattern: RegExp): TransactionalSql => ({ transaction: work => database.transaction(sql => work({ query: async (text, params) => {
  if (pattern.test(text)) throw new Error('synthetic loss of the connection'); return sql.query(text, params as unknown[]); } } as never)) });

beforeAll(async () => {
  process.env[FLAG] = 'true';
  db = await startDatabase();
  const members = (t: string) => ['practice_manager a10-mgr', 'accountant a10-prep', 'reviewer a10-rev', 'reviewer a10-out'].map(m => { const [role, uid] = m.split(' '); return `('${t}', '${uid}', '${role}', 'active', NULL)`; }).join(',');
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic A10 practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name, status) VALUES ('${T}', '${C}', 'owner-${C}', 'Synthetic Client', 'active'), ('${T}', '${C2}', 'owner-${C2}', 'Second Synthetic Client', 'active'), ('${T2}', '${C}', 'owner-${C}', 'Foreign Synthetic Client', 'active');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ${members(T)}, ${members(T2)}, ('${T}', 'owner-${C}', 'client', 'active', '${C}'), ('${T}', 'owner-${C2}', 'client', 'active', '${C2}'), ('${T2}', 'owner-${C}', 'client', 'active', '${C}')`);
  const rpc = pgRpc(db.pool); practice = new PracticeStore(rpc); cases = new CaseStore(rpc);
  vault = new DocumentVaultStore(rpc, { async put() {}, async signedUrl() { return 'https://storage.invalid'; } } as never, { name: 'synthetic-a10', async scan() { return 'CLEAN'; } } as never);
  database = new PgGovernanceDatabase(db.pool); a10 = service(database);
  for (const [label, tenant, client] of [['one', T, C], ['two', T, C2], ['foreign', T2, C], ['list', T, C2]]) await openCase(label, tenant, client);
}, 240_000);
afterAll(async () => { if (flag === undefined) delete process.env[FLAG]; else process.env[FLAG] = flag; await db?.stop(); });

describe('the documents to choose from', () => {
  const list = (label: string, uid = 'a10-prep', over = {}) => listAuthorizedCaseDocuments(new PgWorkforceEnvironment(database, session), token(label, uid), { ...scope(label), ...over });
  const pending = async (label: string) => (await vault.upload(tenantOf[label], clientOf[label], 'owner-' + clientOf[label], { engagementId: engagementOf[label], taxYear: YEAR, category: 'income', fileName: 'waiting.pdf', mimeType: 'application/pdf', idempotencyKey: 'a10-upload-' + ++n }, Buffer.from('%PDF-1.4\nwaiting ' + n + '\n%%EOF'))).documentId as string;

  it('lists each checked document once, also when many people open the list at the same moment', async () => {
    const waiting = await pending('list'), ready = await pending('list'); await vault.review(T, C2, 'a10-mgr', ready, 1, 'approve', 3, 'Synthetic note');
    const answers = await Promise.all(Array.from({ length: 6 }, () => list('list')));
    for (const a of answers) expect(a).toEqual(answers[0]);
    expect(answers[0]).toMatchObject([{ document_id: ready, document_version: 1, file_name: 'waiting.pdf', category: 'income' }]);
    expect(await count('ai_evidence_sources', 'tax_case_id = $1', [caseOf.list])).toBe(1); expect(JSON.stringify(answers[0])).not.toContain(waiting);
    expect(Object.keys(answers[0][0]).sort()).toEqual(['category', 'document_id', 'document_version', 'file_name', 'source_id']);
    await db.pool.query(`UPDATE taxguard_documents SET quarantine_status = 'QUARANTINED' WHERE tenant_id = $1 AND document_id = $2`, [T, ready]); expect(await list('list')).toEqual([]);
  });

  it('is closed to unassigned staff, clients, other practices and ended sessions', async () => {
    expect(await code(list('one', 'a10-out'))).toBe('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED');
    expect(await code(list('one', 'owner-' + C))).not.toBe('OK');
    expect(await code(list('one', 'a10-prep', { tenant_id: T2 }))).toBe('WORKFORCE_CROSS_TENANT_DENIED');
    expect(await code(list('one', 'a10-prep', { client_id: C2 }))).toBe('WORKFORCE_CASE_NOT_FOUND');
    revoked.add(token('one', 'a10-prep')); const out = await code(list('one')); revoked.delete(token('one', 'a10-prep')); expect(out).toBe('WORKFORCE_AUTH_REQUIRED');
  });

  it('is protected by the database too: a document of another engagement or case is refused', async () => {
    const other = await pending('two'), enter = (label: string) => db.pool.query(`INSERT INTO ai_evidence_sources(tenant_id, client_id, tax_case_id, tax_year, case_record_id, evidence_type, document_record_id, document_version, source_reference, source_hash)
      SELECT c.tenant_id, c.client_id, c.case_id, c.tax_year, c.id, 'DOCUMENT', d.id, d.version, 'x', d.hash FROM taxguard_cases c, taxguard_documents d WHERE c.case_id = $1 AND d.document_id = $2`, [caseOf[label], other]).then(() => 'OK', (e: Error) => e.message);
    for (const label of ['one', 'list', 'foreign']) expect(await enter(label), label).toBe('AI_DOCUMENT_SCOPE_MISMATCH');
    await db.pool.query('UPDATE taxguard_documents SET case_id = $1 WHERE document_id = $2', [caseOf.list, other]); expect(await enter('two')).toBe('AI_DOCUMENT_SCOPE_MISMATCH');
  });
});

describe('finding copies', () => {
  it('names every copy and leaves documents with other content out, whatever the order', async () => {
    const [a, b, other, a2] = [await source('one', 'wages'), await source('one', 'interest'), await source('one', 'rent'), await source('one', 'wages')], b2 = await source('one', 'interest');
    for (const list of [[a, b, other, a2, b2], [b2, a2, other, b, a]]) {
      const { advisory } = await check('one', list);
      const groups = (advisory.structured_data.duplicate_groups as { document_record_ids: string[] }[]).map(g => [...g.document_record_ids].sort()).sort();
      expect(groups).toEqual([[a, a2], [b, b2]].map(g => g.map(d => d.document_record_id).sort()).sort());
      expect(JSON.stringify(advisory.findings)).not.toContain(other.document_record_id);
      expect(advisory).toMatchObject({ human_review_required: true, authoritative_mutation: false, structured_data: { duplicate_group_count: 2, fraud_assessed: false, document_deletion_performed: false } });
    }
    expect((await check('one', [a, b, other])).advisory.structured_data).toMatchObject({ duplicate_group_count: 0 });
  });

  it('gives a result the reviewer can judge, also through the general agent start', async () => {
    const list = [await source('two', 'copy'), await source('two', 'copy')], env = new PgWorkforceEnvironment(database, session), store = new SqlWorkforceStore(database);
    const advisory = await new WorkforceDispatcher(env, store).executeAgent(token('two', 'a10-prep'), { request_id: 'general', idempotency_key: 'a10-general-1', agent_id: 'A10', scope: scope('two'), workflow_stage: 3, evidence_source_ids: list.map(s => s.source_id), payload: {} });
    expect((await store.getAdvisory(T, advisory.advisory_id))!.structured_data).toEqual(advisory.structured_data);
    expect(await code(decide('two', advisory))).toBe('OK');
  });
});

describe('repeated and simultaneous requests', () => {
  it('processes the same request once and different requests separately', async () => {
    const list = [await source('one', 'same'), await source('one', 'same')], before = await results('one'), same = { request_id: 'a10-same', idempotency_key: 'a10-same-key' };
    const sent = await Promise.allSettled(Array.from({ length: 6 }, () => submit('one', list, 'a10-prep', same)));
    const jobs = sent.flatMap(s => s.status === 'fulfilled' ? [s.value.job.job_id] : []); expect(new Set(jobs).size).toBe(1);
    const runs = await Promise.allSettled(Array.from({ length: 5 }, () => a10.processDuplicateCheckJob(token('one', 'a10-prep'), T, jobs[0])));
    expect(await results('one')).toBe(before + 1);
    const again = await a10.processDuplicateCheckJob(token('one', 'a10-prep'), T, jobs[0]); expect(again.replayed).toBe(true);
    for (const r of runs) if (r.status === 'fulfilled') expect(r.value.advisory.advisory_id).toBe(again.advisory.advisory_id);
    await check('one', list); expect(await results('one')).toBe(before + 2);
  });

  it('keeps nothing when saving fails, and can be asked again', async () => {
    const list = [await source('one', 'broken'), await source('one', 'broken')], before = [await results('one'), await audits(RECORDED)];
    for (const pattern of [/INSERT INTO ai_workforce_advisories/, /INSERT INTO taxguard_audit_log/]) {
      const { job } = await submit('one', list, 'a10-prep', { idempotency_key: 'a10-broken-' + ++n });
      expect(await code(service(failing(pattern)).processDuplicateCheckJob(token('one', 'a10-prep'), T, job.job_id))).not.toBe('OK');
      expect([await results('one'), await audits(RECORDED)]).toEqual(before);
    }
    await check('one', list); expect([await results('one'), await audits(RECORDED)]).toEqual([before[0] + 1, before[1] + 1]);
  });
});

describe('who may use it', () => {
  it('refuses unassigned staff, other clients, other practices, foreign sources and ended sessions without leaving anything', async () => {
    const mine = [await source('one', 'mine'), await source('one', 'mine')], foreign = await source('foreign', 'mine'), second = await source('two', 'mine');
    const before = [await count('ai_workforce_jobs', 'true', []), await results('one'), await audits(RECORDED)];
    expect(await code(submit('one', mine, 'a10-out'))).toBe('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED');
    expect(await code(submit('one', mine, 'a10-prep', { scope: { ...scope('one'), client_id: C2 } }))).toBe('WORKFORCE_CASE_NOT_FOUND');
    expect(await code(a10.submitDuplicateCheckJob(`${T2}/a10-prep`, { request_id: 'x', scope: scope('one'), evidence_source_ids: mine.map(s => s.source_id) }))).toBe('WORKFORCE_CROSS_TENANT_DENIED');
    for (const stranger of [foreign, second, { source_id: randomUUID() }]) expect(await code(submit('one', [mine[0], stranger]))).toMatch(/^WORKFORCE_EVIDENCE/);
    revoked.add(token('one', 'a10-prep')); const signedOut = await code(submit('one', mine)); revoked.delete(token('one', 'a10-prep')); expect(signedOut).toBe('WORKFORCE_AUTH_REQUIRED');
    expect([await count('ai_workforce_jobs', 'true', []), await results('one'), await audits(RECORDED)]).toEqual(before);
    const { advisory } = await check('one', mine);
    expect(await code(a10.getCaseDuplicateAdvisories(`${T2}/a10-rev`, scope('one')))).toBe('WORKFORCE_CROSS_TENANT_DENIED');
    expect(await code(decide('foreign', advisory))).toBe('WORKFORCE_ADVISORY_NOT_FOUND');
  });
});

describe('the independent review', () => {
  it('belongs to the assigned reviewer alone and is saved once, exactly, with one audit entry', async () => {
    const { advisory } = await check('one', [await source('one', 'review'), await source('one', 'review')]), events = await audits(DECIDED);
    for (const uid of ['a10-prep', 'a10-out', 'a10-mgr']) expect(await code(decide('one', advisory, uid)), uid).not.toBe('OK');
    process.env[FLAG] = 'false'; const closed = await code(decide('one', advisory)); process.env[FLAG] = 'true'; expect(closed).toBe('A10_LIVE_DECISION_PENDING_OWNER_APPROVAL');
    expect([await decisions(advisory.advisory_id), await audits(DECIDED)]).toEqual([0, events]);
    const both = await Promise.all([code(decide('one', advisory)), code(decide('one', advisory, 'a10-rev', { decision: 'ESCALATE' }))]);
    expect(both.filter(c => c === 'OK'), both.join()).toHaveLength(1);
    expect([await decisions(advisory.advisory_id), await audits(DECIDED)]).toEqual([1, events + 1]);
    const shown = (await a10.getCaseDuplicateAdvisories(token('one', 'a10-rev'), scope('one'))).find(i => i.advisory.advisory_id === advisory.advisory_id)!;
    expect(shown).toMatchObject({ stale_evidence: false, decisions: [{ reviewer_uid: 'a10-rev', rationale: 'Synthetic review of the copies.' }] });
    const entry = (await db.pool.query(`SELECT actor_uid, metadata FROM taxguard_audit_log WHERE action = $1 AND metadata->>'advisoryId' = $2`, [DECIDED, advisory.advisory_id])).rows;
    expect(entry).toMatchObject([{ actor_uid: 'a10-rev', metadata: { clientId: C, agentId: 'A10' } }]); expect(JSON.stringify(entry)).not.toContain('Synthetic review');
  });

  it('answers a repeated request with the saved decision and does not write again', async () => {
    const { advisory } = await check('one', [await source('one', 'repeat'), await source('one', 'repeat')]), request = { request_id: 'a10-decision-same' }, events = await audits(DECIDED);
    const first = await decide('one', advisory, 'a10-rev', request);
    expect(await decide('one', advisory, 'a10-rev', request)).toEqual(first);
    expect(await code(decide('one', advisory, 'a10-rev', { ...request, decision: 'DISMISS' }))).not.toBe('OK');
    expect([await decisions(advisory.advisory_id), await audits(DECIDED)]).toEqual([1, events + 1]);
  });

  it('keeps no decision without its audit entry, and none on a document that changed', async () => {
    const list = [await source('one', 'changed'), await source('one', 'changed')], { advisory } = await check('one', list), events = await audits(DECIDED);
    expect(await code(decide('one', advisory, 'a10-rev', {}, service(failing(/INSERT INTO taxguard_audit_log/))))).not.toBe('OK');
    expect([await decisions(advisory.advisory_id), await audits(DECIDED)]).toEqual([0, events]);
    await db.pool.query(`UPDATE taxguard_documents SET quarantine_status = 'QUARANTINED' WHERE id = $1`, [list[0].document_record_id]);
    expect(await code(decide('one', advisory))).toBe('STALE_EVIDENCE_CONFLICT');
    const shown = (await a10.getCaseDuplicateAdvisories(token('one', 'a10-rev'), scope('one'))).find(i => i.advisory.advisory_id === advisory.advisory_id)!;
    expect(shown).toMatchObject({ stale_evidence: true, live_decision_available: false, decisions: [], advisory: { findings: [], evidence_pins: [] } });
    expect(await decisions(advisory.advisory_id)).toBe(0);
  });
});
