import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';

let pg: DbClient;
let server: http.Server;
let baseUrl = '';
const tokens: Record<string, string> = {};

async function login(email: string, password: string): Promise<string> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  const body = await res.json();
  expect(res.status).toBe(200);
  return body.token;
}

const headers = (token: string) => ({ authorization: `Bearer ${token}`, 'content-type': 'application/json' });

beforeAll(async () => {
  pg = await createPgAdapter({ databaseUrl: '', pgliteDir: 'memory://' });
  await ensureSchema(pg);
  await seedDatabase(pg);
  const app = createTaxGuardApp(pg);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  tokens.admin = await login('admin@destriatax.com', 'DemoAdminPassword123!');
  tokens.accountant = await login('staff@destriatax.com', 'DemoStaffPassword123!');

  // Seed an unassigned client to verify cross-client authorization.
  await pg.query(
    `INSERT INTO taxguard_clients (client_id, tenant_id, legal_name, email, taxpayer_type, onboarding_status)
     VALUES ('cli_r12_other', 'tenant_destria_default', 'Other R12 Client', 'r12other@example.test', 'INDIVIDUAL', 'SUBMITTED')`,
  );

  // Clean, VERIFIED document + extractions on CLIENT-1001.
  await pg.query(
    `INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, engagement_id, tax_year, category, file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
     VALUES
       ('doc_r12_clean', 1, 'tenant_destria_default', 'CLIENT-1001', 'eng_2025', 2025, 'income', 'w2-2025.pdf', 'application/pdf', 100, 'hash_clean', 'k/clean.pdf', 'VERIFIED', 'CLEAN', 'usr-admin-01', 'admin'),
       ('doc_r12_pending', 1, 'tenant_destria_default', 'CLIENT-1001', 'eng_2025', 2025, 'income', 'w2-pending.pdf', 'application/pdf', 100, 'hash_pending', 'k/pending.pdf', 'PENDING_REVIEW', 'CLEAN', 'usr-admin-01', 'admin')`,
  );

  await pg.query(
    `INSERT INTO taxguard_evidence_extractions (field_id, tenant_id, client_id, document_id, doc_version, field_key, proposed_value, verified_value, confidence, decision)
     VALUES
       ('ext_r12_unreviewed', 'tenant_destria_default', 'CLIENT-1001', 'doc_r12_clean', 1, 'wages', '1000.00'::jsonb, NULL, 0.95, NULL),
       ('ext_r12_ok', 'tenant_destria_default', 'CLIENT-1001', 'doc_r12_clean', 1, 'wages', '1250.50'::jsonb, '" 1250.50 "'::jsonb, 0.98, 'ACCEPTED'),
       ('ext_r12_text', 'tenant_destria_default', 'CLIENT-1001', 'doc_r12_clean', 1, 'employer', '"Acme"'::jsonb, '"Acme"'::jsonb, 0.98, 'ACCEPTED'),
       ('ext_r12_pending_doc', 'tenant_destria_default', 'CLIENT-1001', 'doc_r12_pending', 1, 'wages', '500.00'::jsonb, '500'::jsonb, 0.95, 'ACCEPTED')`,
  );
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await pg.close();
});

describe('R12: record reviewed extraction as certified tax fact', () => {
  const payload = { category: 'wages', subcategory: 'w2_box1', description: 'W-2 Box 1 wages' };

  it('rejects unreviewed extraction with 409 EXTRACTION_NOT_VERIFIED', async () => {
    const res = await fetch(`${baseUrl}/api/vault/clients/CLIENT-1001/extractions/ext_r12_unreviewed/record`, {
      method: 'POST', headers: headers(tokens.admin), body: JSON.stringify(payload),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('EXTRACTION_NOT_VERIFIED');
  });

  it('rejects non-numeric extraction with 409 EXTRACTION_NOT_AN_AMOUNT', async () => {
    const res = await fetch(`${baseUrl}/api/vault/clients/CLIENT-1001/extractions/ext_r12_text/record`, {
      method: 'POST', headers: headers(tokens.admin), body: JSON.stringify(payload),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('EXTRACTION_NOT_AN_AMOUNT');
  });

  it('rejects extraction whose source document is not VERIFIED+CLEAN with 409 SOURCE_DOCUMENT_NOT_ACCEPTED', async () => {
    const res = await fetch(`${baseUrl}/api/vault/clients/CLIENT-1001/extractions/ext_r12_pending_doc/record`, {
      method: 'POST', headers: headers(tokens.admin), body: JSON.stringify(payload),
    });
    expect(res.status).toBe(409);
    expect((await res.json()).code).toBe('SOURCE_DOCUMENT_NOT_ACCEPTED');
  });

  it('records accepted extraction once, trims string amount, and rejects duplicates with 409', async () => {
    const ok = await fetch(`${baseUrl}/api/vault/clients/CLIENT-1001/extractions/ext_r12_ok/record`, {
      method: 'POST', headers: headers(tokens.admin), body: JSON.stringify(payload),
    });
    expect(ok.status).toBe(201);
    const body = await ok.json();
    expect(body.record).toMatchObject({ category: 'wages', subcategory: 'w2_box1', sourceDocumentId: 'doc_r12_clean' });
    expect(Number(body.record.normalizedValue)).toBe(1250.5);

    const dup = await fetch(`${baseUrl}/api/vault/clients/CLIENT-1001/extractions/ext_r12_ok/record`, {
      method: 'POST', headers: headers(tokens.admin), body: JSON.stringify(payload),
    });
    expect(dup.status).toBe(409);
    expect((await dup.json()).code).toBe('EXTRACTION_ALREADY_RECORDED');
  });

  it('denies unassigned staff access to another client extraction', async () => {
    const denied = await fetch(`${baseUrl}/api/vault/clients/cli_r12_other/extractions/ext_r12_ok/record`, {
      method: 'POST', headers: headers(tokens.accountant), body: JSON.stringify(payload),
    });
    expect([403, 404]).toContain(denied.status);
  });
});
