import type pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { SqlLedgerStore } from '../server/taxguard/bookkeeping/sqlLedgerStore';
import { BookToTaxStore } from '../server/taxguard/bookkeeping/bookToTaxStore';
import { TaxEngineStore } from '../server/taxguard/taxEngine/taxEngineStore';

// Proposal 20261226100000: a bank reconciliation, a research memo or a tax conclusion that is sent again, because its answer
// was lost, is stored once. A second one was not only untidy: each open one keeps the case from going on. Synthetic data.
const T = 'tenantDrafts', C = 'rdClient', S = { tenantId: T, clientId: C }, N = 8, bank = '00000000-0000-4000-8000-00000000d010', second = '00000000-0000-4000-8000-00000000d020';
let db: TestDatabase, connections: pg.Client[] = [], caseId = '', E = '';
const code = (p: Promise<unknown>) => p.then(() => 'OK', (e: any) => e?.code ?? String(e));
const count = async (table: string) => (await db.pool.query(`SELECT count(*)::int AS n FROM ${table} WHERE tenant_id = $1`, [T])).rows[0].n as number;
const audits = async (action: string) => (await db.pool.query('SELECT count(*)::int AS n FROM taxguard_audit_log WHERE tenant_id = $1 AND action = $2', [T, action])).rows[0].n as number;
const doc = (id: string) => db.pool.query(`INSERT INTO taxguard_documents(document_id, tenant_id, client_id, engagement_id, tax_year, case_id, version, hash, mime_type, status, quarantine_status, created_by)
  VALUES ($1, $2, $3, $4, 2025, $5, 1, repeat('a', 64), 'application/pdf', 'VERIFIED', 'CLEAN', 'rd-client')`, [id, T, C, E, caseId]);
beforeAll(async () => {
  db = await startDatabase(); connections = await Promise.all(Array.from({ length: N }, () => db.connect()));
  await db.pool.query(`INSERT INTO taxguard_tenants(id, name) VALUES ('${T}', 'Synthetic drafts practice'); INSERT INTO taxguard_clients(tenant_id, client_id, owner_uid, name) VALUES ('${T}', '${C}', 'rd-client', 'Synthetic Client');
    INSERT INTO taxguard_members(tenant_id, uid, role, status) VALUES ('${T}', 'rd-mgr', 'practice_manager', 'active'), ('${T}', 'rd-admin', 'admin', 'active'), ('${T}', 'rd-prep', 'accountant', 'active'), ('${T}', 'rd-rev', 'reviewer', 'active')`);
  const practice = new PracticeStore(pgRpc(db.pool));
  E = (await practice.createEngagement(T, C, 'rd-mgr', 'rd-engagement', { title: 'Synthetic return', type: 'tax_preparation', taxYears: [2025] })).engagementId;
  await practice.setEngagementStatus(T, C, 'rd-mgr', E, 'active', 1);
  for (const [role, userId] of [['preparer', 'rd-prep'], ['reviewer', 'rd-rev']]) await practice.assign(T, C, 'rd-mgr', 'rd-assign-' + role, { engagementId: E, taxYear: 2025, role, userId, reason: 'Initial staffing' });
  caseId = (await new CaseStore(pgRpc(db.pool)).create(T, C, 'rd-mgr', 'rd-case-key-1', { engagementId: E, taxYear: 2025, returnFamily: '1040' })).caseId;
  await new SqlLedgerStore(pgRpc(db.pool)).createAccounts(S, 'rd-admin', [bank, second].map((id, i) => ({ id, accountNumber: `10${i + 1}0`, accountName: `Bank ${i}`, accountType: 'ASSET', accountSubtype: 'BANK' }) as any));
}, 240_000);
afterAll(async () => { await Promise.all(connections.map(c => c.end())); await db?.stop(); });

