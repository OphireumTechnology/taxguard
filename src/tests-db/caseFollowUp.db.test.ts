import type pg from 'pg';
import { createHash } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { CaseFollowUpStore, type NoticeInput } from '../server/taxguard/practice/caseFollowUpStore';
import { VaultIntegrationError } from '../server/taxguard/documents/vaultIntegrations';

// Proposals 20261226110000 (official notices) and 20261226120000 (yearly renewal), 20261226150000 (case file seal), 20261227115000 (stored files). Synthetic data only.
const T = 'tenantFollow', T2 = 'tenantFollowOther', C = 'fuClient', C2 = 'fuClient2', N = 8;
let db: TestDatabase, connections: pg.Client[] = [], follow: CaseFollowUpStore, practice: PracticeStore, cases: CaseStore;
const caseOf: Record<string, string> = {}, engagementOf: Record<string, string> = {};
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.code ?? String(e));
const input = (over: Partial<NoticeInput> = {}): NoticeInput => ({ agency: 'IRS', noticeCode: 'CP2000', noticeDate: '2026-06-01', receivedDate: '2026-06-05',
  responseDue: '2026-07-01', summary: 'Synthetic notice about income that does not match', ...over });
const audit = async (action: string, id: string) => (await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_audit_log WHERE action = $1 AND metadata::text LIKE '%' || $2 || '%'`, [action, id])).rows[0].n;

async function openCase(tenant: string, client: string, label: string, taxYear = 2024) {
  const engagement = (await practice.createEngagement(tenant, client, 'fu-mgr', 'fu-engagement-' + label, { title: 'Synthetic return ' + label, type: 'tax_preparation', taxYears: [taxYear] })).engagementId;
  await practice.setEngagementStatus(tenant, client, 'fu-mgr', engagement, 'active', 1);
  for (const [role, userId] of [['preparer', 'fu-prep'], ['reviewer', 'fu-rev']])
    await practice.assign(tenant, client, 'fu-mgr', `fu-assign-${label}-${role}`, { engagementId: engagement, taxYear, role, userId, reason: 'Initial staffing' });
  engagementOf[label] = engagement;
  caseOf[label] = (await cases.create(tenant, client, 'fu-mgr', 'fu-case-' + label, { engagementId: engagement, taxYear, returnFamily: '1040' })).caseId;
}

let currentYear = 0;
beforeAll(async () => {
  db = await startDatabase(); connections = await Promise.all(Array.from({ length: N }, () => db.connect()));
  const members = (t: string) => ['practice_manager fu-mgr', 'accountant fu-prep', 'reviewer fu-rev', 'accountant fu-out'].map(m => { const [role, uid] = m.split(' '); return `('${t}', '${uid}', '${role}', 'active')`; }).join(',');
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic follow-up practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'fu-c1', 'Synthetic Client'), ('${T}', '${C2}', 'fu-c2', 'Second Synthetic Client'), ('${T2}', '${C}', 'fu-c3', 'Foreign Synthetic Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ${members(T)}, ${members(T2)}`);
  const rpc = pgRpc(db.pool); practice = new PracticeStore(rpc); cases = new CaseStore(rpc); follow = new CaseFollowUpStore(rpc);
  await openCase(T, C, 'one'); await openCase(T, C2, 'two'); await openCase(T2, C, 'foreign'); await openCase(T, C2, 'three'); // The year of the database: around New Year it differs from the year of this computer or of UTC.
  currentYear = (await db.pool.query('SELECT extract(year FROM now())::int AS year')).rows[0].year;
  await openCase(T, C, 'current', currentYear);
}, 240_000);
afterAll(async () => { await Promise.all(connections.map(c => c.end())); await db?.stop(); });

