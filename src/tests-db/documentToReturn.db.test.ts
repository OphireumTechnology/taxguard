import express from 'express';
import { createHash } from 'node:crypto';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { DocumentVaultStore } from '../server/taxguard/documents/documentVaultStore';
import { PgGovernanceDatabase } from '../server/ai/governance/SqlGovernanceStore';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';
import { listAuthorizedCaseDocuments } from '../server/ai/workforce/caseDocuments';
import { createTaxEngineRouter } from '../server/routes/taxEngine.routes';
import { TaxEngineStore } from '../server/taxguard/taxEngine/taxEngineStore';
import { syntheticRuleSet, SYNTHETIC_SOURCE_ID } from '../server/taxguard/taxEngine/syntheticFixtures';

// One file, followed from the upload by the client to a line of a draft return, through every real step on PostgreSQL:
// quarantine, comparison of the bytes, classification, text recognition, agents, the review by a person, an accepted fact,
// calculation, conclusion, form line and draft. Each step is tested by itself elsewhere; here none is replaced by a
// row written into a table. The scanner and the text recognition answer as a provider would. Synthetic data, no tax law.
const T = 'tenantChain', T2 = 'tenantChainOther', C = 'chainClient', YEAR = 2025, PDF = (text: string) => Buffer.from(`%PDF-1.4\n${text}\n%%EOF`), sha = (b: Buffer) => createHash('sha256').update(b).digest('hex');
const roles: Record<string, string> = { 'ch-mgr': 'practice_manager', 'ch-prep': 'accountant', 'ch-rev': 'senior_reviewer', 'ch-out': 'accountant' };
const files = new Map<string, Buffer>(); let verdict: 'CLEAN' | 'INFECTED' | null = 'CLEAN';
let db: TestDatabase, vault: DocumentVaultStore, database: PgGovernanceDatabase, server: Server, origin = '', user: any = null, engagementId = '', caseId = '', ruleSetId = '', formRuleId = '', templateId = '', w2 = '', fieldId = '', runId = '', returnId = '', n = 0;
const as = (uid: string) => { user = { id: uid, role: roles[uid], tenantId: T, status: 'active' }; };
const tax = (uid: string, path: string, body?: unknown) => { as(uid); return fetch(origin + '/tax' + path, { method: body === undefined ? 'GET' : 'POST', headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async r => ({ status: r.status, body: await r.json() as any })); };
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: { code?: string }) => e?.code ?? String(e));
const upload = (text: string, over: Record<string, unknown> = {}, actor = 'ch-client') => vault.upload(T, C, actor, { engagementId, taxYear: YEAR, category: 'income', fileName: 'w2.pdf', mimeType: 'application/pdf', idempotencyKey: 'chain-upload-' + ++n, ...over }, PDF(text));
const current = async (id: string) => (await db.pool.query('SELECT version, status, quarantine_status AS q, hash, row_version AS rv, storage_path AS path FROM taxguard_documents WHERE tenant_id = $1 AND document_id = $2 ORDER BY version DESC LIMIT 1', [T, id])).rows[0];
const review = async (id: string, decision = 'approve') => { const d = await current(id); return vault.review(T, C, 'ch-rev', id, d.version, decision, d.rv, 'Synthetic note', decision === 'approve' ? undefined : 'Please send the current page.'); };
const session = async (token: string) => ({ tenant_id: T, uid: token }), scope = () => ({ tenant_id: T, client_id: C, tax_case_id: caseId, tax_year: YEAR });
const environment = () => new PgWorkforceEnvironment(database, session), sources = (who = 'ch-prep') => listAuthorizedCaseDocuments(environment(), who, scope());
const agent = async (id: string, who = 'ch-prep', evidence?: string[]) => new WorkforceDispatcher(environment(), new SqlWorkforceStore(database)).executeAgent(who, { request_id: 'chain-' + ++n, agent_id: id, scope: scope(), workflow_stage: 3,
  evidence_source_ids: evidence ?? (await sources()).map(d => d.source_id), payload: {}, idempotency_key: 'chain-key-' + ++n } as never);
const calculate = (value: string, ref: string, who = 'ch-prep') => tax(who, `/cases/${caseId}/runs`, { ruleSetId, inputs: [{ factPath: 'synthetic.income_a', value, evidenceIds: [ref] }] });

