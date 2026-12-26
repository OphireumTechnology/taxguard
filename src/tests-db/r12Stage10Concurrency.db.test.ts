import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { startDatabase, type TestDatabase } from './harness';
import http from 'node:http';

// Real disposable PostgreSQL concurrency suite for AG-D020..AG-D023 (multiple pooled connections).
const scope = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025 };
let server: TestDatabase;
let db: DbClient;
let pool: pg.Pool;
let appServer: http.Server;
let baseUrl = '';
let workflow: LiveWorkflowRepository;
let adminToken = '';

beforeAll(async () => {
  server = await startDatabase({ empty: true });
  const o = server.pool.options as pg.PoolConfig;
  await server.pool.query('CREATE DATABASE r12_conc');
  const url = `postgres://${o.user}:${encodeURIComponent(String(o.password))}@${o.host}:${o.port}/r12_conc`;
  db = await createPgAdapter({ databaseUrl: url });
  await ensureSchema(db);
  await seedDatabase(db);
  pool = new pg.Pool({ connectionString: url, max: 4 });
  workflow = new LiveWorkflowRepository(db);

  const app = createTaxGuardApp(db);
  appServer = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => appServer.once('listening', r));
  baseUrl = `http://127.0.0.1:${(appServer.address() as { port: number }).port}`;

  const loginRes = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ email: 'admin@destriatax.com', password: 'DemoAdminPassword123!' }),
  });
  adminToken = (await loginRes.json()).token;

  const caseRec = await workflow.getOrCreateCase(scope.tenantId, scope.clientId, scope.taxYear);
  await pool.query(
    `UPDATE taxguard_workflow_cases SET preparer_uid = 'usr-staff-01', reviewer_uid = 'usr-reviewer-01', active_stage = 10 WHERE case_id = $1`,
    [caseRec.caseId],
  );
  await pool.query(
    `INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, engagement_id, tax_year, category, file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
     VALUES
       ('doc_pg_r12', 1, $1, $2, 'eng_2025', 2025, 'income', 'w2-pg-v1.pdf', 'application/pdf', 100, 'h1', 'k/1.pdf', 'VERIFIED', 'CLEAN', 'usr-admin-01', 'admin'),
       ('doc_pg_ver', 1, $1, $2, 'eng_2025', 2025, 'income', 'w2-sup-v1.pdf', 'application/pdf', 100, 'hs1', 'k/s1.pdf', 'SUPERSEDED', 'CLEAN', 'usr-admin-01', 'admin'),
       ('doc_pg_ver', 2, $1, $2, 'eng_2025', 2025, 'income', 'w2-sup-v2.pdf', 'application/pdf', 100, 'hs2', 'k/s2.pdf', 'VERIFIED', 'CLEAN', 'usr-admin-01', 'admin')`,
    [scope.tenantId, scope.clientId],
  );
  await pool.query(
    `INSERT INTO taxguard_evidence_extractions (field_id, tenant_id, client_id, document_id, doc_version, field_key, proposed_value, verified_value, confidence, decision)
     VALUES
       ('ext_pg_race', $1, $2, 'doc_pg_r12', 1, 'wages', '2500.00'::jsonb, '2500.00'::jsonb, 0.99, 'ACCEPTED'),
       ('ext_pg_stale', $1, $2, 'doc_pg_ver', 1, 'wages', '999.00'::jsonb, '999.00'::jsonb, 0.99, 'ACCEPTED')`,
    [scope.tenantId, scope.clientId],
  );
  await pool.query(
    `INSERT INTO taxguard_tax_calculations (calculation_id, tenant_id, client_id, engagement_id, tax_year, form_type, filing_status, payload_json, schedule_outputs, source_lineage, calculation_status, calculated_by, calculated_at)
     VALUES ('calc_pg_1', $1, $2, 'eng_2025', 2025, '1040', 'SINGLE', '{"ok":true}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'CALCULATED', 'usr-staff-01', NOW() - INTERVAL '10 minutes')
     ON CONFLICT (tenant_id, client_id, tax_year, form_type) DO UPDATE SET calculation_status = 'CALCULATED', calculated_at = NOW() - INTERVAL '10 minutes'`,
    [scope.tenantId, scope.clientId],
  );
  await pool.query(
    `INSERT INTO taxguard_professional_reviews (review_id, tenant_id, client_id, tax_year, case_id, preparer_uid, reviewer_uid, checklist_json, workpaper_notes, review_status, signed_off_by, signed_off_at)
     VALUES ('rev_pg_1', $1, $2, 2025, $3, 'usr-staff-01', 'usr-reviewer-01', '[]'::jsonb, 'Independent review ok', 'APPROVED', 'usr-reviewer-01', NOW() - INTERVAL '5 minutes')`,
    [scope.tenantId, scope.clientId, caseRec.caseId],
  );
}, 240_000);