describe('official notices', () => {
  it('a notice is recorded once, also when it is sent again or several times at the same moment', async () => {
    const answers = await Promise.all(connections.map(c => new CaseFollowUpStore(pgRpc(c)).recordNotice(T, caseOf.one, 'fu-prep', 'fu-notice-key-1', input())));
    expect(new Set(answers.map(a => a.noticeId)).size).toBe(1); expect(answers.filter(a => a.created)).toHaveLength(1);
    expect(await follow.recordNotice(T, caseOf.one, 'fu-prep', 'fu-notice-key-1', input())).toMatchObject({ noticeId: answers[0].noticeId, created: false });
    expect(await audit('CASE_NOTICE_RECORDED', answers[0].noticeId)).toBe(1);
  });
  it('the same letter under another key, or other content under the same key, is refused', async () => {
    expect(await code(follow.recordNotice(T, caseOf.one, 'fu-rev', 'fu-notice-key-2', input()))).toBe('NOTICE_ALREADY_RECORDED');
    expect(await code(follow.recordNotice(T, caseOf.one, 'fu-prep', 'fu-notice-key-1', input({ summary: 'Another synthetic text' })))).toBe('NOTICE_CONFLICT');
  });
  it('the same letter for another client or practice, and another letter for this client, are their own records', async () => {
    const ids = [await follow.recordNotice(T, caseOf.two, 'fu-prep', 'fu-notice-key-1', input()), await follow.recordNotice(T2, caseOf.foreign, 'fu-prep', 'fu-notice-key-1', input()),
      await follow.recordNotice(T, caseOf.one, 'fu-prep', 'fu-notice-key-3', input({ noticeDate: '2026-08-01', receivedDate: '2026-08-03', responseDue: '2026-08-31' }))];
    expect(ids.every(r => r.created)).toBe(true); expect(new Set(ids.map(r => r.noticeId)).size).toBe(3);
    expect(await follow.listNotices(T, caseOf.one, 'fu-prep')).toHaveLength(2); expect(await follow.listNotices(T, caseOf.two, 'fu-prep')).toHaveLength(1);
  });
  it.each([['no code', { noticeCode: '' }], ['an impossible date', { noticeDate: '2026-02-30' }], ['received before it was written', { receivedDate: '2026-05-01' }], ['an answer due before the letter', { responseDue: '2026-05-01' }],
    ['a date in the future', { noticeDate: '2199-01-01', receivedDate: '2199-01-02', responseDue: null }], ['an unknown office', { agency: 'BANK' }], ['a state office without its state', { agency: 'STATE' }],
    ['a taxpayer number in the text', { summary: 'Synthetic number 123-45-6789 in the text' }], ['a negative amount', { amountCents: -1 }]] as Array<[string, Partial<NoticeInput>]>)('refuses %s', async (_name, over) => {
    expect(await code(follow.recordNotice(T, caseOf.one, 'fu-prep', 'fu-notice-bad-1', input({ noticeCode: 'CP14', ...over })))).toBe('NOTICE_INPUT_INVALID');
  });
  it('people outside the case, and another practice, neither see nor change it', async () => {
    const [notice] = await follow.listNotices(T, caseOf.one, 'fu-prep');
    expect(await code(follow.listNotices(T, caseOf.one, 'fu-out'))).toBe('CASE_NOT_FOUND');
    expect(await code(follow.recordNotice(T, caseOf.one, 'fu-out', 'fu-notice-out-1', input({ noticeCode: 'CP14' })))).toBe('CASE_NOT_FOUND');
    expect(await code(follow.listNotices(T2, caseOf.one, 'fu-mgr'))).toBe('CASE_NOT_FOUND');
    // A notice of one case cannot be reached through another case of the same person.
    expect(await code(follow.moveNotice(T, caseOf.two, 'fu-prep', notice.noticeId, { to: 'IN_PROGRESS', version: notice.version }))).toBe('NOTICE_NOT_FOUND');
  });
  it('is closed only by a second person, with an outcome and a reason, and never claims that something was sent', async () => {
    const { noticeId } = await follow.recordNotice(T, caseOf.one, 'fu-prep', 'fu-notice-close', input({ noticeCode: 'CP504' }));
    const move = (who: string, to: string, version: number, extra = {}) => follow.moveNotice(T, caseOf.one, who, noticeId, { to, version, ...extra });
    expect(await code(move('fu-rev', 'CLOSED', 1, { reason: 'Closed without any work' }))).toBe('NOTICE_STATUS_INVALID');
    await move('fu-prep', 'IN_PROGRESS', 1);
    expect(await code(move('fu-prep', 'IN_PROGRESS', 1))).toBe('NOTICE_VERSION_CONFLICT');
    expect(await code(move('fu-prep', 'READY_FOR_REVIEW', 2))).toBe('NOTICE_OUTCOME_REQUIRED');
    await move('fu-prep', 'READY_FOR_REVIEW', 2, { outcome: 'RESPONSE_PREPARED' });
    expect(await code(move('fu-prep', 'CLOSED', 3, { reason: 'I check my own work' }))).toBe('NOTICE_REVIEWER_REQUIRED');
    expect(await code(move('fu-rev', 'CLOSED', 3))).toBe('NOTICE_REASON_REQUIRED');
    await move('fu-rev', 'IN_PROGRESS', 3, { reason: 'The amount is missing' });
    await move('fu-prep', 'READY_FOR_REVIEW', 4, { outcome: 'RESPONSE_PREPARED' });
    const closings = await Promise.all(connections.slice(0, 4).map(c => code(new CaseFollowUpStore(pgRpc(c)).moveNotice(T, caseOf.one, 'fu-rev', noticeId, { to: 'CLOSED', version: 5, reason: 'Checked against the letter' }))));
    expect(closings.sort()).toEqual(['NOTICE_VERSION_CONFLICT', 'NOTICE_VERSION_CONFLICT', 'NOTICE_VERSION_CONFLICT', 'OK']);
    expect((await follow.listNotices(T, caseOf.one, 'fu-rev')).find(n => n.noticeId === noticeId)).toMatchObject({ status: 'CLOSED', outcome: 'RESPONSE_PREPARED', preparedBy: 'fu-prep', closedBy: 'fu-rev', sentByTaxGuard: false });
    expect(await audit('CASE_NOTICE_MOVED', noticeId)).toBe(5);
    expect(await code(move('fu-prep', 'IN_PROGRESS', 6))).toBe('NOTICE_STATUS_INVALID');
  });
  it('a manager who prepared the outcome cannot close it either', async () => {
    const { noticeId } = await follow.recordNotice(T, caseOf.one, 'fu-mgr', 'fu-notice-manager', input({ noticeCode: 'CP75' }));
    await follow.moveNotice(T, caseOf.one, 'fu-mgr', noticeId, { to: 'IN_PROGRESS', version: 1 });
    await follow.moveNotice(T, caseOf.one, 'fu-mgr', noticeId, { to: 'READY_FOR_REVIEW', version: 2, outcome: 'NO_CHANGE_NEEDED' });
    expect(await code(follow.moveNotice(T, caseOf.one, 'fu-mgr', noticeId, { to: 'CLOSED', version: 3, reason: 'Own work checked' }))).toBe('NOTICE_REVIEWER_REQUIRED');
  });
  it('a document can be named only when it belongs to this case and passed its scan', async () => {
    const doc = (id: string, caseId: string, client: string, engagement: string, quarantine: string) => db.pool.query(`INSERT INTO taxguard_documents(document_id, tenant_id, client_id, engagement_id, tax_year, case_id, hash, mime_type, quarantine_status, created_by)
      VALUES ($1, '${T}', $2, $3, 2024, $4, repeat('a', 64), 'application/pdf', $5, 'fu-prep')`, [id, client, engagement, caseId, quarantine]);
    await doc('fu-doc-clean', caseOf.one, C, engagementOf.one, 'CLEAN'); await doc('fu-doc-waiting', caseOf.one, C, engagementOf.one, 'QUARANTINED'); await doc('fu-doc-other', caseOf.two, C2, engagementOf.two, 'CLEAN');
    for (const documentId of ['fu-doc-waiting', 'fu-doc-other', 'fu-doc-missing'])
      expect(await code(follow.recordNotice(T, caseOf.one, 'fu-prep', 'fu-notice-doc-bad', input({ noticeCode: 'CP90', documentId })))).toBe('NOTICE_DOCUMENT_UNAVAILABLE');
    expect((await follow.recordNotice(T, caseOf.one, 'fu-prep', 'fu-notice-doc-ok', input({ noticeCode: 'CP90', documentId: 'fu-doc-clean' }))).created).toBe(true);
  });
});

