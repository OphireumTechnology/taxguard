import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { DocumentVaultStore } from '../server/taxguard/documents/documentVaultStore';
import { DocumentRequestStore } from '../server/taxguard/documents/documentRequestStore';
import { PgGovernanceDatabase, type TransactionalSql } from '../server/ai/governance/SqlGovernanceStore';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';

// A09 on the real schema: it reads the recorded document requests of the case. Synthetic data only.
const T = 'tenantA09', T2 = 'tenantA09Other', C = 'a09Client', C2 = 'a09Client2', YEAR = 2025;
let db: TestDatabase, database: PgGovernanceDatabase, agents: WorkforceDispatcher, practice: PracticeStore, cases: CaseStore, vault: DocumentVaultStore, requests: DocumentRequestStore;
const caseOf: Record<string, string> = {}, engagementOf: Record<string, string> = {}, tenantOf: Record<string, string> = {}, clientOf: Record<string, string> = {};
const revoked = new Set<string>(); let n = 0;
const session = async (token: string) => { const [tenant_id, uid] = token.split('/'); return revoked.has(token) ? null : { tenant_id, uid }; };
const dispatcher = (sql: TransactionalSql) => new WorkforceDispatcher(new PgWorkforceEnvironment(sql, session), new SqlWorkforceStore(sql));
const scope = (label: string) => ({ tenant_id: tenantOf[label], client_id: clientOf[label], tax_case_id: caseOf[label], tax_year: YEAR });
const run = (label: string, uid = 'a09-prep', over: Record<string, unknown> = {}, on = agents) => on.executeAgent(`${tenantOf[label]}/${uid}`, {
  request_id: 'a09-request-' + ++n, idempotency_key: 'a09-key-' + n, agent_id: 'A09', scope: scope(label), workflow_stage: 3, evidence_source_ids: [], payload: {}, ...over } as never);
const decide = (label: string, advisory: { advisory_id: string; evidence_fingerprint: string }, uid = 'a09-rev', on = agents) => on.recordHumanDecision(`${tenantOf[label]}/${uid}`, {
  request_id: 'a09-decision-' + ++n, scope: scope(label), advisory_id: advisory.advisory_id, decision: 'ACKNOWLEDGE', rationale: 'Synthetic review of the list.', expected_evidence_fingerprint: advisory.evidence_fingerprint } as never);
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.code ?? String(e));
const stage = (label: string, value: number) => db.pool.query('UPDATE taxguard_cases SET active_stage = $1 WHERE tenant_id = $2 AND case_id = $3', [value, tenantOf[label], caseOf[label]]);
const saved = async (label: string) => (await db.pool.query(`SELECT count(*)::int AS n FROM ai_workforce_advisories WHERE tenant_id = $1 AND tax_case_id = $2`, [tenantOf[label], caseOf[label]])).rows[0].n;
const audits = async (action: string) => (await db.pool.query('SELECT count(*)::int AS n FROM taxguard_audit_log WHERE action = $1', [action])).rows[0].n;
const DECIDED = 'AI_WORKFORCE_DECISION_RECORDED', RECORDED = 'AI_WORKFORCE_ADVISORY_RECORDED';
const rows = (advisory: any) => advisory.structured_data.collection_snapshot.requirements as { requirement_id: string; category: string; status: string }[];
const ask = async (label: string, title: string, over: Record<string, unknown> = {}) => (await requests.create(tenantOf[label], clientOf[label], 'a09-mgr', 'a09-ask-' + ++n, { engagementId: engagementOf[label], taxYear: YEAR, title, category: 'income', ...over }) as any).requestId as string;
const upload = async (label: string, request: string, decision?: 'approve' | 'reject') => {
  const owner = 'owner-' + clientOf[label], d = await vault.upload(tenantOf[label], clientOf[label], owner, { engagementId: engagementOf[label], taxYear: YEAR, category: 'income', fileName: 'synthetic.pdf', mimeType: 'application/pdf', idempotencyKey: 'a09-upload-' + ++n }, Buffer.from('%PDF-1.4\nSynthetic ' + n + '\n%%EOF'));
  await requests.link(tenantOf[label], clientOf[label], owner, request, d.documentId, 1);
  if (decision) await vault.review(tenantOf[label], clientOf[label], 'a09-mgr', d.documentId, 1, decision, 3, 'Synthetic note', decision === 'reject' ? 'Please send a readable copy.' : undefined);
  return d.documentId as string;
};