beforeAll(async () => {
  db = await startDatabase(); database = new PgGovernanceDatabase(db.pool); const rpc = pgRpc(db.pool), practice = new PracticeStore(rpc);
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic chain practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name, status) VALUES ('${T}', '${C}', 'ch-client', 'Synthetic Client', 'active');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ${Object.entries(roles).map(([uid, role]) => `('${T}', '${uid}', '${role}', 'active', NULL)`).join(', ')}, ('${T}', 'ch-client', 'client', 'active', '${C}'), ('${T2}', 'ch-foreign', 'practice_manager', 'active', NULL)`);
  engagementId = (await practice.createEngagement(T, C, 'ch-mgr', 'chain-engagement-1', { title: 'Synthetic return', type: 'tax_preparation', taxYears: [YEAR] })).engagementId;
  await practice.setEngagementStatus(T, C, 'ch-mgr', engagementId, 'active', 1);
  for (const [role, userId] of [['preparer', 'ch-prep'], ['reviewer', 'ch-rev']]) await practice.assign(T, C, 'ch-mgr', 'chain-assign-' + role, { engagementId, taxYear: YEAR, role, userId, reason: 'Synthetic staffing' });
  caseId = (await new CaseStore(rpc).create(T, C, 'ch-mgr', 'chain-case-1', { engagementId, taxYear: YEAR, returnFamily: '1040' }) as any).caseId; await db.pool.query('UPDATE taxguard_cases SET active_stage = 3 WHERE case_id = $1', [caseId]);
  vault = new DocumentVaultStore(rpc, { async put(path, bytes) { files.set(path, bytes); }, async read(path) { return files.get(path)!; } }, { name: 'synthetic-scanner', async scan() { if (!verdict) throw new Error('scanner is down'); return verdict; } },
    { name: 'synthetic-ocr', async extract(bytes) { const wages = /wages ([\d.]+)/.exec(bytes.toString())?.[1]; return wages ? [{ fieldKey: 'w2.box1_wages', value: wages, confidence: 0.9 }] : []; } });
  const app = express(); app.use('/tax', createTaxEngineRouter({ store: () => new TaxEngineStore(rpc), authenticate: (req: any, _res, next) => { req.user = user; next(); } }));
  server = createServer(app); await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); origin = 'http://127.0.0.1:' + (server.address() as AddressInfo).port;
  // Approved synthetic rules, by the same two people a practice would need.
  const ok = async (p: Promise<{ status: number; body: any }>) => { const r = await p; expect(r.status, JSON.stringify(r.body)).toBeLessThan(300); return r.body; };
  await ok(tax('ch-prep', '/sources', { sourceId: SYNTHETIC_SOURCE_ID, jurisdiction: 'state', jurisdictionCode: 'ZZ', authorityType: 'synthetic_test', title: 'Synthetic fixture source (not tax law)', issuer: 'Synthetic test issuer', citation: 'Synthetic fixture', taxYears: [YEAR] }));
  await ok(tax('ch-rev', `/sources/${SYNTHETIC_SOURCE_ID}/verify`, { documentSha256: 'a'.repeat(64) }));
  ruleSetId = (await ok(tax('ch-prep', '/rule-sets', { definition: syntheticRuleSet() }))).ruleSetId;
  for (const [filingStatus, expected] of [[undefined, { synthetic_base: '4000.00', synthetic_amount: '290.00' }], ['synthetic_joint', { synthetic_base: '3000.00', synthetic_amount: '217.50' }]] as const)
    await ok(tax('ch-prep', `/rule-sets/${ruleSetId}/tests`, { name: 'Synthetic example ' + (filingStatus ?? 'single'), sourceId: SYNTHETIC_SOURCE_ID, citation: 'Synthetic fixture example', ...(filingStatus ? { filingStatus } : {}), inputs: [{ factPath: 'synthetic.income_a', value: '5000.00', evidenceIds: ['doc:rule-test-fixture'] }], expected }));
  await ok(tax('ch-prep', `/rule-sets/${ruleSetId}/run-tests`, {})); await ok(tax('ch-prep', `/rule-sets/${ruleSetId}/submit`, {})); await ok(tax('ch-rev', `/rule-sets/${ruleSetId}/approve`, {}));
  await db.pool.query(`INSERT INTO taxguard_tax_professional_eligibility(tenant_id, person_uid, credential_type, credential_reference, issuing_jurisdiction, scope_jurisdictions, valid_from, expires_on, verified_by, verification_reference) VALUES ($1, 'ch-rev', 'CPA', 'synthetic-licence-ref', 'NY', ARRAY['US'], '2025-01-01', '2099-12-31', 'ch-owner', 'synthetic-registry-lookup')`, [T]);
  for (const fn of ['FORM_RULE_APPROVAL', 'RETURN_TEMPLATE_APPROVAL']) await db.pool.query(`INSERT INTO taxguard_tax_approval_policies(tenant_id, function_code, policy_version, requires_eligibility, requires_designation, requires_case_assignment, accepted_credentials, eligibility_text, approved_by) VALUES ($1, $2, 1, true, true, false, ARRAY['CPA'], 'Synthetic policy for tests: verified CPA with a designation.', 'ch-owner')`, [T, fn])
    .then(() => db.pool.query(`INSERT INTO taxguard_tax_function_designations(tenant_id, person_uid, function_code, policy_version, designation_reference, designated_by) VALUES ($1, 'ch-rev', $2, 1, 'synthetic-designation-1', 'ch-owner')`, [T, fn]));
  const base = { jurisdiction: 'federal', jurisdictionCode: 'US', returnFamily: '1040', taxYear: YEAR, effectiveFrom: '2025-01-01', sourceId: SYNTHETIC_SOURCE_ID };
  formRuleId = (await ok(tax('ch-prep', '/form-rules', { definition: { ...base, formId: 'SYN-1040', formVersion: '2025.0', lines: [{ schedule: 'MAIN', line: '1a', field: 'f1_wages', valueType: 'MONEY', required: true, aggregate: 'SINGLE', source: { conclusionType: 'INCOME_INCLUSION', value: 'AMOUNT' } }] } }))).ruleId;
  await ok(tax('ch-prep', `/form-rules/${formRuleId}/submit`, {})); await ok(tax('ch-rev', `/form-rules/${formRuleId}/approve`, {}));
  templateId = (await ok(tax('ch-prep', '/return-templates', { definition: { ...base, templateId: 'SYN-1040-RETURN', forms: [{ formId: 'SYN-1040', formVersion: '2025.0', required: true }] } }))).templateRuleId;
  await ok(tax('ch-prep', `/return-templates/${templateId}/submit`, {})); await ok(tax('ch-rev', `/return-templates/${templateId}/approve`, {}));
}, 240_000);
afterAll(async () => { server?.closeAllConnections(); await new Promise<void>(r => server ? server.close(() => r()) : r()); await db?.stop(); });

describe('one file from the upload to a draft return', () => {
  it('stays in quarantine until the scan has answered, and is never usable when it is infected', async () => {
    verdict = null; const waiting = await upload('not scanned wages 1.00'); verdict = 'INFECTED'; const bad = await upload('infected wages 2.00'); verdict = 'CLEAN';
    expect((await current(waiting.documentId)).status).toBe('SCAN_PENDING');
    for (const d of [waiting, bad]) {
      expect(await code(vault.download(T, C, 'ch-prep', d.documentId, 1))).not.toBe('OK'); expect(await code(review(d.documentId))).not.toBe('OK');
      expect((await calculate('1.00', 'document:' + d.documentId)).body.detail).toMatch(/DOCUMENT_NOT_REVIEWED|NOT_FOUND/);
    }
    expect(await sources()).toEqual([]); expect(await code(agent('A06', 'ch-prep', ['document:' + waiting.documentId]))).not.toBe('OK');
    expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_extracted_data WHERE tenant_id = $1', [T])).rows[0].n).toBe(0);
  });

  it('is one document when the client sends it five times at once, with the checksum of the sent bytes', async () => {
    const key = { idempotencyKey: 'chain-upload-w2' }, sent = await Promise.allSettled(Array.from({ length: 5 }, () => upload('wages 5000.00', key))), ids = new Set(sent.flatMap(r => r.status === 'fulfilled' ? [r.value.documentId] : []));
    expect(ids.size).toBe(1); w2 = [...ids][0]; expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_documents WHERE document_id = $1', [w2])).rows[0].n).toBe(1);
    expect(await current(w2)).toMatchObject({ version: 1, q: 'CLEAN', hash: sha(PDF('wages 5000.00')) });
    const fields = (await db.pool.query('SELECT id FROM taxguard_extracted_data WHERE document_id = $1', [w2])).rows; expect(fields).toHaveLength(1); fieldId = fields[0].id;
  });

  it('gives no fact before a person has reviewed the file and accepted the value; the client and outsiders cannot', async () => {
    expect((await calculate('5000.00', 'extraction:' + fieldId)).body.code).toBe('TAX_CALC_EVIDENCE_UNRESOLVED');
    for (const who of ['ch-client', 'ch-out', 'ch-foreign']) expect(await code(vault.verifyExtraction(T, C, who, fieldId, 'ACCEPTED'))).not.toBe('OK');
    expect(await code(vault.verifyExtraction(T2, C, 'ch-foreign', fieldId, 'ACCEPTED'))).not.toBe('OK');
    await vault.verifyExtraction(T, C, 'ch-rev', fieldId, 'ACCEPTED'); expect((await calculate('5000.00', 'extraction:' + fieldId)).body.detail).toContain('DOCUMENT_NOT_REVIEWED');
    await review(w2); expect((await calculate('5000.01', 'extraction:' + fieldId)).body.detail).toContain('VALUE_MISMATCH');
    expect((await calculate('5000.00', 'extraction:' + fieldId, 'ch-out')).status).toBeGreaterThanOrEqual(400);
  });

  it('offers the preparer the accepted value with its file, and only what a calculation would take', async () => {
    const offered = await tax('ch-prep', `/cases/${caseId}/evidence`); expect(offered.status, JSON.stringify(offered.body)).toBe(200);
    expect(offered.body.items).toEqual([{ ref: 'document:' + w2, kind: 'DOCUMENT', documentId: w2, fileName: 'w2.pdf', category: 'income' },
      { ref: 'extraction:' + fieldId, kind: 'EXTRACTION', documentId: w2, fileName: 'w2.pdf', category: 'income', fieldKey: 'w2.box1_wages', value: '5000.00', decidedBy: 'ch-rev' }]);
    expect((await tax('ch-out', `/cases/${caseId}/evidence`)).status).toBeGreaterThanOrEqual(400); as('ch-prep'); user.tenantId = T2;
    expect((await fetch(`${origin}/tax/cases/${caseId}/evidence`)).status).toBeGreaterThanOrEqual(400);
  });

  it('is read by the document agents with the checksum of the upload, and their result changes no fact', async () => {
    const before = JSON.stringify((await db.pool.query('SELECT * FROM taxguard_extracted_data WHERE document_id = $1', [w2])).rows);
    for (const id of ['A05', 'A06', 'A07', 'A08', 'A11']) {
      const a = await agent(id); expect(a.evidence_pins, id).toHaveLength(1); expect(JSON.stringify(a.evidence_pins), id).toContain(sha(PDF('wages 5000.00'))); expect(a).toMatchObject({ human_review_required: true, authoritative_mutation: false });
    }
    expect(JSON.stringify((await db.pool.query('SELECT * FROM taxguard_extracted_data WHERE document_id = $1', [w2])).rows)).toBe(before); expect(await code(agent('A06', 'ch-out'))).not.toBe('OK');
  });

  it('reaches the line of the form and the draft, and the draft names the same file and checksum', async () => {
    const run = await calculate('5000.00', 'extraction:' + fieldId); expect(run.status, JSON.stringify(run.body)).toBe(201); runId = run.body.run_id;
    expect((await tax('ch-rev', `/runs/${runId}/approve`, { note: 'Synthetic inputs traced to evidence' })).body.status).toBe('REVIEW_APPROVED');
    const k = (await tax('ch-prep', `/cases/${caseId}/conclusions`, { type: 'INCOME_INCLUSION', statement: 'Synthetic wages for the year.', amount: '5000.00', links: [{ type: 'EVIDENCE', ref: 'document:' + w2 }, { type: 'CALCULATION', ref: runId }] })).body;
    await tax('ch-prep', `/conclusions/${k.conclusionId}/submit`, {}); expect((await tax('ch-rev', `/conclusions/${k.conclusionId}/approve`, {})).body.status).toBe('APPROVED');
    const mapped = await tax('ch-prep', `/cases/${caseId}/form-mappings`, { ruleId: formRuleId }); expect(mapped.status, JSON.stringify(mapped.body)).toBe(201);
    const draft = await tax('ch-prep', `/cases/${caseId}/returns`, { templateRuleId: templateId }); expect(draft.status, JSON.stringify(draft.body)).toBe(201); expect(draft.body).toMatchObject({ status: 'DRAFT', stale: [], returnUse: 'BLOCKED' }); returnId = draft.body.returnVersionId;
    const value = (await tax('ch-rev', '/returns/' + returnId)).body.lineage[0].values[0]; expect(value.sources[0]).toMatchObject({ conclusionId: k.conclusionId, runId });
    expect(value.sources[0].evidence[0].snapshot).toMatchObject({ documentId: w2, documentVersion: 1, documentSha256: sha(PDF('wages 5000.00')) });
  });

  it('is refused at the download when the stored bytes were changed', async () => {
    const { path } = await current(w2), real = files.get(path)!; expect((await vault.download(T, C, 'ch-prep', w2, 1)).bytes.equals(real)).toBe(true);
    files.set(path, PDF('wages 9000.00')); try { expect(await code(vault.download(T, C, 'ch-prep', w2, 1))).toBe('DOCUMENT_INTEGRITY_MISMATCH'); } finally { files.set(path, real); }
    expect(await code(vault.download(T2, C, 'ch-foreign', w2, 1))).not.toBe('OK'); expect(await code(vault.download(T, C, 'ch-out', w2, 1))).not.toBe('OK');
  });

  it('makes the draft stale when the client sends a newer version, and the old value is no longer a fact', async () => {
    await upload('wages 6000.00', { documentId: w2 }); expect((await current(w2)).version).toBe(2);
    // The same calculation again is the recorded one, not a new one. Nothing new can be built on the replaced file.
    expect((await calculate('5000.00', 'extraction:' + fieldId)).body.run_id).toBe(runId); expect((await calculate('5000', 'extraction:' + fieldId)).body.detail).toMatch(/SUPERSEDED|NOT_REVIEWED/);
    const mapped = await tax('ch-prep', `/cases/${caseId}/form-mappings`, { ruleId: formRuleId }); expect(mapped.status, JSON.stringify(mapped.body)).toBe(409);
    const now = (await tax('ch-rev', '/returns/' + returnId)).body; expect(now.stale.length, JSON.stringify(now.stale)).toBeGreaterThan(0);
    expect((await tax('ch-prep', `/returns/${returnId}/submit`, {})).status).toBe(409);
    // The agents keep reading the reviewed file until the newer one is reviewed too (rule of the document store); the tax side is stricter.
    expect((await sources()).map(d => d.document_version)).toEqual([1]); await review(w2); expect((await sources()).map(d => d.document_version)).toEqual([2]);
  });

  it('is no evidence for anything when its checksum is lost', async () => {
    const { hash } = await current(w2), source = (await sources()).map(d => d.source_id);
    await db.pool.query('UPDATE taxguard_documents SET hash = $2 WHERE document_id = $1 AND version = 2', [w2, 'lost']);
    try {
      expect(await sources()).toEqual([]); expect(await code(agent('A06', 'ch-prep', source))).not.toBe('OK'); expect(await code(vault.download(T, C, 'ch-prep', w2, 2))).not.toBe('OK');
      expect((await tax('ch-prep', `/cases/${caseId}/evidence`)).body.items).toEqual([]); expect((await calculate('6000.00', 'document:' + w2)).body.detail).toContain('DOCUMENT_CHECKSUM_MISSING');
    } finally { await db.pool.query('UPDATE taxguard_documents SET hash = $2 WHERE document_id = $1 AND version = 2', [w2, hash]); }
  });

  it('uses neither the rules nor the files of 2025 for 2026, and calculates 2026 only with rules approved for 2026', async () => {
    const practice = new PracticeStore(pgRpc(db.pool)), next = (await practice.createEngagement(T, C, 'ch-mgr', 'chain-engagement-2026', { title: 'Synthetic 2026 return', type: 'tax_preparation', taxYears: [2026] })).engagementId; await practice.setEngagementStatus(T, C, 'ch-mgr', next, 'active', 1);
    for (const [role, userId] of [['preparer', 'ch-prep'], ['reviewer', 'ch-rev']]) await practice.assign(T, C, 'ch-mgr', 'chain-2026-' + role, { engagementId: next, taxYear: 2026, role, userId, reason: 'Synthetic staffing' });
    const case26 = (await new CaseStore(pgRpc(db.pool)).create(T, C, 'ch-mgr', 'chain-case-2026', { engagementId: next, taxYear: 2026, returnFamily: '1040' }) as any).caseId, file = (await upload('wages 7000.00', { engagementId: next, taxYear: 2026 })).documentId; await review(file);
    const field = (await db.pool.query('SELECT id FROM taxguard_extracted_data WHERE document_id = $1', [file])).rows[0].id; await vault.verifyExtraction(T, C, 'ch-rev', field, 'ACCEPTED');
    const run = (rules: string, ref: string) => tax('ch-prep', `/cases/${case26}/runs`, { ruleSetId: rules, inputs: [{ factPath: 'synthetic.income_a', value: '7000.00', evidenceIds: [ref] }] });
    expect((await run(ruleSetId, 'extraction:' + field)).body.code).toBe('TAX_CALC_TAX_YEAR_MISMATCH'); expect((await tax('ch-prep', '/rule-sets?taxYear=2026')).body.items.filter((r: any) => r.taxYear === 2026)).toEqual([]);
    const source = 'SYNTHETIC-SOURCE-2026', definition = JSON.parse(JSON.stringify(syntheticRuleSet(2026)).replaceAll(SYNTHETIC_SOURCE_ID, source));
    await tax('ch-prep', '/sources', { sourceId: source, jurisdiction: 'state', jurisdictionCode: 'ZZ', authorityType: 'synthetic_test', title: 'Synthetic fixture source (not tax law)', issuer: 'Synthetic test issuer', citation: 'Synthetic fixture', taxYears: [2026] });
    const rules = (await tax('ch-prep', '/rule-sets', { definition })).body.ruleSetId; expect(rules).toBeTruthy(); expect((await run(rules, 'extraction:' + field)).body.code).toBe('TAX_RULE_SET_NOT_APPROVED');
    // Not even a worked example is taken while its source is not verified.
    const early = await tax('ch-prep', `/rule-sets/${rules}/tests`, { name: 'Synthetic example early', sourceId: source, citation: 'Synthetic fixture example', inputs: [{ factPath: 'synthetic.income_a', value: '5000.00', evidenceIds: ['doc:rule-test-fixture'] }], expected: { synthetic_base: '4000.00', synthetic_amount: '290.00' } }); expect(early.status).toBe(409);
    expect((await tax('ch-rev', `/sources/${source}/verify`, { documentSha256: 'b'.repeat(64) })).status).toBeLessThan(300);
    for (const [filingStatus, expected] of [[undefined, { synthetic_base: '4000.00', synthetic_amount: '290.00' }], ['synthetic_joint', { synthetic_base: '3000.00', synthetic_amount: '217.50' }]] as const)
      expect((await tax('ch-prep', `/rule-sets/${rules}/tests`, { name: 'Synthetic example ' + (filingStatus ?? 'single'), sourceId: source, citation: 'Synthetic fixture example', ...(filingStatus ? { filingStatus } : {}), inputs: [{ factPath: 'synthetic.income_a', value: '5000.00', evidenceIds: ['doc:rule-test-fixture'] }], expected })).status).toBe(201);
    await tax('ch-prep', `/rule-sets/${rules}/run-tests`, {}); expect((await tax('ch-prep', `/rule-sets/${rules}/submit`, {})).body.status).toBe('PENDING_REVIEW'); expect((await tax('ch-rev', `/rule-sets/${rules}/approve`, {})).body.status).toBe('APPROVED');
    expect((await run(rules, 'document:' + w2)).body.detail).toContain('OUT_OF_SCOPE'); const done = await run(rules, 'extraction:' + field); expect(done.status, JSON.stringify(done.body)).toBe(201); expect(done.body).toMatchObject({ returnUse: 'BLOCKED', outputs: { synthetic_base: '6000.00' } });
  });

  it('ends for a person whose assignment is withdrawn', async () => {
    await db.pool.query(`UPDATE taxguard_staff_assignments SET status = 'REVOKED', effective_to = now() WHERE tenant_id = $1 AND user_id = 'ch-prep'`, [T]);
    const refused = [code(vault.download(T, C, 'ch-prep', w2, 2)), code(agent('A06', 'ch-prep', ['document:' + w2])), code(sources()), calculate('6000.00', 'document:' + w2).then(r => r.status < 300 ? 'OK' : 'refused'), tax('ch-prep', '/returns/' + returnId).then(r => r.status < 300 ? 'OK' : 'refused')];
    expect((await Promise.all(refused)).filter(r => r === 'OK')).toEqual([]);
  });
});
