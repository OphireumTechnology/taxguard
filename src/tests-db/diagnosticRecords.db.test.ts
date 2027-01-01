import type pg from 'pg';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { resultsFrom } from '../server/diagnostics/evidence';
import { DIAGNOSTIC_CHECKS } from '../shared/diagnosticCatalog';

// Proposal 20261227120000 (books, invoices, documents and assignments in the diagnostics) on real PostgreSQL. Synthetic data only.
const T = 'recA', T2 = 'recB', HASH: Record<string, string> = {}, SHA = 'a'.repeat(64);
let db: TestDatabase, n = 0;
const rpc = async (name: string, args: Record<string, unknown>) => { const r = await pgRpc(db.pool).rpc(name, args); return r.error ? { code: r.error.message } : r.data as any; };
/** A user id belongs to one person in the whole database, so the second practice has its own. */
const uidOf = (actor: string, tenant: string) => tenant === T ? actor : actor + '-b';
const who = (actor: string, tenant = T) => ({ p_tenant: tenant, p_actor: uidOf(actor, tenant), p_hash: HASH[tenant + actor] ?? 'f'.repeat(64) });
const answer = async (id: string, tenant = T) => (await rpc('taxguard_diagnostic_collect_records', who('adm1', tenant))).find((a: any) => a.checkId === id);
/** Damage that the triggers of the product refuse; only this makes such rows possible. */
const past = async (work: (c: pg.PoolClient) => Promise<unknown>) => {
  const c = await db.pool.connect();
  try { await c.query('BEGIN; SET LOCAL session_replication_role = replica'); await work(c); await c.query('COMMIT'); } catch (e) { await c.query('ROLLBACK'); throw e; } finally { c.release(); }
};

beforeAll(async () => {
  db = await startDatabase();
  for (const tenant of [T, T2]) {
    await db.pool.query(`INSERT INTO taxguard_tenants(id, name, status) VALUES ($1, 'Synthetic', 'active')`, [tenant]);
    await db.pool.query(`INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ($1, 'c1', 'cl', 'Synthetic client')`, [tenant]);
    await db.pool.query(`INSERT INTO taxguard_engagements(tenant_id, client_id, engagement_id) VALUES ($1, 'c1', 'e1')`, [tenant]);
    for (const year of [2024, 2025]) await db.pool.query(`INSERT INTO taxguard_tax_years(tenant_id, client_id, engagement_id, tax_year) VALUES ($1, 'c1', 'e1', $2)`, [tenant, year]);
    for (const [actor, role] of [['adm1', 'admin'], ['acct', 'accountant'], ['rev', 'reviewer'], ['left', 'accountant']]) {
      const uid = uidOf(actor, tenant);
      await db.pool.query(`INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ($1, $2, $3, 'active')`, [tenant, uid, role]);
      await db.pool.query(`INSERT INTO taxguard_identities(tenant_id, uid, user_data) VALUES ($1, $2, $3)`, [tenant, uid, JSON.stringify({ id: uid, tenantId: tenant, role, status: 'active' })]);
      HASH[tenant + actor] = (++n).toString(16).padStart(64, '0');
      expect(await rpc('taxguard_create_session', { p_tenant: tenant, p_uid: uid, p_token_hash: HASH[tenant + actor], p_auth_time: Math.floor(Date.now() / 1000), p_expires_at: Date.now() + 3_600_000, p_aal: 'aal2', p_verified_factor_count: 1 })).not.toHaveProperty('code');
    }
  }
}, 240_000);
afterAll(async () => { await db?.stop(); });

describe('who may use it', () => {
  it.each(['taxguard_diagnostic_collect_records', 'taxguard_diagnostic_work'])('%s refuses everybody but an administrator with a live session', async name => {
    for (const actor of ['acct', 'rev']) expect(await rpc(name, who(actor))).toEqual({ code: 'DIAGNOSTICS_ACCESS_DENIED' });
    expect(await rpc(name, { ...who('adm1'), p_hash: 'e'.repeat(64) })).toEqual({ code: 'SESSION_AUTHORITY_DENIED' });
    expect(await rpc(name, { ...who('adm1'), p_hash: HASH[T2 + 'adm1'] })).toEqual({ code: 'SESSION_AUTHORITY_DENIED' });
  });
});

