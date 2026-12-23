import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID as T, seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { generateSessionToken, hashPassword, newId } from '../server/security/authSecurity';

/** MR38: professional records come only from what a person entered, never from a default. Synthetic data only. */
let db: DbClient;
let server: Server;
let base = '';
const tokens: Record<string, string> = {};

async function call(who: string, method: string, path: string, body?: unknown) {
  const r = await fetch(base + '/api' + path, { method, headers: { Authorization: 'Bearer ' + tokens[who], 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await r.text();
  return { status: r.status, json: text ? JSON.parse(text) : null };
}
const count = async (table: string, client = 'CA') => (await db.query<{ n: number }>(`SELECT count(*)::int n FROM ${table} WHERE client_id = $1`, [client])).rows[0].n;
const caseOf = (client: string) => `/case-authority/${T}/${client}/eng_2025_${client}/cases/2025`;
async function document(id: string, client: string, status = 'VERIFIED', quarantine = 'CLEAN', year = 2025) {
  await db.query(`INSERT INTO taxguard_documents (document_id, tenant_id, client_id, tax_year, category, file_name, mime_type, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
    VALUES ($1,$2,$3,$6,'income',$1 || '.pdf','application/pdf','h','k',$4,$5,'x','client')`, [id, T, client, status, quarantine, year]);
}
async function extraction(field: string, client: string, doc: string, value: unknown, key = 'w2.box1_wages') {
  await db.query(`INSERT INTO taxguard_evidence_extractions (field_id, tenant_id, client_id, document_id, doc_version, field_key, proposed_value, provider)
    VALUES ($1,$2,$3,$4,1,$5,$6::jsonb,'SYNTHETIC')`, [field, T, client, doc, key, JSON.stringify(value)]);
}
const verify = (field: string, body: object, who = 'acct-a') => call(who, 'POST', `/vault/clients/CA/extractions/${field}/verify`, body);
const record = (field: string, body: object, who = 'acct-a') => call(who, 'POST', `/vault/clients/CA/extractions/${field}/record`, body);

beforeAll(async () => {
  db = await createPgAdapter({ pgliteDir: 'memory://' });
  await ensureSchema(db);
  await seedDatabase(db);
  for (const [id, role] of [['acct-a', 'accountant'], ['acct-b', 'accountant'], ['cli-a', 'client'], ['cli-b', 'client']]) {
    await db.query(`INSERT INTO taxguard_identities (id, tenant_id, email, password_hash, name, role, status) VALUES ($1,$2,$3,$4,$5,$6,'active')`,
      [id, T, `${id}@example.test`, hashPassword('Synthetic-Only-38!'), `Synthetic ${id}`, role]);
  }
  for (const [id, owner, staff] of [['CA', 'cli-a', 'acct-a'], ['CB', 'cli-b', 'acct-b']])
    await db.query(`INSERT INTO taxguard_clients (client_id, tenant_id, identity_id, legal_name, email, assigned_accountant_uid, onboarding_status)
      VALUES ($1,$2,$3,$4,$5,$6,'APPROVED')`, [id, T, owner, `Synthetic ${id}`, `${id}@example.test`, staff]);
  // A session takes its client from the client record, so it is opened last.
  for (const id of ['acct-a', 'acct-b', 'cli-a', 'cli-b']) {
    const { rawToken, tokenHash } = generateSessionToken();
    await db.query(`SELECT * FROM taxguard_create_session($1, $2, $3, 30, 480, 'x', 'vitest')`, [newId('sess'), tokenHash, id]);
    tokens[id] = rawToken;
  }
  await document('doc-a', 'CA'); await document('doc-b', 'CB');
  await document('doc-wait', 'CA', 'PENDING_REVIEW'); await document('doc-old', 'CA', 'VERIFIED', 'CLEAN', 2024);
  server = createTaxGuardApp(db).listen(0, '127.0.0.1');
  await new Promise<void>(resolve => server.once('listening', () => resolve()));
  base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
}, 60000);
afterAll(async () => { server.closeAllConnections(); await new Promise<void>(r => server.close(() => r())); await db.close(); });

describe('nothing professional is invented from an empty or partial request', () => {
  it('certifies a tax fact only from a stated category, amount and description', async () => {
    const good = { category: 'wages', subcategory: 'Form W-2', description: 'Synthetic wages', amount: 100, sourceDocumentId: 'doc-a' };
    for (const body of [{}, { ...good, amount: undefined }, { ...good, amount: 'abc' }, { ...good, amount: '' }, { ...good, amount: null }, { ...good, category: '' }, { ...good, description: ' ' }, { ...good, amount: 1e15 }])
      expect((await call('acct-a', 'POST', caseOf('CA') + '/records', body)).status, JSON.stringify(body)).toBe(400);
    expect(await count('taxguard_reviewed_facts')).toBe(0);
    expect((await call('acct-a', 'POST', caseOf('CA') + '/records', good)).status).toBe(201);
    // A real zero is an answer; a missing amount is not.
    expect((await call('acct-a', 'POST', caseOf('CA') + '/records', { ...good, amount: 0 })).status).toBe(201);
    await db.query(`DELETE FROM taxguard_reviewed_facts WHERE client_id = 'CA'`);
  });
  it('accepts as source only an accepted document of the same client and year', async () => {
    const body = { category: 'wages', subcategory: 'Form W-2', description: 'Synthetic wages', amount: 100 };
    for (const sourceDocumentId of ['doc-b', 'doc-wait', 'doc-old', 'none'])
      expect((await call('acct-a', 'POST', caseOf('CA') + '/records', { ...body, sourceDocumentId })), sourceDocumentId).toMatchObject({ status: 409, json: { code: 'SOURCE_DOCUMENT_NOT_ACCEPTED' } });
    expect(await count('taxguard_reviewed_facts')).toBe(0);
  });
  it('never records an empty reconciliation as balanced', async () => {
    for (const path of [caseOf('CA') + '/reconciliations', '/accounting/clients/CA/reconciliations']) {
      for (const body of [{ taxYear: 2025 }, { taxYear: 2025, category: 'Synthetic bank', statementBalance: 5 }, { taxYear: 2025, statementBalance: 5, bookBalance: 5 }, { taxYear: 2025, category: 'Synthetic bank', statementBalance: 'x', bookBalance: 5 }])
        expect((await call('acct-a', 'POST', path, body)).status, path + JSON.stringify(body)).toBe(400);
    }
    expect(await count('taxguard_reconciliations')).toBe(0);
    expect((await call('acct-a', 'POST', caseOf('CA') + '/reconciliations', { category: 'Synthetic bank', sourceTotal: 10, recordedTotal: 10 })).json.reconciliation.status).toBe('BALANCED');
  });
  it('never proposes a plan or cites an authority nobody entered', async () => {
    for (const body of [{}, { title: 'Synthetic plan' }, { advisoryBasis: 'Synthetic basis' }, { title: 'Synthetic plan', advisoryBasis: 'Synthetic basis', projectedSavings: 'lots' }])
      expect((await call('acct-a', 'POST', caseOf('CA') + '/planning', body)).status).toBe(400);
    expect(await count('taxguard_planning_scenarios')).toBe(0);
  });
  it('records a government notice only with its issuer, code, title and due date', async () => {
    const good = { clientId: 'CA', taxYear: 2025, jurisdiction: 'IRS', noticeCode: 'SYN-1', title: 'Synthetic notice', dueDate: '2027-01-31' };
    for (const missing of ['jurisdiction', 'noticeCode', 'title', 'dueDate']) expect((await call('acct-a', 'POST', '/monitoring/notices', { ...good, [missing]: undefined })).status, missing).toBe(400);
    for (const dueDate of ['2027-02-31', 'soon']) expect((await call('acct-a', 'POST', '/monitoring/notices', { ...good, dueDate })).status).toBe(400);
    expect(await count('taxguard_monitoring_items')).toBe(0);
    expect((await call('acct-a', 'POST', '/monitoring/notices', good)).status).toBe(201);
  });
  it('does not assume a filing status', async () => {
    expect((await call('acct-a', 'POST', caseOf('CA') + '/1040-calculation', {}))).toMatchObject({ status: 400, json: { code: 'FILING_STATUS_REQUIRED' } });
    expect(await count('taxguard_tax_calculations')).toBe(0);
  });
  it('grants bookkeeping write access only when the client says so', async () => {
    const path = '/bookkeeping/sync/write-authorize/client';
    for (const body of [{}, { provider: 'QUICKBOOKS' }, { authorize: true }, { provider: 'QUICKBOOKS', authorize: 'yes' }]) expect((await call('cli-a', 'POST', path, { clientId: 'CA', ...body })).status, JSON.stringify(body)).toBe(400);
    expect((await call('acct-a', 'POST', path, { clientId: 'CA', provider: 'QUICKBOOKS', authorize: true })).status).toBe(403);
    expect(await count('taxguard_sync_authorizations')).toBe(0);
    expect((await call('cli-a', 'POST', path, { clientId: 'CA', provider: 'QUICKBOOKS', authorize: true })).json).toEqual({ provider: 'QUICKBOOKS', writeAuthorized: true });
  });
});

describe('extraction review', () => {
  it('keeps the accepted value, reads a correction as the screens send it, and decides once', async () => {
    await extraction('f1', 'CA', 'doc-a', 5000); await extraction('f2', 'CA', 'doc-a', 5000); await extraction('f3', 'CA', 'doc-a', 5000);
    expect((await verify('f1', { decision: 'ACCEPTED' })).status).toBe(200);
    expect((await verify('f2', { decision: 'CORRECTED', value: 5100.25 })).status).toBe(200);
    expect((await verify('f3', { decision: 'REJECTED' })).status).toBe(200);
    expect((await verify('f1', { decision: 'CORRECTED', value: 1 }))).toMatchObject({ status: 409, json: { code: 'EXTRACTION_ALREADY_VERIFIED' } });
    const rows = (await db.query(`SELECT field_id, decision, verified_value v FROM taxguard_evidence_extractions ORDER BY field_id`)).rows;
    expect(rows).toEqual([{ field_id: 'f1', decision: 'ACCEPTED', v: 5000 }, { field_id: 'f2', decision: 'CORRECTED', v: 5100.25 }, { field_id: 'f3', decision: 'REJECTED', v: null }]);
  });
});

describe('a reviewed extraction becomes a tax fact', () => {
  const body = { category: 'wages', subcategory: 'Form W-2', description: 'Synthetic box 1' };
  it('records the reviewed value with its document, once', async () => {
    const first = await record('f2', body);
    expect(first).toMatchObject({ status: 201, json: { record: { normalizedValue: 5100.25, category: 'wages', sourceDocumentId: 'doc-a', extractionId: 'f2' } } });
    expect((await Promise.all([record('f2', body), record('f2', body)])).map(r => r.status)).toEqual([409, 409]);
    const facts = (await db.query(`SELECT normalized_value::float8 v, source_document_id d, certified_by c FROM taxguard_reviewed_facts WHERE client_id = 'CA'`)).rows;
    expect(facts).toEqual([{ v: 5100.25, d: 'doc-a', c: 'acct-a' }]);
    expect((await db.query(`SELECT count(*)::int n FROM taxguard_audit_log WHERE action = 'TAX_FACT_CERTIFIED' AND client_id = 'CA' AND details->>'extractionId' = 'f2'`)).rows[0].n).toBe(1);
  });
  it('refuses anything not reviewed, rejected, not an amount, not accepted or not this client\'s', async () => {
    await extraction('raw', 'CA', 'doc-a', 1); await extraction('text', 'CA', 'doc-a', 'ACME', 'w2.employer_name');
    await extraction('wait', 'CA', 'doc-wait', 1); await extraction('other', 'CB', 'doc-b', 1);
    await verify('text', { decision: 'ACCEPTED' }); await verify('wait', { decision: 'ACCEPTED' });
    const code = async (field: string) => (await record(field, body)).json.code;
    expect(await code('raw')).toBe('EXTRACTION_NOT_VERIFIED');
    expect(await code('f3')).toBe('EXTRACTION_NOT_VERIFIED');
    expect(await code('text')).toBe('EXTRACTION_NOT_AN_AMOUNT');
    expect(await code('wait')).toBe('SOURCE_DOCUMENT_NOT_ACCEPTED');
    expect(await code('other')).toBe('EXTRACTION_NOT_FOUND');
    expect((await record('f1', body, 'acct-b')).status).toBe(403);
    expect((await record('f1', body, 'cli-a')).status).toBe(403);
    expect((await record('f1', { ...body, category: '' })).status).toBe(400);
    expect(await count('taxguard_reviewed_facts')).toBe(1);
  });
  it('refuses a fact once the return is approved', async () => {
    await call('acct-a', 'GET', '/client-dashboard/summary?clientId=CA&taxYear=2025');
    await db.query(`UPDATE taxguard_workflow_cases SET active_stage = 11 WHERE client_id = 'CA' AND tax_year = 2025`);
    expect((await record('f1', body)).json.code).toBe('RETURN_LOCKED');
    await db.query(`UPDATE taxguard_workflow_cases SET active_stage = 4 WHERE client_id = 'CA' AND tax_year = 2025`);
  });
});

describe('a certified fact the calculation does not use', () => {
  it('makes the result provisional and names the category', async () => {
    await db.query(`DELETE FROM taxguard_reviewed_facts WHERE client_id = 'CA'`);
    const add = (category: string) => call('acct-a', 'POST', caseOf('CA') + '/records', { category, subcategory: 'Synthetic', description: 'Synthetic item', amount: 1000, sourceDocumentId: 'doc-a' });
    const calculate = async () => (await call('acct-a', 'POST', caseOf('CA') + '/1040-calculation', { filingStatus: 'SINGLE' })).json.calculation;
    await add('wages');
    expect(await calculate()).toMatchObject({ calculationStatus: 'CALCULATED', provisionalReasons: [] });
    await add('capital_gains');
    expect(await calculate()).toMatchObject({ calculationStatus: 'PROVISIONAL', provisionalReasons: ['CERTIFIED_FACTS_NOT_IN_CALCULATION'], unusedCategories: ['capital_gains'] });
  });
});