describe('starting a bank reconciliation', () => {
  const start = (rpc: ReturnType<typeof pgRpc>, change: object = {}) => new SqlLedgerStore(rpc).startReconciliation(S, 'rd-admin',
    { accountId: bank, taxYear: 2025, statementStart: '2025-03-01', statementEnd: '2025-03-31', beginningBalance: 0, endingBalance: 0, ...change });
  it(`sent ${N} times at once and once more later, it is one reconciliation with one audit entry`, async () => {
    const ids = await Promise.all(connections.map(c => start(pgRpc(c)))); ids.push(await start(pgRpc(db.pool)));
    expect(new Set(ids).size).toBe(1); expect(await count('taxguard_ledger_reconciliations')).toBe(1); expect(await audits('LEDGER_RECONCILIATION_STARTED')).toBe(1);
  });
  it('another period, another balance or another account is another reconciliation', async () => {
    const ids = [await start(pgRpc(db.pool), { statementStart: '2025-04-01', statementEnd: '2025-04-30' }), await start(pgRpc(db.pool), { endingBalance: 1 }), await start(pgRpc(db.pool), { accountId: second })];
    expect(new Set(ids).size).toBe(3); expect(await count('taxguard_ledger_reconciliations')).toBe(4);
  });
  it('once it is finalized, the same statement cannot be opened again', async () => {
    const id = await start(pgRpc(db.pool)); await new SqlLedgerStore(pgRpc(db.pool)).finalizeReconciliation(S, 'rd-admin', id);
    expect(await code(start(pgRpc(db.pool)))).toBe('RECONCILIATION_ALREADY_CLOSED'); expect(await count('taxguard_ledger_reconciliations')).toBe(4);
  });
});

describe('opening a research memo', () => {
  const open = (rpc: ReturnType<typeof pgRpc>, question: string, actor = 'rd-prep') => new TaxEngineStore(rpc).openResearch(T, actor, caseId, question) as Promise<any>;
  it('sent again while it is a draft, it is one memo; another question or person makes another', async () => {
    const all = await Promise.all(connections.map(c => open(pgRpc(c), 'Is the synthetic question asked once?')));
    expect(await count('taxguard_tax_research_memos')).toBe(1); expect(await audits('TAX_RESEARCH_OPENED')).toBe(1);
    expect(new Set(all.map(m => JSON.stringify(m))).size).toBe(1); expect(await open(pgRpc(db.pool), '  Is the synthetic question asked once? ')).toEqual(all[0]);
    await open(pgRpc(db.pool), 'Is this another synthetic question?'); await open(pgRpc(db.pool), 'Is the synthetic question asked once?', 'rd-rev');
    expect(await count('taxguard_tax_research_memos')).toBe(3);
  });
});

describe('proposing a conclusion', () => {
  const body = { type: 'INCOME_INCLUSION', statement: 'Synthetic wages are included in income.', amount: '5000.00', links: [{ type: 'EVIDENCE', ref: 'document:rd-a' }, { type: 'EVIDENCE', ref: 'document:rd-b' }] };
  const propose = (rpc: ReturnType<typeof pgRpc>, change: object = {}) => new TaxEngineStore(rpc).proposeConclusion(T, 'rd-prep', caseId, { ...body, ...change }) as Promise<any>;
  it('sent again while it is a draft, it is one conclusion, also with its sources in another order', async () => {
    await doc('rd-a'); await doc('rd-b');
    const all = await Promise.all(connections.map(c => propose(pgRpc(c)))); all.push(await propose(pgRpc(db.pool), { links: [...body.links].reverse(), amount: '5000' }));
    expect(new Set(all.map(k => k.conclusionId)).size).toBe(1); expect(await count('taxguard_tax_conclusions')).toBe(1); expect(await audits('TAX_CONCLUSION_PROPOSED')).toBe(1);
  });
  it('another amount, no amount, or fewer sources make another conclusion', async () => {
    for (const change of [{ amount: '5000.01' }, { amount: null }, { links: [body.links[0]] }]) await propose(pgRpc(db.pool), change);
    expect(await count('taxguard_tax_conclusions')).toBe(4);
  });
  it('a body that is not valid is still refused', async () => {
    for (const change of [{ links: null }, { links: 'x' }, { links: ['x'] }, { links: [] }, { links: [body.links[0], body.links[0]] }, { type: 'NONE' }]) expect(await code(propose(pgRpc(db.pool), change))).toBe('TAX_CONCLUSION_INPUT_INVALID');
    expect(await count('taxguard_tax_conclusions')).toBe(4);
  });
});