it('both collectors together answer every database check exactly once', async () => {
  const answers = [...await rpc('taxguard_diagnostic_collect', who('adm1')), ...await rpc('taxguard_diagnostic_collect_records', who('adm1'))];
  expect(resultsFrom('DATABASE', answers)).toEqual(answers);
  expect(answers.map((a: any) => a.checkId).sort()).toEqual(DIAGNOSTIC_CHECKS.filter(c => c.source === 'DATABASE').map(c => c.id).sort());
});

describe('assignments', () => {
  it('finds an open case of somebody who no longer works here, not a closed one, and no case of another practice', async () => {
    const add = (tenant: string, id: string, year: number, status: string) => db.pool.query(`INSERT INTO taxguard_cases(tenant_id, client_id, engagement_id, tax_year, case_id, client_uid, preparer_uid, reviewer_uid, created_by, updated_by, status)
      VALUES ($1, 'c1', 'e1', $2, $3, 'cl', 'left', 'rev', 'adm1', 'adm1', $4)`, [tenant, year, id, status]);
    await add(T, 'case-open', 2025, 'ACTIVE'); await add(T, 'case-closed', 2024, 'CLOSED'); await add(T2, 'case-b', 2025, 'ACTIVE');
    expect(await answer('DAG03-06')).toEqual({ checkId: 'DAG03-06', outcome: 'PASS' });
    await db.pool.query(`UPDATE taxguard_members SET status = 'suspended' WHERE uid IN ('left', 'left-b')`);
    expect(await answer('DAG03-06')).toEqual({ checkId: 'DAG03-06', outcome: 'FINDING', subjects: [{ subject: 'case-open: preparer', detail: 'The person is not an active member' }] });
  });
});

describe('books', () => {
  const entry = async (c: pg.PoolClient, tenant: string, id: string, status: string, total: number, debit: number, credit: number) => {
    await c.query(`INSERT INTO taxguard_ledger_entries(tenant_id, client_id, entry_id, entry_number, tax_year, posting_date, transaction_date, description, source, status, total_cents, creator_uid, posted_at, idempotency_key, request_hash)
      VALUES ($1, 'c1', $2, $3, 2025, '2025-02-01', '2025-02-01', 'Synthetic entry', 'MANUAL', $4::varchar, $5, 'acct', CASE WHEN $4::varchar = 'POSTED' THEN now() END, $3, $6)`, [tenant, id, 'JE-' + ++n, status, total, SHA]);
    for (const [line, d, k] of [[1, debit, 0], [2, 0, credit]]) await c.query(`INSERT INTO taxguard_ledger_lines(tenant_id, client_id, entry_id, line_no, account_id, debit_cents, credit_cents) VALUES ($1, 'c1', $2, $3, 'acc', $4, $5)`, [tenant, id, line, d, k]);
  };
  it('finds an entry whose debits, credits or total differ, and leaves a rejected one alone', async () => {
    const id = Array.from({ length: 5 }, () => randomUUID());
    await past(async c => {
      await entry(c, T, id[0], 'POSTED', 100, 100, 100);
      await entry(c, T, id[1], 'POSTED', 100, 100, 90); await entry(c, T, id[2], 'PREPARED', 70, 80, 80); await entry(c, T, id[3], 'REJECTED', 100, 100, 1); await entry(c, T2, id[4], 'POSTED', 5, 5, 6);
    });
    expect((await answer('DAG05-05')).subjects.map((s: any) => s.subject)).toEqual([id[1], id[2]].sort());
    expect(JSON.stringify(await answer('DAG05-05'))).not.toMatch(/Synthetic entry|\b(100|90|80|70)\b/); // identifiers, never amounts or texts
  });
});