describe('yearly renewal', () => {
  const next = (rpc = pgRpc(db.pool)) => new CaseFollowUpStore(rpc);
  let renewalId = '', nextEngagement = '';
  it('opens the next year once, as a draft, also when several people ask at the same moment', async () => {
    const answers = await Promise.all(connections.map(c => next(pgRpc(c)).renew(T, caseOf.one, 'fu-mgr')));
    expect(answers.filter(a => a.created)).toHaveLength(1); expect(new Set(answers.map(a => a.engagementId)).size).toBe(1);
    ({ renewalId, engagementId: nextEngagement } = answers[0]);
    expect(answers[0]).toMatchObject({ fromYear: 2024, toYear: 2025 });
    const row = (await db.pool.query(`SELECT e.status, y.tax_year FROM taxguard_engagements e JOIN taxguard_tax_years y USING (tenant_id, client_id, engagement_id) WHERE e.engagement_id = $1`, [nextEngagement])).rows;
    // A draft: new terms must be agreed before a case can start. No case and no team is created.
    expect(row).toEqual([{ status: 'draft', tax_year: 2025 }]);
    expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_cases WHERE engagement_id = $1', [nextEngagement])).rows[0].n).toBe(0);
    expect(await audit('CASE_YEAR_RENEWED', renewalId)).toBe(1);
  });
  it('another client and another practice get their own next year', async () => {
    const two = await next().renew(T, caseOf.two, 'fu-mgr'), foreign = await next().renew(T2, caseOf.foreign, 'fu-mgr');
    expect([two.created, foreign.created]).toEqual([true, true]); expect(new Set([nextEngagement, two.engagementId, foreign.engagementId]).size).toBe(3);
  });
  it('only a manager opens it, nobody outside the case, and never for a year that has not begun', async () => {
    expect(await code(next().renew(T, caseOf.one, 'fu-prep'))).toBe('PRACTICE_MANAGER_REQUIRED');
    expect(await code(next().renew(T, caseOf.one, 'fu-out'))).toBe('CASE_NOT_FOUND');
    expect(await code(next().renew(T2, caseOf.one, 'fu-mgr'))).toBe('CASE_NOT_FOUND');
    expect(await code(next().renew(T, caseOf.current, 'fu-mgr'))).toBe('RENEWAL_YEAR_NOT_STARTED');
  });
  it('an item from last year stays a proposal until a second person confirms it', async () => {
    const item = await next().proposeItem(T, caseOf.one, 'fu-prep', 'fu-item-key-1', { category: 'CAPITAL_LOSS', description: 'Synthetic unused capital loss', amountCents: 300000 });
    expect(await next().proposeItem(T, caseOf.one, 'fu-prep', 'fu-item-key-1', { category: 'CAPITAL_LOSS', description: 'Synthetic unused capital loss', amountCents: 300000 })).toEqual({ itemId: item.itemId, created: false });
    expect(await code(next().proposeItem(T, caseOf.one, 'fu-prep', 'fu-item-key-1', { category: 'CAPITAL_LOSS', description: 'Synthetic unused capital loss', amountCents: 1 }))).toBe('RENEWAL_ITEM_CONFLICT');
    expect(await code(next().decideItem(T, caseOf.one, 'fu-prep', item.itemId, 'CONFIRMED', 'I check my own work'))).toBe('RENEWAL_REVIEWER_REQUIRED');
    expect(await code(next().decideItem(T, caseOf.two, 'fu-rev', item.itemId, 'CONFIRMED', 'Wrong case on purpose'))).toBe('RENEWAL_ITEM_NOT_FOUND');
    const both = await Promise.all([code(next(pgRpc(connections[0])).decideItem(T, caseOf.one, 'fu-rev', item.itemId, 'CONFIRMED', 'Agrees with the return')), code(next(pgRpc(connections[1])).decideItem(T, caseOf.one, 'fu-rev', item.itemId, 'REJECTED', 'Does not agree'))]);
    expect(both.sort()).toEqual(['OK', 'RENEWAL_ITEM_DECIDED']);
    expect(await next().renewal(T, caseOf.one, 'fu-prep')).toMatchObject({ renewalId, engagementId: nextEngagement, items: [{ itemId: item.itemId, proposedBy: 'fu-prep', decidedBy: 'fu-rev' }] });
    // Through the shared pool, so that the recorder of simultaneous requests (npm run test:db:races) also follows this function.
    const second = await next().proposeItem(T, caseOf.one, 'fu-prep', 'fu-item-key-2', { category: 'CREDIT', description: 'Synthetic unused credit', amountCents: 5000 });
    expect(await next().decideItem(T, caseOf.one, 'fu-rev', second.itemId, 'REJECTED', 'Already used in the return')).toEqual({ itemId: second.itemId, status: 'REJECTED' });
    expect(await audit('CASE_RENEWAL_ITEM_DECIDED', second.itemId)).toBe(1);
  });
  it('without a renewal there is nothing to add to, and the answer says so', async () => {
    expect(await next().renewal(T, caseOf.three, 'fu-prep')).toBeNull();
    expect(await code(next().proposeItem(T, caseOf.three, 'fu-prep', 'fu-item-key-9', { category: 'OTHER', description: 'Synthetic item' }))).toBe('RENEWAL_NOT_FOUND');
  });
});

