import type pg from 'pg';
import express from 'express';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { createTaxEngineRouter } from '../server/routes/taxEngine.routes';
import { TaxEngineStore } from '../server/taxguard/taxEngine/taxEngineStore';

// Proposal 20261228090000: work papers of a case, and the list of everything in a case that waits for a decision. Over HTTP on
// real PostgreSQL with every proposal applied. Synthetic data only.
const T = 'tenantPapers', T2 = 'tenantPapersOther', C = 'wpClient', C2 = 'wpClient2', N = 6;
const roles: Record<string, string> = { 'wp-mgr': 'practice_manager', 'wp-prep': 'accountant', 'wp-rev': 'reviewer', 'wp-out': 'accountant', 'wp-rev-out': 'reviewer', 'wp-next': 'accountant', 'wp-c1': 'client' };
let db: TestDatabase, practice: PracticeStore, server: Server, origin = '', user: any = null, connections: pg.Client[] = [];
const caseOf: Record<string, string> = {}, engagementOf: Record<string, string> = {};
const send = (uid: string, method: 'GET' | 'POST', path: string, body?: unknown, tenantId = T) => { user = { id: uid, role: roles[uid] ?? 'practice_manager', tenantId, status: 'active' };
  return fetch(origin + '/tax' + path, { method, headers: { 'content-type': 'application/json' }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }).then(async r => ({ status: r.status, body: await r.json() as any })); };
const paper = (over: Record<string, unknown> = {}) => ({ title: 'Wages', purpose: 'Check the wages of the client for the year.', workDone: 'Compared the synthetic wage form with the bank records.',
  conclusion: 'The wages agree with the form.', sources: ['document:wp-w2'], ...over });
const create = async (over: Record<string, unknown> = {}, uid = 'wp-prep', label = 'one') => send(uid, 'POST', `/cases/${caseOf[label]}/workpapers`, paper(over));
const list = async (uid = 'wp-prep', label = 'one') => (await send(uid, 'GET', `/cases/${caseOf[label]}/workpapers`)).body.items as any[];
const doc = (id: string, version: number, status = 'VERIFIED', label = 'one') => db.pool.query(`INSERT INTO taxguard_documents(document_id, tenant_id, client_id, engagement_id, tax_year, case_id, version, hash, mime_type,
    file_name, status, quarantine_status, created_by) VALUES ($1, $2, $3, $4, 2025, $5, $6, repeat($7, 64), 'application/pdf', $9, $8, 'CLEAN', 'wp-c1')`,
  [id, T, label === 'one' ? C : C2, engagementOf[label], caseOf[label], version, String(version), status, id + '.pdf']);
const audits = async (action: string, id: string) => (await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_audit_log WHERE action = $1 AND metadata::text LIKE '%' || $2 || '%'`, [action, id])).rows[0].n;
const submitted = async (over: Record<string, unknown>) => { const p = await create(over); expect(p.status, JSON.stringify(p.body)).toBe(201);
  expect((await send('wp-prep', 'POST', `/workpapers/${p.body.workpaperId}/submit`)).body.status).toBe('SUBMITTED'); return p.body.workpaperId as string; };

beforeAll(async () => {
  db = await startDatabase(); connections = await Promise.all(Array.from({ length: N }, () => db.connect()));
  const members = Object.entries(roles).map(([uid, role]) => `('${T}', '${uid}', '${role}', 'active')`).join(', ');
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic papers practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'wp-c1', 'Synthetic Client'), ('${T}', '${C2}', 'wp-c2', 'Second Synthetic Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ${members}, ('${T2}', 'wp-foreign', 'practice_manager', 'active')`);
  practice = new PracticeStore(pgRpc(db.pool)); const cases = new CaseStore(pgRpc(db.pool));
  for (const [label, client, preparer, reviewer] of [['one', C, 'wp-prep', 'wp-rev'], ['two', C2, 'wp-out', 'wp-rev-out']]) {
    const e = (await practice.createEngagement(T, client, 'wp-mgr', 'wp-engagement-' + label, { title: 'Synthetic return ' + label, type: 'tax_preparation', taxYears: [2025] })).engagementId;
    await practice.setEngagementStatus(T, client, 'wp-mgr', e, 'active', 1); engagementOf[label] = e;
    for (const [role, userId] of [['preparer', preparer], ['reviewer', reviewer]]) await practice.assign(T, client, 'wp-mgr', `wp-assign-${label}-${role}`, { engagementId: e, taxYear: 2025, role, userId, reason: 'Initial staffing' });
    caseOf[label] = (await cases.create(T, client, 'wp-mgr', 'wp-case-key-' + label, { engagementId: e, taxYear: 2025, returnFamily: '1040' }) as any).caseId;
  }
  await doc('wp-w2', 1); await doc('wp-unread', 1, 'UPLOADED'); await doc('wp-other', 1, 'VERIFIED', 'two'); await doc('wp-replaced', 1); await doc('wp-late', 1);
  const app = express(); app.use('/tax', createTaxEngineRouter({ store: () => new TaxEngineStore(pgRpc(db.pool) as any), authenticate: (req: any, _res, next) => { req.user = user; next(); } }));
  server = createServer(app); await new Promise<void>(r => server.listen(0, '127.0.0.1', r)); origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 240_000);