describe('invoices', () => {
  it('finds an invoice that disagrees with its lines, credits or payments', async () => {
    const add = async (tenant: string, id: string, status: string, total: number, paid: number, line: number, payment: number, refunded = 0) => {
      await db.pool.query(`INSERT INTO taxguard_invoices(id, tenant_id, client_id, invoice_number, status, subtotal, total, amount_paid, balance_due, due_date, created_by) VALUES ($1::varchar, $2, 'c1', $1::varchar, $3, $4, $4, $5, $4::numeric - $5::numeric, '2026-01-01', 'acct')`, [id, tenant, status, total, paid]);
      await db.pool.query(`INSERT INTO taxguard_invoice_lines(invoice_id, line_no, service_code, description, quantity, unit_rate, amount) VALUES ($1, 1, 'SYN', 'Synthetic', 1, $2, $2)`, [id, line]);
      if (payment) await db.pool.query(`INSERT INTO taxguard_invoice_payments(id, tenant_id, invoice_id, client_id, amount, refunded_amount, payment_method, recorded_by) VALUES ($1, $2, $3, 'c1', $4, $5, 'CHECK', 'acct')`, ['p-' + id, tenant, id, payment, refunded]);
    };
    await add(T, 'inv-good', 'PARTIALLY_PAID', 100, 30, 100, 50, 20); await add(T, 'inv-lines', 'ISSUED', 100, 0, 90, 0); await add(T, 'inv-paid', 'PARTIALLY_PAID', 100, 40, 100, 30);
    await add(T, 'inv-void', 'VOID', 0, 0, 100, 0); await add(T2, 'inv-b', 'ISSUED', 100, 0, 1, 0);
    expect((await answer('DAG05-06')).subjects).toEqual([{ subject: 'inv-lines', detail: 'Differs from its lines' }, { subject: 'inv-paid', detail: 'Differs from its payments' }]);
    await db.pool.query(`UPDATE taxguard_invoices SET subtotal = 90 WHERE id = 'inv-lines'`);
    expect((await answer('DAG05-06')).subjects[0]).toEqual({ subject: 'inv-lines', detail: 'Total differs from its parts' });
    await db.pool.query(`UPDATE taxguard_invoices SET total = 90, balance_due = 90 WHERE id = 'inv-lines'`);
    await db.pool.query(`INSERT INTO taxguard_invoice_credits(tenant_id, invoice_id, client_id, amount, reason, status, requested_by, decided_by) VALUES ($1, 'inv-lines', 'c1', 5, 'Synthetic', 'APPLIED', 'acct', 'adm1')`, [T]);
    expect((await answer('DAG05-06')).subjects[0]).toEqual({ subject: 'inv-lines', detail: 'Differs from its credits' });
  });
});