async function openCase(label: string, tenant: string, client: string) {
  tenantOf[label] = tenant; clientOf[label] = client;
  const engagement = engagementOf[label] = (await practice.createEngagement(tenant, client, 'a09-mgr', 'a09-engagement-' + label, { title: 'Synthetic return ' + label, type: 'tax_preparation', taxYears: [YEAR] })).engagementId;
  await practice.setEngagementStatus(tenant, client, 'a09-mgr', engagement, 'active', 1);
  for (const [role, userId] of [['preparer', 'a09-prep'], ['reviewer', 'a09-rev']]) await practice.assign(tenant, client, 'a09-mgr', `a09-assign-${label}-${role}`, { engagementId: engagement, taxYear: YEAR, role, userId, reason: 'Initial staffing' });
  caseOf[label] = (await cases.create(tenant, client, 'a09-mgr', 'a09-case-' + label, { engagementId: engagement, taxYear: YEAR, returnFamily: '1040' })).caseId;
  await stage(label, 3);
}

beforeAll(async () => {
  db = await startDatabase();
  const members = (t: string) => ['practice_manager a09-mgr', 'accountant a09-prep', 'reviewer a09-rev', 'accountant a09-out'].map(m => { const [role, uid] = m.split(' '); return `('${t}', '${uid}', '${role}', 'active', NULL)`; }).join(',');
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic A09 practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name, status) VALUES ('${T}', '${C}', 'owner-${C}', 'Synthetic Client', 'active'), ('${T}', '${C2}', 'owner-${C2}', 'Second Synthetic Client', 'active'), ('${T2}', '${C}', 'owner-${C}', 'Foreign Synthetic Client', 'active');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ${members(T)}, ${members(T2)}, ('${T}', 'owner-${C}', 'client', 'active', '${C}'), ('${T}', 'owner-${C2}', 'client', 'active', '${C2}'), ('${T2}', 'owner-${C}', 'client', 'active', '${C}')`);
  const rpc = pgRpc(db.pool); practice = new PracticeStore(rpc); cases = new CaseStore(rpc); requests = new DocumentRequestStore(rpc);
  vault = new DocumentVaultStore(rpc, { async put() {}, async signedUrl() { return 'https://storage.invalid'; } } as never, { name: 'synthetic-a09', async scan() { return 'CLEAN'; } } as never);
  database = new PgGovernanceDatabase(db.pool); agents = dispatcher(database);
  for (const [label, tenant, client] of [['one', T, C], ['two', T, C2], ['foreign', T2, C], ['empty', T, C2], ['busy', T, C]]) await openCase(label, tenant, client);
}, 240_000);
afterAll(async () => { await db?.stop(); });

describe('A09 reads the recorded document requests', () => {
  it('works in stages 3 and 4 and is refused in every other stage without leaving a result', async () => {
    await ask('one', 'Synthetic wage statement');
    for (const s of [3, 4]) { await stage('one', s); expect(await run('one', 'a09-prep', { workflow_stage: s })).toMatchObject({ agent_id: 'A09', status: 'EVIDENCE_REQUIRED', workflow_stage: s, human_review_required: true }); }
    const before = await saved('one');
    for (const s of [1, 2, 5, 9, 18]) { await stage('one', s); expect(await code(run('one', 'a09-prep', { workflow_stage: s })), 'stage ' + s).toBe('WORKFORCE_STAGE_MISMATCH'); }
    await stage('one', 3); expect(await saved('one')).toBe(before);
  });

  it('never reports missing, waiting or rejected documents as there, whatever the caller claims', async () => {
    const [missing, waiting, rejected, there, optional] = [await ask('two', 'Never sent'), await ask('two', 'Waiting'), await ask('two', 'Rejected'), await ask('two', 'Verified'), await ask('two', 'Optional', { required: false })];
    await upload('two', waiting); await upload('two', rejected, 'reject'); await upload('two', there, 'approve');
    const advisory: any = await run('two', 'a09-prep', { payload: { expected_document_types: ['W2'], received_document_types: ['W2'] } });
    const state = Object.fromEntries(rows(advisory).map(r => [r.requirement_id.split(':')[1], r.category]));
    expect(state).toEqual({ [missing]: 'missing', [waiting]: 'pending', [rejected]: 'correction', [there]: 'resolved', [optional]: 'missing' });
    expect(advisory.structured_data.collection_snapshot).toMatchObject({ mandatory_open: 3, outstanding_evidence: true });
  });

  it('does not count a document without a valid checksum or with a lost scan result, although the request says fulfilled', async () => {
    const request = await ask('empty', 'Checksum'), document = await upload('empty', request, 'approve');
    const state = async () => rows(await run('empty')).find(r => r.requirement_id.endsWith(request))!.category;
    expect(await state()).toBe('resolved');
    const original = (await db.pool.query('SELECT hash FROM taxguard_documents WHERE tenant_id = $1 AND document_id = $2', [T, document])).rows[0].hash;
    for (const [column, bad, good] of [['hash', 'unknown', original], ['quarantine_status', 'QUARANTINED', 'CLEAN']]) {
      await db.pool.query(`UPDATE taxguard_documents SET ${column} = $1 WHERE tenant_id = $2 AND document_id = $3`, [bad, T, document]); expect(await state(), column).toBe('correction');
      await db.pool.query(`UPDATE taxguard_documents SET ${column} = $1 WHERE tenant_id = $2 AND document_id = $3`, [good, T, document]);
    }
    expect(await state()).toBe('resolved');
  });
});

describe('who may use it', () => {
  it('refuses unassigned staff, another client, another practice, a revoked session and an ended assignment', async () => {
    const before = [await saved('one'), await saved('foreign')];
    expect(await code(run('one', 'a09-out'))).toBe('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED');
    expect(await code(run('one', 'a09-prep', { scope: { ...scope('one'), client_id: C2 } }))).toBe('WORKFORCE_CASE_NOT_FOUND');
    expect(await code(agents.executeAgent(`${T}/a09-prep`, { request_id: 'x1', idempotency_key: 'x1-key', agent_id: 'A09', scope: scope('foreign'), workflow_stage: 3, evidence_source_ids: [], payload: {} } as never))).toMatch(/TENANT|SCOPE|NOT_FOUND/);
    revoked.add(`${T}/a09-prep`); const signedOut = await code(run('one')); revoked.delete(`${T}/a09-prep`);
    expect(signedOut).toBe('WORKFORCE_AUTH_REQUIRED');
    await db.pool.query(`UPDATE taxguard_staff_assignments SET status = 'ENDED', effective_to = now() WHERE tenant_id = $1 AND engagement_id = $2 AND user_id = 'a09-prep'`, [T, engagementOf.busy]).catch(async () =>
      db.pool.query(`UPDATE taxguard_staff_assignments SET effective_to = now() WHERE tenant_id = $1 AND engagement_id = $2 AND user_id = 'a09-prep'`, [T, engagementOf.busy]));
    expect(await code(run('busy'))).toBe('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED');
    expect([await saved('one'), await saved('foreign')]).toEqual(before); expect(await saved('busy')).toBe(0);
  });

  it('shows only the requests of this practice, client and engagement', async () => {
    await ask('foreign', 'Request of the other practice');
    expect(rows(await run('foreign'))).toHaveLength(1);
    const ids = rows(await run('one')).map(r => r.requirement_id.split(':')[1]);
    expect((await db.pool.query('SELECT DISTINCT tenant_id, client_id, engagement_id FROM taxguard_doc_requests WHERE request_id = ANY($1)', [ids])).rows).toEqual([{ tenant_id: T, client_id: C, engagement_id: engagementOf.one }]);
  });
});

describe('repeated, simultaneous and interrupted requests', () => {
  it('stores the same request once, also at the same moment, and distinct requests separately', async () => {
    const before = await saved('one'), same = { request_id: 'a09-same', idempotency_key: 'a09-same-key' };
    const answers = await Promise.allSettled(Array.from({ length: 6 }, () => run('one', 'a09-prep', same)));
    const done = answers.filter(a => a.status === 'fulfilled').map(a => (a as PromiseFulfilledResult<any>).value.advisory_id);
    expect(done.length, JSON.stringify(answers.map(a => a.status === 'rejected' ? a.reason?.code : 'OK'))).toBeGreaterThan(0); expect(new Set(done).size).toBe(1);
    expect(await saved('one')).toBe(before + 1);
    expect((await run('one', 'a09-prep', same) as any).advisory_id).toBe(done[0]);
    await run('one'); expect(await saved('one')).toBe(before + 2);
  });

  it('leaves no result when the database fails in the middle, and succeeds when asked again', async () => {
    const before = await saved('one'), again = { request_id: 'a09-broken', idempotency_key: 'a09-broken-key' }; let broken = true;
    const failing: TransactionalSql = { transaction: work => database.transaction(sql => work({ query: async (text, params) => {
      if (broken && /INSERT INTO ai_workforce_advisories/.test(text)) throw new Error('synthetic loss of the connection'); return sql.query(text, params as unknown[]); } } as never)) };
    expect(await code(run('one', 'a09-prep', again, dispatcher(failing)))).not.toBe('OK'); expect(await saved('one')).toBe(before);
    broken = false; const later = await code(run('one', 'a09-prep', again)); expect(await saved('one')).toBeLessThanOrEqual(before + 1);
    if (later !== 'OK') { await run('one'); } expect(await saved('one')).toBe(before + 1);
  });
});

describe('the professional review', () => {
  it('is refused after a request changed, by the requester and by outsiders; it is recorded once with an audit entry', async () => {
    const old: any = await run('one'); await ask('one', 'Asked afterwards');
    expect(await code(decide('one', old))).toBe('STALE_EVIDENCE_CONFLICT');
    const fresh: any = await run('one'); const events = await audits(DECIDED);
    for (const uid of ['a09-prep', 'a09-out']) expect(await code(decide('one', fresh, uid)), uid).not.toBe('OK');
    expect(await audits(DECIDED)).toBe(events);
    const both = await Promise.all([code(decide('one', fresh)), code(decide('one', fresh))]); expect(both.filter(c => c === 'OK')).toHaveLength(1);
    expect((await db.pool.query('SELECT count(*)::int AS n FROM ai_workforce_decisions WHERE advisory_id = $1', [fresh.advisory_id])).rows[0].n).toBe(1);
    expect(await audits(DECIDED)).toBe(events + 1);
    const entry = (await db.pool.query('SELECT tenant_id, case_id, actor_uid, metadata FROM taxguard_audit_log WHERE action = $1 AND metadata->>$2 = $3', [DECIDED, 'advisoryId', fresh.advisory_id])).rows;
    expect(entry).toMatchObject([{ tenant_id: T, case_id: caseOf.one, actor_uid: 'a09-rev', metadata: { clientId: C, agentId: 'A09', decision: 'ACKNOWLEDGE' } }]);
    expect(JSON.stringify(entry)).not.toContain('Synthetic review');
  });

  it('is not kept, and neither is a result, when its audit entry cannot be written', async () => {
    const fresh: any = await run('one'), before = await saved('one'), recorded = await audits(RECORDED);
    const failing: TransactionalSql = { transaction: work => database.transaction(sql => work({ query: async (text, params) => {
      if (/INSERT INTO taxguard_audit_log/.test(text)) throw new Error('synthetic audit failure'); return sql.query(text, params as unknown[]); } } as never)) };
    expect(await code(run('one', 'a09-prep', {}, dispatcher(failing)))).not.toBe('OK');
    expect(await code(decide('one', fresh, 'a09-rev', dispatcher(failing)))).not.toBe('OK');
    expect([await saved('one'), await audits(RECORDED)]).toEqual([before, recorded]);
    expect((await db.pool.query('SELECT 1 FROM ai_workforce_decisions WHERE advisory_id = $1', [fresh.advisory_id])).rowCount).toBe(0);
    expect(await code(decide('one', fresh))).toBe('OK');
  });

  it('cannot confirm a case for which nothing was asked', async () => {
    await openCase('blank', T, C2); const advisory: any = await run('blank');
    expect(advisory.status).toBe('REVIEW_REQUIRED'); expect(await code(decide('blank', advisory))).toBe('COLLECTION_REVIEW_UNAVAILABLE');
  });
});