afterAll(async () => { await new Promise(r => server?.close(r)); await Promise.all(connections.map(c => c.end())); await db?.stop(); });

describe('work papers of a case', () => {
  it('are written by the preparer, decided by the reviewer, and keep the version and checksum of their sources', async () => {
    const made = await create({ title: '  Wages of the year  ' }); expect(made.status, JSON.stringify(made.body)).toBe(201);
    expect(made.body).toMatchObject({ title: 'Wages of the year', number: 1, version: 1, status: 'DRAFT', preparedBy: 'wp-prep', reviewedBy: null, stale: [],
      sources: [{ ref: 'document:wp-w2', documentVersion: 1, documentSha256: '1'.repeat(64), fileName: 'wp-w2.pdf' }] });
    const id = made.body.workpaperId; expect((await send('wp-rev', 'POST', `/workpapers/${id}/approve`, {})).body.code).toBe('WORKPAPER_NOT_SUBMITTED');
    expect((await send('wp-prep', 'POST', `/workpapers/${id}/submit`)).body).toMatchObject({ status: 'SUBMITTED' });
    for (const uid of ['wp-prep', 'wp-mgr']) expect((await send(uid, 'POST', `/workpapers/${id}/approve`, {})).body.code, uid).toBe('WORKPAPER_REVIEWER_REQUIRED');
    expect((await send('wp-rev', 'POST', `/workpapers/${id}/return`, { note: 'short' })).body.code).toBe('WORKPAPER_INPUT_INVALID');
    const done = await send('wp-rev', 'POST', `/workpapers/${id}/approve`, { note: 'Agrees with the form.' });
    expect(done.body).toMatchObject({ status: 'APPROVED', reviewedBy: 'wp-rev', reviewNote: 'Agrees with the form.' });
    for (const a of ['WORKPAPER_CREATED', 'WORKPAPER_SUBMITTED', 'WORKPAPER_APPROVED']) expect(await audits(a, id), a).toBe(1);
  });

  it('keep every version: a returned or approved paper is changed only as a new one', async () => {
    const id = await submitted({ title: 'Interest' });
    expect((await send('wp-prep', 'POST', `/workpapers/${id}/revise`, paper({ title: 'Interest', conclusion: 'Too early to change.' }))).body.code).toBe('WORKPAPER_NOT_REVISABLE');
    expect((await send('wp-rev', 'POST', `/workpapers/${id}/return`, { note: 'Please name the bank as well.' })).body.status).toBe('RETURNED');
    expect((await send('wp-prep', 'POST', `/workpapers/${id}/revise`, paper({ title: 'Interest' }))).body.code).toBe('WORKPAPER_NOT_CHANGED');
    const next = await send('wp-prep', 'POST', `/workpapers/${id}/revise`, paper({ title: 'Interest', conclusion: 'The interest of the synthetic bank agrees.' }));
    expect(next.status).toBe(201); expect(next.body).toMatchObject({ number: 2, version: 2, status: 'DRAFT', supersedesId: id });
    const all = (await list()).filter(w => w.number === 2); expect(all.map(w => [w.version, w.status, w.reviewOutcome])).toEqual([[2, 'DRAFT', null], [1, 'SUPERSEDED', 'RETURNED']]);
    expect(all[1]).toMatchObject({ conclusion: 'The wages agree with the form.', reviewNote: 'Please name the bank as well.' });
    await expect(db.pool.query(`UPDATE taxguard_case_workpapers SET conclusion = 'Changed behind the back' WHERE workpaper_id = $1`, [id])).rejects.toThrow('WORKPAPER_IMMUTABLE');
    await expect(db.pool.query(`UPDATE taxguard_case_workpapers SET review_note = 'Changed behind the back' WHERE workpaper_id = $1`, [id])).rejects.toThrow('WORKPAPER_IMMUTABLE');
    await expect(db.pool.query(`UPDATE taxguard_case_workpapers SET status = 'APPROVED' WHERE workpaper_id = $1`, [id])).rejects.toThrow('WORKPAPER_IMMUTABLE');
    await expect(db.pool.query(`DELETE FROM taxguard_case_workpapers WHERE workpaper_id = $1`, [id])).rejects.toThrow('WORKPAPER_IMMUTABLE');
    await expect(db.pool.query('TRUNCATE taxguard_case_workpapers')).rejects.toThrow('WORKPAPER_IMMUTABLE');
  });

  it('a source that is not reviewed, belongs to another client, or does not exist is refused', async () => {
    for (const [ref, reason] of [['document:wp-unread', 'DOCUMENT_NOT_REVIEWED'], ['document:wp-other', 'NOT_FOUND'], ['document:nothing', 'NOT_FOUND'], ['https://example.org/file', 'UNRECOGNISED_REFERENCE']])
      expect(await create({ sources: [ref] }), ref).toMatchObject({ status: 409, body: { code: 'WORKPAPER_SOURCE_UNRESOLVED', detail: `${ref}|${reason}` } });
    for (const over of [{ sources: ['document:wp-w2', 'document:wp-w2'] }, { sources: [5] }, { sources: 'document:wp-w2' }, { title: 'ab' }, { workDone: '          x' }, { conclusion: null }, { purpose: 'p'.repeat(2001) }])
      expect(await create(over), JSON.stringify(over).slice(0, 60)).toMatchObject({ status: 400, body: { code: 'WORKPAPER_INPUT_INVALID' } });
  });

  it('is out of date when a source was replaced: no submission and no approval, but a new version repairs it', async () => {
    const open = (await create({ title: 'Replaced before', sources: ['document:wp-replaced'] })).body.workpaperId, waiting = await submitted({ title: 'Replaced later', sources: ['document:wp-replaced'] });
    await doc('wp-replaced', 2);
    expect(await send('wp-prep', 'POST', `/workpapers/${open}/submit`)).toMatchObject({ status: 409, body: { code: 'WORKPAPER_STALE' } });
    expect(await send('wp-rev', 'POST', `/workpapers/${waiting}/approve`, {})).toMatchObject({ status: 409, body: { code: 'WORKPAPER_STALE' } });
    expect((await list()).find(w => w.workpaperId === open).stale).toEqual([{ ref: 'document:wp-replaced', reason: 'SOURCE_CHANGED' }]);
    const repaired = await send('wp-prep', 'POST', `/workpapers/${open}/revise`, paper({ title: 'Replaced before', sources: ['document:wp-replaced'] }));
    expect(repaired.body).toMatchObject({ version: 2, stale: [], sources: [{ documentVersion: 2 }] });
    // The reviewer can still give an outdated paper back.
    expect((await send('wp-rev', 'POST', `/workpapers/${waiting}/return`, { note: 'The document was replaced.' })).body.status).toBe('RETURNED');
  });

  it('is closed to everybody else: unassigned staff, other clients, other practices and clients', async () => {
    const id = await submitted({ title: 'Private paper' }), path = `/cases/${caseOf.one}/workpapers`;
    for (const uid of ['wp-out', 'wp-rev-out']) { expect((await send(uid, 'GET', path)).body.code).toBe('CASE_NOT_FOUND'); expect((await create({}, uid)).body.code).toBe('CASE_NOT_FOUND');
      expect(await send(uid, 'POST', `/workpapers/${id}/approve`, {})).toMatchObject({ status: 404, body: { code: 'WORKPAPER_NOT_FOUND' } }); expect((await send(uid, 'GET', `/cases/${caseOf.one}/review-queue`)).body.code).toBe('CASE_NOT_FOUND'); }
    expect((await send('wp-foreign', 'GET', path, undefined, T2)).status).toBe(404); expect((await send('wp-foreign', 'POST', `/workpapers/${id}/submit`, {}, T2)).status).toBe(404);
    expect((await send('wp-c1', 'GET', path)).status).toBe(403);
    // A manager reads, but neither writes nor decides. The reviewer does not write.
    expect((await send('wp-mgr', 'GET', path)).status).toBe(200);
    for (const uid of ['wp-mgr', 'wp-rev']) expect(await create({}, uid), uid).toMatchObject({ status: 403, body: { code: 'WORKPAPER_PREPARER_REQUIRED' } });
    expect((await send('wp-prep', 'POST', '/workpapers/not-a-number/submit')).status).toBe(404);
    for (const role of ['anon', 'authenticated', 'service_role']) expect((await db.pool.query(`SELECT has_table_privilege($1, 'public.taxguard_case_workpapers', 'SELECT') AS r`, [role])).rows[0].r, role).toBe(false);
  });

  it('sent again or several times at the same moment, it exists once and its numbers have no gap', async () => {
    const before = await list(), body = paper({ title: 'Sent many times' });
    const answers = await Promise.all(connections.map(c => new TaxEngineStore(pgRpc(c) as any).createWorkpaper(T, 'wp-prep', caseOf.one, body)));
    expect(new Set(answers.map(a => a.workpaperId)).size).toBe(1); expect(await audits('WORKPAPER_CREATED', answers[0].workpaperId)).toBe(1);
    const others = await Promise.all(connections.map((c, i) => new TaxEngineStore(pgRpc(c) as any).createWorkpaper(T, 'wp-prep', caseOf.one, paper({ title: 'Different ' + i }))));
    const first = Math.max(...before.map(w => w.number)) + 1; expect([...others, answers[0]].map(w => w.number).sort((a, b) => a - b)).toEqual(Array.from({ length: N + 1 }, (_, i) => first + i));
    const id = answers[0].workpaperId, change = paper({ title: 'Sent many times', conclusion: 'Changed once by many requests.' });
    const versions = await Promise.all(connections.map(c => new TaxEngineStore(pgRpc(c) as any).reviseWorkpaper(T, 'wp-prep', id, change)));
    expect(new Set(versions.map(v => v.workpaperId)).size).toBe(1); expect(versions[0].version).toBe(2);
    const next = versions[0].workpaperId; await Promise.all(connections.map(c => new TaxEngineStore(pgRpc(c) as any).submitWorkpaper(T, 'wp-prep', next))); expect(await audits('WORKPAPER_SUBMITTED', next)).toBe(1);
    const decided = await Promise.all(connections.map((c, i) => new TaxEngineStore(pgRpc(c) as any).reviewWorkpaper(T, 'wp-rev', next, i % 2 ? 'approve' : 'return', 'Decided at the same moment.').then(w => w.status, e => e.code)));
    expect(new Set(decided.filter(s => s !== 'WORKPAPER_NOT_SUBMITTED')).size).toBe(1); expect(await audits('WORKPAPER_APPROVED', next) + await audits('WORKPAPER_RETURNED', next)).toBe(1);
  });

  it('a reviewed paper belongs to the seal of the case file, a draft does not', async () => {
    const contents = async () => (await db.pool.query('SELECT taxguard_case_file_contents($1, $2, $3) AS c', [T, C, caseOf.one])).rows[0].c.filter((x: any) => x.kind === 'CASE_WORKPAPER');
    const reviewed = (await list()).filter(w => w.reviewedBy); expect((await contents()).map((x: any) => [x.id, x.sha256]).sort()).toEqual(reviewed.map(w => [w.workpaperId, w.contentSha256]).sort());
  });
});