describe('documents', () => {
  const doc = (id: string, version: number, hash: string, tenant = T) => db.pool.query(`INSERT INTO taxguard_documents(document_id, tenant_id, client_id, engagement_id, tax_year, version, hash, mime_type, status, quarantine_status, created_by, storage_path, file_name)
    VALUES ($1::varchar, $2, 'c1', 'e1', 2025, $3::int, $4, 'application/pdf', 'VERIFIED', 'CLEAN', 'acct', 'vault/' || $1::varchar || $3::int, 'synthetic.pdf')`, [id, tenant, version, hash]);
  it('names a document without a usable checksum, and one whose file differed until a newer version replaces it', async () => {
    await doc('d-good', 1, SHA); await doc('d-none', 1, ''); await doc('d-diff', 1, SHA); await doc('d-other', 1, '', T2);
    expect(await rpc('taxguard_doc_confirm_bytes', { p_tenant: T, p_client: 'c1', p_actor: 'adm1', p_document_id: 'd-diff', p_version: 1, p_observed: 'b'.repeat(64) })).toEqual({ matches: false });
    expect((await answer('DAG05-07')).subjects).toEqual([{ subject: 'd-diff version 1', detail: 'The stored file differed from its upload' }, { subject: 'd-none version 1', detail: 'No usable checksum is recorded' }]);
    await doc('d-diff', 2, SHA); expect((await answer('DAG05-07')).subjects.map((s: any) => s.subject)).toEqual(['d-none version 1']);
    // Sealed, but its files were never read. Then one is lost, one damaged and restored.
    await db.pool.query(`UPDATE taxguard_documents SET case_id = 'case-open' WHERE tenant_id = '${T}' AND document_id IN ('d-good', 'd-diff')`); expect((await answer('DAG05-08')).outcome).toBe('PASS');
    await db.pool.query(`INSERT INTO taxguard_case_file_seals(tenant_id, case_id, seal_no, contents, contents_sha256, item_count, sealed_by) VALUES ($1, 'case-open', 1, '[{}]', $2, 1, 'rev')`, [T, SHA]);
    expect((await answer('DAG05-08')).subjects).toEqual([{ subject: 'case-open', detail: '3 stored files were never compared' }]);
    const compared = async (good: string | null) => { const r = await rpc('taxguard_case_file_bytes_record', { p_tenant: T, p_case: 'case-open', p_actor: 'adm1', p_since: new Date().toISOString(), p_observed: [['d-good', 1, good], ['d-diff', 1, SHA], ['d-diff', 2, SHA]].map(([documentId, version, sha256]) => ({ documentId, version, sha256 })) }); expect(r.code).toBeUndefined(); };
    await compared(null); expect((await answer('DAG05-08')).outcome).toBe('PASS'); expect((await answer('DAG05-07')).subjects[0]).toEqual({ subject: 'd-good version 1', detail: 'The stored file could not be read' });
    await compared('b'.repeat(64)); expect((await answer('DAG05-07')).subjects[0]).toEqual({ subject: 'd-good version 1', detail: 'The stored file differed from its upload' });
    await compared(SHA); expect((await answer('DAG05-07')).subjects.map((s: any) => s.subject)).toEqual(['d-none version 1']);
    expect(JSON.stringify(await answer('DAG05-07'))).not.toMatch(/vault|synthetic\.pdf|[ab]{64}/);
  });
});

describe('the finding and the work', () => {
  it('a finding names the version and the environment of its last measurement, and the approvals that wait are counted', async () => {
    const results = [{ checkId: 'DAG05-06', outcome: 'FINDING', severity: 'HIGH', repair: 'HUMAN_ONLY', environment: 'synthetic-env', subjects: [{ subject: 'inv-lines' }] }];
    expect(await rpc('taxguard_diagnostic_run_record', { ...who('adm1'), p_run: randomUUID(), p_commit: 'c'.repeat(40), p_results: results })).toMatchObject({ created: true });
    const row = (await rpc('taxguard_diagnostic_findings_list', { ...who('adm1'), p_module: null, p_open: null, p_limit: 10, p_offset: 0 })).items[0];
    const get = () => rpc('taxguard_diagnostic_finding_get', { ...who('adm1'), p_finding: row.findingId });
    expect(await get()).toMatchObject({ measuredCommit: 'c'.repeat(40), measuredEnvironment: 'synthetic-env', state: 'DETECTED', events: [{ action: 'DETECTED' }] });
    let version = row.version;
    for (const to of ['INVESTIGATING', 'VALIDATED', 'RECOMMENDED']) version = (await rpc('taxguard_diagnostic_move', { ...who('adm1'), p_finding: row.findingId, p_to: to, p_version: version, p_note: 'Synthetic step', p_reference: null })).version;
    const work = await rpc('taxguard_diagnostic_work', who('adm1'));
    expect(work.waiting).toMatchObject({ corrections: 1, verifications: 0, falseAlarms: 0, journalEntries: 1, invoices: 0, credits: 0, documents: 0, agentResults: 0 });
    expect(work.steps.map((s: any) => s.to)).toEqual(['RECOMMENDED', 'VALIDATED', 'INVESTIGATING']); expect(work.steps[0]).toMatchObject({ checkId: 'DAG05-06', subject: 'inv-lines', actor: 'adm1' });
    expect(JSON.stringify(work)).not.toContain('Synthetic step'); // the text of a step stays in the finding itself
    expect(await rpc('taxguard_diagnostic_work', who('adm1', T2))).toMatchObject({ waiting: { corrections: 0, journalEntries: 0 }, steps: [] });
  });
});
