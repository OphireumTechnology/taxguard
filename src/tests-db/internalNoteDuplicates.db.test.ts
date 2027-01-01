import { randomUUID } from 'node:crypto';
import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';

// Proposal 20261226090000: an internal note that is sent again, because its answer was lost, is stored once. Synthetic data.
const T = 'tenantNotes', T2 = 'tenantNotesOther', C = 'noClient', N = 8;
let db: TestDatabase, connections: pg.Client[] = [], practice: PracticeStore, cases: CaseStore, E = '', caseId = '';
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.code ?? String(e));
const notes = async (body: string) => (await db.pool.query('SELECT note_id::text AS id, author_uid, case_id, engagement_id FROM taxguard_engagement_notes WHERE body = $1 ORDER BY 1', [body])).rows;
const audits = async (id: string) => (await db.pool.query(`SELECT count(*)::int AS n FROM taxguard_audit_log WHERE action IN ('PRACTICE_NOTE_ADDED','CASE_NOTE_ADDED') AND metadata->>'noteId' = $1`, [id])).rows[0].n;
beforeAll(async () => {
  db = await startDatabase(); connections = await Promise.all(Array.from({ length: N }, () => db.connect()));
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic notes practice'), ('${T2}', 'Other synthetic practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'no-client', 'Synthetic Client'), ('${T}', 'noClient2', 'no-client2', 'Second Synthetic Client'), ('${T2}', '${C}', 'no-client3', 'Other Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'no-mgr', 'practice_manager', 'active'), ('${T}', 'no-prep', 'accountant', 'active'),
      ('${T}', 'no-rev', 'reviewer', 'active'), ('${T}', 'no-out', 'accountant', 'active'), ('${T2}', 'no-mgr', 'practice_manager', 'active')`);
  practice = new PracticeStore(pgRpc(db.pool)); cases = new CaseStore(pgRpc(db.pool));
  E = (await practice.createEngagement(T, C, 'no-mgr', 'no-engagement', { title: 'Synthetic return', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'no-mgr', E, 'active', 1);
  for (const [role, userId] of [['preparer', 'no-prep'], ['reviewer', 'no-rev']])
    await practice.assign(T, C, 'no-mgr', 'no-assign-' + role, { engagementId: E, taxYear: 2025, role, userId, reason: 'Initial staffing' });
  caseId = (await cases.create(T, C, 'no-mgr', 'no-case-key-1', { engagementId: E, taxYear: 2025, returnFamily: '1040' })).caseId;
}, 240_000);
afterAll(async () => { await Promise.all(connections.map(c => c.end())); await db?.stop(); });

describe.each([
  ['client note', (rpc: ReturnType<typeof pgRpc>, key: string, body: string, actor = 'no-prep') => new PracticeStore(rpc).addNote(T, C, actor, key, body, E)],
  ['case note', (rpc: ReturnType<typeof pgRpc>, key: string, body: string, actor = 'no-prep') => new CaseStore(rpc).addNote(T, caseId, actor, key, body)],
] as const)('%s', (kind, add) => {
  const pool = () => pgRpc(db.pool);
  it('sent again with the same key it is stored, and recorded, once', async () => {
    const body = `Synthetic ${kind} repeated`, first = await add(pool(), 'repeat-key-1', body), again = await add(pool(), 'repeat-key-1', body);
    expect(first.created).toBe(true); expect(again).toEqual({ noteId: first.noteId, created: false });
    expect(await notes(body)).toHaveLength(1); expect(await audits(first.noteId)).toBe(1);
  });
  it(`${N} copies at the same moment are one note`, async () => {
    const body = `Synthetic ${kind} at once`, answers = await Promise.all(connections.map(c => add(pgRpc(c), 'at-once-key-1', body)));
    expect(new Set(answers.map(a => a.noteId)).size).toBe(1); expect(answers.filter(a => a.created)).toHaveLength(1);
    expect(await notes(body)).toHaveLength(1); expect(await audits(answers[0].noteId)).toBe(1);
  });
  it('another text under the same key is refused and changes nothing', async () => {
    const body = `Synthetic ${kind} first text`; await add(pool(), 'conflict-key-1', body);
    expect(await code(add(pool(), 'conflict-key-1', body + ' changed'))).toBe('PRACTICE_IDEMPOTENCY_CONFLICT');
    expect(await notes(body)).toHaveLength(1); expect(await notes(body + ' changed')).toHaveLength(0);
  });
  it('the same text on purpose, with a new key, is a second note; two people never share a key', async () => {
    const body = `Synthetic ${kind} on purpose`; await add(pool(), 'purpose-key-1', body); await add(pool(), 'purpose-key-2', body); await add(pool(), 'purpose-key-1', body, 'no-rev');
    expect((await notes(body)).map(n => n.author_uid).sort()).toEqual(['no-prep', 'no-prep', 'no-rev']);
  });
  it('spaces around the text do not make a repeated note a different one', async () => {
    const first = await add(pool(), 'spaces-key-1', `  Synthetic ${kind} spaces `);
    expect(await add(pool(), 'spaces-key-1', `Synthetic ${kind} spaces`)).toEqual({ noteId: first.noteId, created: false });
  });
  it('without a usable key, or without the right to the client, nothing is stored', async () => {
    const body = `Synthetic ${kind} refused`;
    for (const key of ['', 'short', 'has space in it']) expect(await code((async () => add(pool(), key, body))())).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect(await code(add(pool(), 'outsider-key-1', body, 'no-out'))).toMatch(/_NOT_FOUND$|_DENIED$/); expect(await notes(body)).toHaveLength(0);
  });
});

describe('the database itself', () => {
  const args = (extra: object) => ({ p_tenant: T, p_client: C, p_actor: 'no-mgr', p_engagement: null, p_body: 'Synthetic direct note', ...extra });
  it('refuses a missing note number, and no version without one is left', async () => {
    expect((await pgRpc(db.pool).rpc('taxguard_practice_add_note', args({ p_note: null }))).error?.message).toBe('IDEMPOTENCY_KEY_REQUIRED');
    expect((await pgRpc(db.pool).rpc('taxguard_case_add_note', { p_tenant: T, p_case: caseId, p_actor: 'no-prep', p_body: 'x', p_note: null })).error?.message).toBe('IDEMPOTENCY_KEY_REQUIRED');
    const all = await db.pool.query(`SELECT proname, pronargs::int AS n, prosecdef, has_function_privilege('service_role', oid, 'EXECUTE') AS server, has_function_privilege('anon', oid, 'EXECUTE') OR has_function_privilege('authenticated', oid, 'EXECUTE') AS browser
      FROM pg_proc WHERE proname IN ('taxguard_practice_add_note','taxguard_case_add_note') ORDER BY 1`);
    expect(all.rows).toEqual([{ proname: 'taxguard_case_add_note', n: 5, prosecdef: true, server: true, browser: false }, { proname: 'taxguard_practice_add_note', n: 6, prosecdef: true, server: true, browser: false }]);
  });
  it('a note number that belongs to a case note or to another engagement is a conflict, never a success', async () => {
    const id = randomUUID(), rpc = pgRpc(db.pool);
    expect((await rpc.rpc('taxguard_case_add_note', { p_tenant: T, p_case: caseId, p_actor: 'no-mgr', p_body: 'Synthetic direct note', p_note: id })).data).toEqual({ noteId: id, created: true });
    for (const engagement of [null, E]) expect((await rpc.rpc('taxguard_practice_add_note', args({ p_note: id, p_engagement: engagement }))).error?.message).toBe('PRACTICE_IDEMPOTENCY_CONFLICT');
  });
  it('the same key for another client or practice is another note', async () => {
    const own = await practice.addNote(T, C, 'no-mgr', 'shared-key-1', 'Synthetic shared'), other = await practice.addNote(T, 'noClient2', 'no-mgr', 'shared-key-1', 'Synthetic shared'), foreign = await practice.addNote(T2, C, 'no-mgr', 'shared-key-1', 'Synthetic shared');
    expect(new Set([own.noteId, other.noteId, foreign.noteId]).size).toBe(3);
  });
});