describe('sealing the case file', () => {
  const doc = (id: string, version: number, hash: string) => db.pool.query(`INSERT INTO taxguard_documents(document_id, tenant_id, client_id, engagement_id, tax_year, case_id, version, hash, mime_type, quarantine_status, created_by)
    VALUES ($1, '${T}', '${C2}', $2, 2024, $3, $4, repeat($5, 64), 'application/pdf', 'CLEAN', 'fu-prep')`, [id, engagementOf.three, caseOf.three, version, hash]);
  it('lists every file with its checksum, once for the same contents, and only by the reviewer or a manager', async () => {
    expect(await code(follow.sealFile(T, caseOf.three, 'fu-rev'))).toBe('CASE_FILE_EMPTY');
    await doc('fu-seal-a', 1, 'a'); await doc('fu-seal-b', 1, 'b');
    expect(await code(follow.sealFile(T, caseOf.three, 'fu-prep'))).toBe('CASE_FILE_SEAL_DENIED'); expect(await code(follow.sealFile(T, caseOf.three, 'fu-out'))).toBe('CASE_NOT_FOUND');
    const seals = await Promise.all(connections.map(c => new CaseFollowUpStore(pgRpc(c)).sealFile(T, caseOf.three, 'fu-rev')));
    expect(new Set(seals.map(x => x.sealId)).size).toBe(1); expect(seals.filter(x => x.created)).toHaveLength(1); expect(seals[0].itemCount).toBe(2);
    expect(await audit('CASE_FILE_SEALED', seals[0].sealId)).toBe(1);
    expect(await follow.checkSeal(T, caseOf.three, 'fu-prep', seals[0].sealId)).toMatchObject({ intact: true, changed: [], missing: [], added: [] });
  });
  it('shows a changed, a missing and an added file, and a new seal covers the new contents', async () => {
    const [seal] = await follow.seals(T, caseOf.three, 'fu-prep');
    await db.pool.query(`UPDATE taxguard_documents SET hash = repeat('f', 64) WHERE document_id = 'fu-seal-a'`); await db.pool.query(`DELETE FROM taxguard_documents WHERE document_id = 'fu-seal-b'`); await doc('fu-seal-c', 1, 'c');
    expect(await follow.checkSeal(T, caseOf.three, 'fu-rev', seal.sealId)).toMatchObject({ intact: false, changed: [{ kind: 'DOCUMENT', id: 'fu-seal-a', version: 1 }], missing: [{ id: 'fu-seal-b' }], added: [{ id: 'fu-seal-c' }] });
    expect((await follow.sealFile(T, caseOf.three, 'fu-mgr')).created).toBe(true); expect(await follow.seals(T, caseOf.three, 'fu-rev')).toHaveLength(2);
    // A seal belongs to its case, and nobody can rewrite one.
    expect(await code(follow.checkSeal(T, caseOf.two, 'fu-rev', seal.sealId))).toBe('CASE_FILE_SEAL_NOT_FOUND');
    for (const sql of [`UPDATE taxguard_case_file_seals SET item_count = 9`, `DELETE FROM taxguard_case_file_seals`, 'TRUNCATE taxguard_case_file_seals']) await expect(db.pool.query(sql)).rejects.toThrow('CASE_FILE_SEAL_IMMUTABLE');
  });
});

