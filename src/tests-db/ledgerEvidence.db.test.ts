import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { SqlLedgerStore } from '../server/taxguard/bookkeeping/sqlLedgerStore';

// Documents that support ledger entries (proposal 20270101100000) on a real PostgreSQL server. Synthetic data only.
const T = 'tenantEvid', C = 'evClient', S = { tenantId: T, clientId: C }, cash = '00000000-0000-4000-8000-0000000ee010', equity = '00000000-0000-4000-8000-0000000ee030';
let db: TestDatabase; let ledger: SqlLedgerStore; const entry: Record<number, string> = {};
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.code ?? String(e));
const doc = (id: string, { client = C, year = 2025, status = 'VERIFIED', quarantine = 'CLEAN', version = 1, hash = 'a', category = 'bank_statement' } = {}) => db.pool.query(`INSERT INTO taxguard_documents
  (document_id, tenant_id, client_id, engagement_id, tax_year, version, hash, mime_type, status, quarantine_status, category, file_name, created_by)
  VALUES ($1, '${T}', $2, 'ev-eng', $3, $4, repeat($5, 64), 'application/pdf', $6, $7, $9, $8, 'ev-seed')`, [id, client, year, version, hash, status, quarantine, `${id}-v${version}.pdf`, category]);
let n = 0;
const post = (year: number, documentIds: string[] = [], actor = 'ev-acct') => ledger.postEntry(S, actor, { idempotencyKey: 'ev-entry-' + ++n, taxYear: year, postingDate: `${year}-02-01`, description: 'Synthetic contribution ' + n,
  lines: [{ accountId: cash, debit: 100, credit: 0 }, { accountId: equity, debit: 0, credit: 100 }], documentIds });
const row = async (year: number, id: string, actor = 'ev-acct') => (await ledger.evidence(S, actor, year)).entries.find((e: any) => e.entryId === id);