// Proposal 20261226140000.
describe('adding a citation to a research memo', () => {
  const cite = (rpc: ReturnType<typeof pgRpc>, memo: string, change: object = {}) => new TaxEngineStore(rpc).citeResearch(T, 'rd-prep', memo, { authorityLevel: 'SECONDARY', reference: 'Synthetic handbook, page 4', note: 'Supports the synthetic answer', ...change }) as Promise<any>;
  it('sent again it is one citation, also at the same moment; another note, reference or level is another', async () => {
    const memo = (await new TaxEngineStore(pgRpc(db.pool)).openResearch(T, 'rd-prep', caseId, 'Is a synthetic citation stored once?') as any).memo_id as string;
    const stored = async () => (await db.pool.query('SELECT citation_no AS n FROM taxguard_tax_research_citations WHERE memo_id = $1 ORDER BY 1', [memo])).rows.map(r => r.n);
    const all = await Promise.all(connections.map(c => code(cite(pgRpc(c), memo)))); expect(new Set(all)).toEqual(new Set(['OK'])); await cite(pgRpc(db.pool), memo, { note: '  Supports the synthetic answer ' });
    expect(await stored()).toEqual([1]);
    for (const change of [{ note: 'Another synthetic note' }, { reference: 'Synthetic handbook, page 5' }, { authorityLevel: 'INTERNAL_GUIDANCE' }]) await cite(pgRpc(db.pool), memo, change);
    // Different ones at the same moment all get their own number.
    expect(await Promise.all(connections.map((c, i) => code(cite(pgRpc(c), memo, { note: `Synthetic parallel note ${i}` }))))).toEqual(connections.map(() => 'OK'));
    expect(await stored()).toEqual(Array.from({ length: 4 + N }, (_, i) => i + 1));
  });
});

describe('making a book-to-tax workpaper', () => {
  const make = (rpc: ReturnType<typeof pgRpc>, forCase: string | null = caseId, actor = 'rd-prep') => new BookToTaxStore(rpc).generateWorkpaper(T, C, actor, 2025, '1040', forCase ?? undefined) as Promise<any>;
  it('with the same figures it is the same open workpaper; new figures, another case or another person make a new one', async () => {
    await db.pool.query(`INSERT INTO taxguard_b2t_mapping_sets(tenant_id, client_id, tax_year, return_family, version, status, prepared_by, reviewed_by, reviewed_at) VALUES ($1, $2, 2025, '1040', 1, 'APPROVED', 'rd-prep', 'rd-rev', now())`, [T, C]);
    const all = await Promise.all(connections.map(c => make(pgRpc(c)))); all.push(await make(pgRpc(db.pool)));
    expect(new Set(all.map(w => w.workpaperId)).size).toBe(1); expect(await count('taxguard_b2t_workpapers')).toBe(1); expect(await audits('B2T_WORKPAPER_GENERATED')).toBe(1);
    await make(pgRpc(db.pool), null); await make(pgRpc(db.pool), caseId, 'rd-admin'); expect(await count('taxguard_b2t_workpapers')).toBe(3);
    await new SqlLedgerStore(pgRpc(db.pool)).postEntry(S, 'rd-admin', { idempotencyKey: 'rd-entry-1', taxYear: 2025, postingDate: '2025-05-01', description: 'Synthetic transfer', lines: [{ accountId: bank, debit: 10, credit: 0 }, { accountId: second, debit: 0, credit: 10 }] } as any);
    expect((await make(pgRpc(db.pool))).workpaperId).not.toBe(all[0].workpaperId); expect(await count('taxguard_b2t_workpapers')).toBe(4);
  });
  it('one that was already reviewed does not come back: the same figures are a new workpaper', async () => {
    const first = await make(pgRpc(db.pool)); await db.pool.query(`UPDATE taxguard_b2t_workpapers SET status = 'REJECTED', reviewed_by = 'rd-rev', reviewed_at = now() WHERE workpaper_id = $1`, [first.workpaperId]);
    expect((await make(pgRpc(db.pool))).workpaperId).not.toBe(first.workpaperId);
  });
});