describe('comparing the stored files of a case', () => {
  const sha = (text: string) => createHash('sha256').update(text).digest('hex'), files = new Map<string, string>(), reads: string[] = [];
  const reader = async (path: string) => { reads.push(path); const text = files.get(path); if (text === undefined) throw new VaultIntegrationError('VAULT_STORAGE_READ_FAILED'); return Buffer.from(text); };
  const store = (c: pg.Pool | pg.Client = db.pool, read = reader) => new CaseFollowUpStore(pgRpc(c), read);
  const doc = async (id: string, text: string, quarantine = 'CLEAN') => { files.set('vault/' + id, text); await db.pool.query(`INSERT INTO taxguard_documents(document_id, tenant_id, client_id, engagement_id, tax_year, case_id, version, hash, mime_type, quarantine_status, created_by, storage_path)
    VALUES ($1::varchar, '${T}', '${C}', $2, ${currentYear}, $3, 1, $4, 'application/pdf', $5, 'fu-prep', 'vault/' || $1::varchar)`, [id, engagementOf.current, caseOf.current, sha(text), quarantine]); };
  it('names a changed and a lost file, reads each file once and tells nobody a path or a checksum', async () => {
    await doc('fb-good', 'synthetic good'); await doc('fb-changed', 'synthetic original'); await doc('fb-lost', 'synthetic lost'); await doc('fb-waiting', 'synthetic waiting', 'QUARANTINED');
    expect(await store().fileBytes(T, caseOf.current, 'fu-prep')).toEqual({ documents: 3, matches: 0, neverChecked: 3, oldestCheck: null, problems: [] });
    files.set('vault/fb-changed', 'synthetic 0riginal'); files.delete('vault/fb-lost'); const seal = await store().sealFile(T, caseOf.current, 'fu-rev');
    expect(await store().checkSeal(T, caseOf.current, 'fu-rev', seal.sealId)).toMatchObject({ intact: true }); // the recorded checksums alone do not show it
    expect(await store().compareFiles(T, caseOf.current, 'fu-rev')).toMatchObject({ checked: 3, remaining: 0 }); expect([...reads].sort()).toEqual(['vault/fb-changed', 'vault/fb-good', 'vault/fb-lost']);
    const state = await store().fileBytes(T, caseOf.current, 'fu-prep');
    expect(state).toMatchObject({ documents: 3, matches: 1, neverChecked: 0, problems: [{ id: 'fb-changed', version: 1, outcome: 'DIFFERS' }, { id: 'fb-lost', version: 1, outcome: 'UNREADABLE' }] });
    expect(JSON.stringify(state)).not.toMatch(/vault\/|[0-9a-f]{64}/); expect(await audit('DOCUMENT_INTEGRITY_FAILED', 'fb-changed')).toBe(1); expect(await audit('DOCUMENT_INTEGRITY_FAILED', 'fb-lost')).toBe(0);
    files.set('vault/fb-changed', 'synthetic original'); files.set('vault/fb-lost', 'synthetic lost'); await store().compareFiles(T, caseOf.current, 'fu-mgr');
    expect(await store().fileBytes(T, caseOf.current, 'fu-prep')).toMatchObject({ matches: 3, problems: [] });
  });
  it('goes through a large case in parts and ends, also when two people do it at once', async () => {
    for (let k = 0; k < 24; k++) await doc(`fb-many-${k}`, 'synthetic ' + k);
    const whole = async (actor: string, c: pg.Client) => { let since: string | undefined, parts = 0; for (;;) { const part = await store(c).compareFiles(T, caseOf.current, actor, since); parts++; since = part.since; if (!part.remaining || parts > 9) return parts; } };
    // A sole reader must paginate all 27 files (20 per request).
    expect(await whole('fu-rev', connections[0])).toBe(2);
    const started = (await db.pool.query('SELECT clock_timestamp()::text AS started')).rows[0].started;
    // Concurrent readers share persisted verification results. One may see the
    // other's completed page and finish earlier; the actual coverage is invariant.
    const pages = await Promise.all([whole('fu-rev', connections[0]), whole('fu-mgr', connections[1])]);
    for (const count of pages) { expect(count).toBeGreaterThanOrEqual(1); expect(count).toBeLessThanOrEqual(2); }
    const coverage = await db.pool.query(`SELECT count(DISTINCT document_id)::int AS documents
      FROM taxguard_document_byte_checks
      WHERE tenant_id = $1 AND case_id = $2 AND checked_at >= $3::timestamptz AND outcome = 'MATCHES'`, [T, caseOf.current, started]);
    expect(coverage.rows[0].documents).toBe(27);
    expect(await store().fileBytes(T, caseOf.current, 'fu-rev')).toMatchObject({ documents: 27, matches: 27, neverChecked: 0 });
  });
  it('a store that does not answer at all is an outage, not a lost file', async () => {
    const count = async () => (await db.pool.query('SELECT count(*)::int AS n FROM taxguard_document_byte_checks')).rows[0].n, before = await count();
    expect(await code(store(db.pool, async () => { throw new VaultIntegrationError('VAULT_STORAGE_UNAVAILABLE'); }).compareFiles(T, caseOf.current, 'fu-rev'))).toBe('VAULT_STORAGE_UNAVAILABLE');
    expect(await code(new CaseFollowUpStore(pgRpc(db.pool)).compareFiles(T, caseOf.current, 'fu-rev'))).toBe('VAULT_STORAGE_UNAVAILABLE'); expect(await count()).toBe(before);
  });
  it('is for the reviewer and managers of this case; the database accepts only files of the case and real checksums', async () => {
    expect(await code(store().compareFiles(T, caseOf.current, 'fu-prep'))).toBe('CASE_FILE_SEAL_DENIED'); for (const f of ['fileBytes', 'compareFiles'] as const) { expect(await code(store()[f](T, caseOf.current, 'fu-out'))).toBe('CASE_NOT_FOUND'); expect(await code(store()[f](T2, caseOf.current, 'fu-mgr'))).toBe('CASE_NOT_FOUND'); }
    const record = async (actor: string, observed: unknown, on = caseOf.current) => (await pgRpc(db.pool).rpc('taxguard_case_file_bytes_record', { p_tenant: T, p_case: on, p_actor: actor, p_since: new Date().toISOString(), p_observed: observed })).error?.message;
    expect(await record('fu-prep', [{ documentId: 'fb-good', version: 1, sha256: sha('synthetic good') }])).toBe('CASE_FILE_SEAL_DENIED'); expect(await record('fu-mgr', [{ documentId: 'fb-good', version: 1, sha256: null }], caseOf.two)).toBe('CASE_DOCUMENT_NOT_FOUND');
    for (const bad of [[], {}, [{ documentId: 'fb-good', version: 1 }], [{ documentId: 'fb-good', version: 1, sha256: 'abc' }], [{ documentId: 'fb-good', version: '1', sha256: null }], [{}]]) expect(await record('fu-rev', bad), JSON.stringify(bad)).toBe('CASE_INPUT_INVALID');
    for (const since of ['yesterday', '2020-01-01T00:00:00Z', '2199-01-01T00:00:00Z']) expect(await code(store().compareFiles(T, caseOf.current, 'fu-rev', since)), since).toMatch(/INPUT_INVALID$/);
    for (const sql of [`UPDATE taxguard_document_byte_checks SET outcome = 'MATCHES'`, 'DELETE FROM taxguard_document_byte_checks', 'TRUNCATE taxguard_document_byte_checks']) await expect(db.pool.query(sql)).rejects.toThrow('DOCUMENT_CHECK_IMMUTABLE');
  });
});