beforeAll(async () => {
  db = await startDatabase(); ledger = new SqlLedgerStore(pgRpc(db.pool));
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic practice'), ('tenantEvid2', 'Other practice');
    INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'ev-client', 'Synthetic Client'), ('${T}', 'evOther', 'ev-client2', 'Other Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status, client_id) VALUES ('${T}', 'ev-admin', 'admin', 'active', NULL), ('${T}', 'ev-acct', 'accountant', 'active', NULL), ('${T}', 'ev-acct2', 'accountant', 'active', NULL),
      ('${T}', 'ev-rev', 'reviewer', 'active', NULL), ('${T}', 'ev-25', 'bookkeeper', 'active', NULL), ('${T}', 'ev-out', 'accountant', 'active', NULL), ('${T}', 'ev-client', 'client', 'active', '${C}'), ('tenantEvid2', 'ev-foreign', 'admin', 'active', NULL);
    INSERT INTO taxguard_staff_assignments(id, tenant_id, client_id, engagement_id, tax_year, role, user_id, assigned_by, status, effective_from) VALUES
      ('ev-1', '${T}', '${C}', NULL, NULL, 'preparer', 'ev-acct', 'ev-admin', 'ACTIVE', now() - interval '1 day'), ('ev-2', '${T}', '${C}', NULL, NULL, 'preparer_assistant', 'ev-acct2', 'ev-admin', 'ACTIVE', now() - interval '1 day'),
      ('ev-3', '${T}', '${C}', NULL, NULL, 'reviewer', 'ev-rev', 'ev-admin', 'ACTIVE', now() - interval '1 day'), ('ev-4', '${T}', '${C}', 'ev-eng', 2025, 'bookkeeper', 'ev-25', 'ev-admin', 'ACTIVE', now() - interval '1 day')`);
  await ledger.createAccounts(S, 'ev-admin', [{ id: cash, accountNumber: '1010', accountName: 'Cash', accountType: 'ASSET', accountSubtype: 'BANK' } as any, { id: equity, accountNumber: '3010', accountName: 'Equity', accountType: 'EQUITY', accountSubtype: 'EQUITY' } as any]);
  for (const year of [2024, 2025]) await ledger.openPeriod(S, 'ev-admin', year, `${year}-FY`, `${year}-01-01`, `${year}-12-31`);
  await doc('ev-statement'); await doc('ev-old-year', { year: 2024 }); await doc('ev-foreign-doc', { client: 'evOther' });
  await doc('ev-passport', { category: 'identity' }); await doc('ev-waiting', { status: 'PENDING_REVIEW' }); await doc('ev-unsafe', { quarantine: 'QUARANTINED' });
  for (const year of [2024, 2025]) entry[year] = (await post(year)).id;
}, 240_000);
afterAll(async () => { await db?.stop(); });

describe('documents behind ledger entries', () => {
  it('a new entry can name only documents of its own client; a reversal is never blocked', async () => {
    for (const id of ['ev-nowhere', 'ev-foreign-doc']) expect(await code(post(2025, [id])), id).toBe('LEDGER_DOCUMENT_NOT_FOUND');
    const made = await post(2025, ['ev-statement']);
    expect(made.documentProvenanceIds).toEqual(['ev-statement']);
    expect(await code(ledger.reverseEntry(S, 'ev-acct', { idempotencyKey: 'ev-reverse-1', entryId: made.id, postingDate: '2025-03-01', reason: 'Synthetic reversal' }))).toBe('OK');
  });

  it('only a verified, clean document of this client can be linked, by staff with both the year and the document in scope', async () => {
    for (const id of ['ev-nowhere', 'ev-foreign-doc', 'ev-waiting', 'ev-unsafe']) expect(await code(ledger.linkEvidence(S, 'ev-acct', entry[2025], id)), id).toBe('LEDGER_DOCUMENT_NOT_FOUND');
    for (const actor of ['ev-client', 'ev-out', 'ev-foreign']) { expect(await code(ledger.linkEvidence(S, actor, entry[2025], 'ev-statement')), actor).toBe('LEDGER_ACCESS_DENIED'); expect(await code(ledger.evidence(S, actor, 2025)), actor).toBe('LEDGER_ACCESS_DENIED'); }
    expect(await code(ledger.linkEvidence(S, 'ev-25', entry[2024], 'ev-statement'))).toBe('ENTRY_NOT_FOUND');
    expect(await code(ledger.linkEvidence(S, 'ev-25', entry[2025], 'ev-old-year'))).toBe('LEDGER_DOCUMENT_NOT_FOUND');
    expect(await code(ledger.evidence(S, 'ev-25', 2024))).toBe('LEDGER_ACCESS_DENIED');
    expect((await ledger.evidence(S, 'ev-25', 2025)).documents.map((d: any) => d.documentId)).toEqual(['ev-statement']);
    expect((await ledger.evidence(S, 'ev-acct', 2025)).documents.map((d: any) => d.documentId)).toContain('ev-passport'); // a bookkeeper is not even told its name
    expect(await code(ledger.linkEvidence(S, 'ev-25', entry[2025], 'ev-passport'))).toBe('LEDGER_DOCUMENT_NOT_FOUND');
  });

  it('a link is made once, changes no entry, and the year reports what has no document', async () => {
    const before = (await ledger.read(S, 'ev-admin', 2025)).entries.find(e => e.id === entry[2025]), open = await ledger.evidence(S, 'ev-acct', 2025);
    const made = await Promise.all([1, 2, 3].map(() => ledger.linkEvidence(S, 'ev-acct', entry[2025], 'ev-statement', 'February deposit')));
    expect(new Set(made.map(m => m.evidenceId)).size).toBe(1); expect(made.filter(m => !m.replayed)).toHaveLength(1);
    const now = await ledger.evidence(S, 'ev-acct', 2025);
    expect([now.total, open.unsupported - now.unsupported, open.unsupportedCents - now.unsupportedCents]).toEqual([open.total, 1, 10000]);
    expect(now.entries.find((e: any) => e.entryId === entry[2025])).toMatchObject({ supported: true, evidence: [{ documentId: 'ev-statement', version: 1, fileName: 'ev-statement-v1.pdf', note: 'February deposit', current: true }] });
    expect((await ledger.read(S, 'ev-admin', 2025)).entries.find(e => e.id === entry[2025])).toEqual(before);
    // A document the reader may not open keeps its name to itself.
    await ledger.linkEvidence(S, 'ev-acct', entry[2025], 'ev-old-year');
    expect((await row(2025, entry[2025], 'ev-25')).evidence.map((x: any) => x.fileName)).toEqual(['ev-statement-v1.pdf', null]);
  });

  it('a replaced document no longer supports the entry until its new version is linked', async () => {
    await db.pool.query(`UPDATE taxguard_documents SET status = 'SUPERSEDED' WHERE document_id = 'ev-statement'; UPDATE taxguard_documents SET status = 'SUPERSEDED' WHERE document_id = 'ev-old-year'`);
    await doc('ev-statement', { version: 2, hash: 'b' });
    expect(await row(2025, entry[2025])).toMatchObject({ supported: false, evidence: [{ current: false }, { current: false }] });
    expect(await code(ledger.linkEvidence(S, 'ev-acct', entry[2025], 'ev-statement'))).toBe('LEDGER_EVIDENCE_OUTDATED');
    const old = (await row(2025, entry[2025])).evidence[0].evidenceId;
    expect(await code(ledger.removeEvidence(S, 'ev-acct2', old, 'Not mine to remove'))).toBe('LEDGER_REVIEWER_REQUIRED');
    expect(await code(ledger.removeEvidence(S, 'ev-acct', old, 'no'))).toBe('LEDGER_INPUT_INVALID');
    expect(await code(ledger.removeEvidence(S, 'ev-rev', old, 'Replaced by version 2'))).toBe('OK');
    expect(await code(ledger.removeEvidence(S, 'ev-rev', old, 'Replaced by version 2'))).toBe('LEDGER_EVIDENCE_ALREADY_REMOVED');
    expect((await ledger.linkEvidence(S, 'ev-acct', entry[2025], 'ev-statement')).documentVersion).toBe(2);
    expect((await row(2025, entry[2025])).supported).toBe(true);
  });

  it('an assignment that ends while the link waits stops it', async () => {
    const holder = await db.pool.connect();
    try {
      await holder.query('BEGIN'); await holder.query('SELECT 1 FROM taxguard_ledger_entries WHERE entry_id = $1 FOR UPDATE', [entry[2024]]);
      const waiting = code(ledger.linkEvidence(S, 'ev-acct2', entry[2024], 'ev-statement'));
      for (let i = 0; i < 100; i++) { if ((await db.pool.query(`SELECT count(*)::int AS n FROM pg_stat_activity WHERE wait_event_type = 'Lock'`)).rows[0].n) break; await new Promise(r => setTimeout(r, 20)); }
      await db.pool.query(`UPDATE taxguard_staff_assignments SET status = 'REVOKED' WHERE id = 'ev-2'`);
      await holder.query('COMMIT');
      expect(await waiting).toBe('LEDGER_ACCESS_DENIED');
    } finally { holder.release(); }
  });

  it('links are never changed or deleted, nobody reaches the table directly, and the log names no file', async () => {
    for (const sql of [`UPDATE taxguard_ledger_evidence SET document_id = 'x'`, `UPDATE taxguard_ledger_evidence SET removed_at = NULL, removed_by = NULL, removal_reason = NULL`, 'DELETE FROM taxguard_ledger_evidence', 'TRUNCATE taxguard_ledger_evidence'])
      await expect(db.pool.query(sql), sql).rejects.toThrow('LEDGER_EVIDENCE_IMMUTABLE');
    expect((await db.pool.query(`SELECT r.rolname FROM pg_roles r WHERE r.rolname IN ('anon','authenticated','service_role') AND has_table_privilege(r.oid, 'taxguard_ledger_evidence', 'SELECT')`)).rows).toEqual([]);
    const log = (await db.pool.query(`SELECT action, metadata::text AS m FROM taxguard_audit_log WHERE tenant_id = '${T}' AND action LIKE 'LEDGER_EVIDENCE%'`)).rows;
    expect(new Set(log.map(r => r.action))).toEqual(new Set(['LEDGER_EVIDENCE_LINKED', 'LEDGER_EVIDENCE_REMOVED'])); expect(log.map(r => r.m).join()).not.toMatch(/\.pdf|deposit/);
  });
});