describe('what waits for a decision', () => {
  it('names every waiting item once, and says who may decide', async () => {
    const wp = await submitted({ title: 'Waiting paper' }), queue = async (uid: string) => (await send(uid, 'GET', `/cases/${caseOf.one}/review-queue`)).body;
    const memo = (await send('wp-prep', 'POST', `/cases/${caseOf.one}/research`, { question: 'Is the synthetic expense deductible at all?' })).body;
    expect((await queue('wp-rev')).waiting.some((x: any) => x.id === memo.memo_id)).toBe(false);
    await send('wp-prep', 'POST', `/research/${memo.memo_id}/submit`, { conclusion: 'It depends on the synthetic use.', version: memo.version });
    const forReviewer = await queue('wp-rev'); expect(forReviewer).toMatchObject({ caseId: caseOf.one, reviewer: true });
    expect(forReviewer.waiting.find((x: any) => x.id === wp)).toMatchObject({ kind: 'WORKPAPER', title: expect.stringContaining('Waiting paper'), preparedBy: 'wp-prep', canDecide: true });
    expect(forReviewer.waiting.find((x: any) => x.id === memo.memo_id)).toMatchObject({ kind: 'RESEARCH', canDecide: true });
    const times = forReviewer.waiting.map((x: any) => Date.parse(x.since)); expect(times).toEqual([...times].sort((a, b) => a - b));
    for (const uid of ['wp-prep', 'wp-mgr']) { const q = await queue(uid); expect(q.reviewer).toBe(false); expect(q.waiting.every((x: any) => x.canDecide === false)).toBe(true); expect(q.waiting).toHaveLength(forReviewer.waiting.length); }
    await send('wp-rev', 'POST', `/workpapers/${wp}/approve`, {}); expect((await queue('wp-rev')).waiting.some((x: any) => x.id === wp)).toBe(false);
  });

  it('a preparer who is taken off the case loses it at once, and the next one makes a new version instead of signing the old text', async () => {
    const draft = (await create({ title: 'Left behind' })).body.workpaperId;
    const assignment = (await db.pool.query(`SELECT id FROM taxguard_staff_assignments WHERE tenant_id = $1 AND client_id = $2 AND user_id = 'wp-prep' AND role = 'preparer' AND status = 'ACTIVE'`, [T, C])).rows[0].id;
    await practice.unassign(T, C, 'wp-mgr', assignment, 'Synthetic change of the preparer');
    expect((await send('wp-prep', 'POST', `/workpapers/${draft}/submit`)).status).toBe(404); expect((await create({ title: 'After the end' })).status).toBe(404);
    await practice.assign(T, C, 'wp-mgr', 'wp-assign-next', { engagementId: engagementOf.one, taxYear: 2025, role: 'preparer', userId: 'wp-next', reason: 'Synthetic change of the preparer' });
    const kase = (await db.pool.query('SELECT version FROM taxguard_cases WHERE tenant_id = $1 AND case_id = $2', [T, caseOf.one])).rows[0];
    await new CaseStore(pgRpc(db.pool)).restaff(T, caseOf.one, 'wp-mgr', { role: 'preparer', userId: 'wp-next', version: kase.version, reason: 'Synthetic change of the preparer' });
    expect((await send('wp-next', 'POST', `/workpapers/${draft}/submit`)).body.code).toBe('WORKPAPER_PREPARER_REQUIRED');
    expect((await send('wp-next', 'POST', `/workpapers/${draft}/revise`, paper({ title: 'Taken over', conclusion: 'Checked again by the next person.' }))).body).toMatchObject({ version: 2, preparedBy: 'wp-next' });
    await db.pool.query(`UPDATE taxguard_cases SET status = 'CLOSED' WHERE tenant_id = $1 AND case_id = $2`, [T, caseOf.one]);
    expect((await create({ title: 'After closing' }, 'wp-next')).body.code).toBe('CASE_NOT_ACTIVE');
  });
});