it('browser roles reach neither the tables nor the functions; confirmed history cannot be rewritten', async () => {
  const f = await db.pool.query(`SELECT proname, has_function_privilege('anon', oid, 'EXECUTE') OR has_function_privilege('authenticated', oid, 'EXECUTE') AS browser, has_function_privilege('service_role', oid, 'EXECUTE') AS server
    FROM pg_proc WHERE proname IN ('taxguard_notice_record','taxguard_notice_move','taxguard_notice_list','taxguard_case_renew','taxguard_renewal_item_propose','taxguard_renewal_item_decide','taxguard_renewal_get','taxguard_case_file_seal','taxguard_case_file_seals_list','taxguard_case_file_check','taxguard_case_file_bytes_state','taxguard_case_file_bytes_next','taxguard_case_file_bytes_record') ORDER BY 1`);
  expect(f.rows).toHaveLength(13); expect(f.rows.every(r => !r.browser && r.server)).toBe(true);
  const t = await db.pool.query(`SELECT relname, relrowsecurity, has_table_privilege('authenticated', oid, 'SELECT') OR has_table_privilege('anon', oid, 'SELECT') OR has_table_privilege('service_role', oid, 'INSERT') AS open
    FROM pg_class WHERE relname IN ('taxguard_official_notices','taxguard_case_renewals','taxguard_case_renewal_items','taxguard_case_file_seals','taxguard_document_byte_checks') ORDER BY 1`);
  expect(t.rows).toEqual(['taxguard_case_file_seals', 'taxguard_case_renewal_items', 'taxguard_case_renewals', 'taxguard_document_byte_checks', 'taxguard_official_notices'].map(relname => ({ relname, relrowsecurity: true, open: false })));
});