afterAll(async () => {
  if (appServer) await new Promise<void>((r) => appServer.close(() => r()));
  await pool?.end();
  await db?.close();
  await server?.stop();
});

describe('AG-D020..AG-D023 on real multi-connection PostgreSQL', () => {
  it('AG-D020: refuses superseded v1 extraction even when v2 is VERIFIED+CLEAN', async () => {
    await expect(workflow.recordFactFromExtraction({
      tenantId: scope.tenantId,
      clientId: scope.clientId,
      extractionId: 'ext_pg_stale',
      category: 'wages',
      subcategory: 'w2',
      description: 'Stale v1 wages',
      actorUid: 'usr-staff-01',
      actorRole: 'accountant',
    })).rejects.toMatchObject({ code: 'SOURCE_DOCUMENT_NOT_ACCEPTED', status: 409 });
  });

  it('allows exactly one certified fact under 8 simultaneous recordFactFromExtraction calls', async () => {
    const outcomes = await Promise.allSettled(
      Array.from({ length: 8 }, () => workflow.recordFactFromExtraction({
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        extractionId: 'ext_pg_race',
        category: 'wages',
        subcategory: 'w2',
        description: 'Concurrent W-2 wages',
        actorUid: 'usr-staff-01',
        actorRole: 'accountant',
      })),
    );
    const fulfilled = outcomes.filter((o) => o.status === 'fulfilled');
    const rejected = outcomes.filter((o) => o.status === 'rejected') as PromiseRejectedResult[];
    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(7);
    for (const r of rejected) {
      expect(r.reason).toMatchObject({ code: 'EXTRACTION_ALREADY_RECORDED', status: 409 });
    }
  });

  it('AG-D022 & AG-D023: serializes Stage 10 approval vs document rejection cleanly and preserves APPROVED records', async () => {
    // Run approval and rejection concurrently across real pooled PostgreSQL connections.
    const [approveRes, rejectRes] = await Promise.allSettled([
      workflow.approveTaxReturn({
        tenantId: scope.tenantId,
        clientId: scope.clientId,
        taxYear: 2025,
        attestationText: 'Concurrent Stage 10 review',
        actorUid: 'usr-reviewer-01',
        actorRole: 'reviewer',
      }),
      fetch(`${baseUrl}/api/vault/clients/${scope.clientId}/documents/doc_pg_r12/review`, {
        method: 'POST',
        headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
        body: JSON.stringify({ version: 1, decision: 'reject', clientReason: 'Concurrent rejection check' }),
      }),
    ]);

    expect(rejectRes.status).toBe('fulfilled');
    if (rejectRes.status === 'fulfilled') expect(rejectRes.value.status).toBe(200);

    const calc = await pool.query<{ calculation_status: string }>(
      `SELECT calculation_status FROM taxguard_tax_calculations WHERE tenant_id = $1 AND client_id = $2 AND tax_year = 2025 AND form_type = '1040'`,
      [scope.tenantId, scope.clientId],
    );
    const fact = await pool.query<{ status: string }>(
      `SELECT status FROM taxguard_reviewed_facts WHERE source_document_id = 'doc_pg_r12'`,
    );
    expect(fact.rows[0].status).toBe('DISPUTED');

    if (approveRes.status === 'fulfilled') {
      // Approval committed first -> calculation MUST stay APPROVED and post-approval audit flag MUST exist!
      expect(calc.rows[0].calculation_status).toBe('APPROVED');
      const flag = await pool.query(
        `SELECT 1 FROM taxguard_audit_log WHERE action = 'DOCUMENT_CHANGED_AFTER_APPROVAL' AND target_id = 'doc_pg_r12'`,
      );
      expect(flag.rows.length).toBe(1);
    } else {
      // Rejection committed first -> approval MUST have failed closed with DISPUTED_FACTS_EXIST / SOURCE_DOCUMENT_NOT_ACCEPTED / CURRENT_REVIEW_REQUIRED!
      expect(['DISPUTED_FACTS_EXIST', 'SOURCE_DOCUMENT_NOT_ACCEPTED', 'CURRENT_REVIEW_REQUIRED']).toContain(approveRes.reason?.code);
      expect(calc.rows[0].calculation_status).toBe('PROVISIONAL');
    }
  });
});
