import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { startDatabase, type TestDatabase } from './harness';

// Proposal 20270101160000: a repeated request is answered with the record it made, but only when it asks for the same
// thing. Otherwise a corrected date would be lost while the page says that it was recorded. Synthetic data only.
const T = 'tenantRepeated', C = 'RPT1001', M = 'rp-mgr';
let db: TestDatabase;
const call = (name: string, args: unknown[]) => db.pool.query(`SELECT public.${name}(${args.map((_, i) => '$' + (i + 1)).join(',')}) AS r`,
  args.map(a => a && typeof a === 'object' && !Array.isArray(a) ? JSON.stringify(a) : a)).then(q => q.rows[0].r as Record<string, unknown>);
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: Error) => e.message);
const hex = 'ab'.repeat(16), day = (n: number, hour = 15) => { const d = new Date(Date.now() + n * 86_400_000); d.setUTCHours(hour, 0, 0, 0); return d.toISOString(); };

beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic repeated requests');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'rp-client', 'Synthetic client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ('${T}', '${M}', 'practice_manager', 'active', NULL), ('${T}', 'rp-mgr2', 'practice_manager', 'active', NULL),
      ('${T}', 'rp-client', 'client', 'active', '${C}');`);
  await call('taxguard_practice_create_engagement', [T, C, M, 'eng_base_0001', 'Synthetic engagement', 'tax_preparation', null, [2025]]);
  await db.pool.query(`UPDATE taxguard_engagements SET status = 'active' WHERE tenant_id = $1`, [T]);
}, 240_000);
afterAll(async () => { await db?.stop(); });

type Case = { send: (input: Record<string, unknown>, actor?: string) => Promise<Record<string, unknown>>; input: Record<string, unknown>; other: Record<string, unknown>; refusal: string; again: Record<string, unknown>; table: string };
const engagementId = 'eng_base_0001';
const cases: Record<string, Case> = {
  deadline: { send: (i, a = M) => call('taxguard_practice_add_deadline', [T, C, a, 'ddl_repeat_0001', i]), table: 'taxguard_deadlines', refusal: 'PRACTICE_IDEMPOTENCY_CONFLICT', again: { created: false },
    input: { title: 'Synthetic filing date', category: 'filing', dueDate: '2027-04-15T00:00:00Z', authorityType: 'STATUTORY', sourceCitation: 'Synthetic source', taxYear: 2025 },
    other: { title: 'Another title', category: 'extension', dueDate: '2027-04-18T00:00:00Z', authorityType: 'MANUAL', sourceCitation: 'Another source', taxYear: 2024 } },
  task: { send: (i, a = M) => call('taxguard_practice_create_task', [T, C, a, 'task_repeat_001', i]), table: 'taxguard_practice_tasks', refusal: 'PRACTICE_IDEMPOTENCY_CONFLICT', again: { created: false },
    input: { title: 'Synthetic task', description: 'Text', priority: 'HIGH', dueDate: '2027-02-01T00:00:00Z', assignedUserId: M, engagementId, taxYear: 2025, taskType: 'REVIEW' },
    other: { title: 'Another task', description: 'Another text', priority: 'LOW', dueDate: '2027-02-02T00:00:00Z', assignedUserId: 'rp-mgr2', engagementId: '', taxYear: 2024, taskType: 'CALL' } },
  engagement: { send: (i, a = M) => call('taxguard_practice_create_engagement', [T, C, a, 'eng_repeat_001', i.title, i.type, i.description, i.years]), table: 'taxguard_engagements', refusal: 'PRACTICE_IDEMPOTENCY_CONFLICT', again: { created: false },
    input: { title: 'Synthetic books', type: 'bookkeeping', description: 'Text', years: [2024, 2025] }, other: { title: 'Another title', type: 'payroll', description: 'Another text', years: [2023, 2025] } },
  'document request': { send: (i, a = M) => call('taxguard_docreq_create', [T, C, a, 'req_' + hex, i]), table: 'taxguard_doc_requests', refusal: 'DOC_REQUEST_IDEMPOTENCY_CONFLICT', again: { created: false },
    input: { engagementId, taxYear: 2025, title: 'Synthetic W-2', category: 'income', dueDate: '2027-02-01', instructions: 'Text', required: true, minDocuments: 1 },
    other: { title: 'Another paper', category: 'deductions', dueDate: '2027-02-02', instructions: 'Another text', required: false, minDocuments: 2, taxYear: 2024 } },
  appointment: { send: (i, a = M) => call('taxguard_apt_create', [T, C, a, 'apt_' + hex, 'rp-apt-key-1', i]), table: 'taxguard_appointments', refusal: 'IDEMPOTENCY_KEY_REUSED', again: { replayed: true },
    input: { title: 'Synthetic meeting', mode: 'PHONE', category: 'GENERAL', startsAt: day(10), endsAt: day(10, 16), timezone: 'America/New_York', agenda: 'Text', internalNote: 'Note', staffUid: M, confirm: true },
    other: { title: 'Another meeting', mode: 'IN_PERSON', startsAt: day(10, 14), endsAt: day(10, 17), timezone: 'America/Chicago', agenda: 'Another text', internalNote: 'Another note', staffUid: 'rp-mgr2', confirm: false } },
  'legal matter': { send: (i, a = M) => call('taxguard_legal_create', [T, C, a, 'lgl_' + hex, 'rp-lgl-key-1', i]), table: 'taxguard_legal_matters', refusal: 'IDEMPOTENCY_KEY_REUSED', again: { replayed: true },
    input: { title: 'Synthetic matter', category: 'estate_trust', summary: 'Text', filingDeadline: '2027-06-01', publicRecordReference: 'Synthetic 1', disclaimerAcknowledged: true, disclaimerVersion: 'v1' },
    other: { title: 'Another matter', summary: 'Another text', filingDeadline: '2027-06-02', publicRecordReference: 'Synthetic 2', engagementId } },
  'other accountant': { send: (i, a = 'rp-client') => call('taxguard_rar_create', [T, C, a, 'rar_' + hex, 'rp-rar-key-1', i]), table: 'taxguard_reassignment_requests', refusal: 'IDEMPOTENCY_KEY_REUSED', again: { replayed: true },
    input: { reason: 'Synthetic reason for a change', preferredSpecialization: 'Trusts' }, other: { reason: 'Another reason for a change', preferredSpecialization: 'Payroll' } },
};

describe('a repeated request with the same key', () => {
  it.each(Object.keys(cases))('%s: the same content gives the same record, other content is refused and changes nothing', async name => {
    const c = cases[name], rows = async () => JSON.stringify((await db.pool.query(`SELECT * FROM ${c.table} WHERE tenant_id = $1`, [T])).rows);
    await c.send(c.input); const before = await rows();
    expect(await c.send(c.input)).toMatchObject(c.again);
    for (const [field, value] of Object.entries(c.other)) expect([field, await code(c.send({ ...c.input, [field]: value }))]).toEqual([field, c.refusal]);
    if (name !== 'other accountant') expect(await code(c.send(c.input, 'rp-mgr2'))).toBe(c.refusal); // the key belongs to the person who sent it
    expect(await rows()).toBe(before);
  });
  it('a late repetition is still accepted after someone else moved the record on', async () => {
    await call('taxguard_practice_reassign_task', [T, C, M, 'task_repeat_001', 'rp-mgr2', 1, 'Synthetic handover']);
    expect(await cases.task.send(cases.task.input)).toMatchObject({ created: false });
    await call('taxguard_practice_resolve_deadline', [T, C, M, 'ddl_repeat_0001', 'MET', 'Synthetic date was met']);
    expect(await cases.deadline.send(cases.deadline.input)).toMatchObject({ created: false });
    await db.pool.query(`UPDATE taxguard_appointments SET title = 'Changed later', version = 2 WHERE tenant_id = $1`, [T]);
    await db.pool.query(`UPDATE taxguard_legal_matters SET title = 'Changed later', version = 2 WHERE tenant_id = $1`, [T]);
    expect(await cases.appointment.send(cases.appointment.input)).toMatchObject({ replayed: true });
    expect(await cases['legal matter'].send(cases['legal matter'].input)).toMatchObject({ replayed: true });
  });
  it('unreadable values are refused in plain codes, and a checklist can be applied again with another date', async () => {
    expect(await code(cases['document request'].send({ ...cases['document request'].input, taxYear: 'x' }))).toBe('DOC_REQUEST_INPUT_INVALID');
    expect(await code(cases.task.send({ ...cases.task.input, dueDate: 'x' }))).toBe('PRACTICE_INPUT_INVALID');
    await call('taxguard_docreq_template_upsert', [T, M, { templateId: 'tpl_repeat', name: 'Synthetic list', items: [{ title: 'Synthetic paper', category: 'income' }] }]);
    const use = (due: string) => call('taxguard_docreq_apply_template', [T, C, M, 'tpl_repeat', engagementId, 2025, due]);
    expect(await use('2027-03-01')).toMatchObject({ created: 1 }); expect(await use('2027-03-02')).toMatchObject({ created: 0 });
  });
});
