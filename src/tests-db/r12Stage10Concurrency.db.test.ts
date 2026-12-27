import pg from 'pg';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { DEFAULT_TENANT_ID, seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { evaluateStage10ApprovalEligibility } from '../server/taxguard/approvalEligibility';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';
import { startDatabase, type TestDatabase } from './harness';
import http from 'node:http';

// Real disposable PostgreSQL concurrency & Stage 10 eligibility suite (MR55 Sections 4, 5, 6, 7).
const scope = { tenantId: DEFAULT_TENANT_ID, clientId: 'CLIENT-1001', taxYear: 2025 };
let server: TestDatabase;
let db: DbClient;
let pool: pg.Pool;
let appServer: http.Server;
let baseUrl = '';
let workflow: LiveWorkflowRepository;
let adminToken = '';

async function seedCaseAndEligibleCalc(clientId: string, taxYear: number, docId: string, extId: string, amount: string) {
  const caseRec = await workflow.getOrCreateCase(scope.tenantId, clientId, taxYear);
  await pool.query(
    `UPDATE taxguard_workflow_cases SET preparer_uid = 'usr-staff-01', reviewer_uid = 'usr-reviewer-01', active_stage = 10 WHERE case_id = $1`,
    [caseRec.caseId],
  );
  await pool.query(
    `INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, engagement_id, tax_year, category, file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
     VALUES ($1, 1, $2, $3, $4, $5, 'income', 'w2-v1.pdf', 'application/pdf', 100, $6, $7, 'VERIFIED', 'CLEAN', 'usr-admin-01', 'admin')`,
    [docId, scope.tenantId, clientId, `eng_${taxYear}_${clientId}`, taxYear, `sha_${docId}_v1`, `k/${docId}/v1.pdf`],
  );
  await pool.query(
    `INSERT INTO taxguard_evidence_extractions (field_id, tenant_id, client_id, document_id, doc_version, field_key, proposed_value, verified_value, confidence, decision)
     VALUES ($1, $2, $3, $4, 1, 'wages', $5::jsonb, $5::jsonb, 0.99, 'ACCEPTED')`,
    [extId, scope.tenantId, clientId, docId, JSON.stringify(amount)],
  );
  const fact = await workflow.recordFactFromExtraction({
    tenantId: scope.tenantId,
    clientId,
    extractionId: extId,
    category: 'wages',
    subcategory: 'w2',
    description: `W-2 wages for ${docId}`,
    actorUid: 'usr-staff-01',
    actorRole: 'accountant',
  });
  await pool.query(
    `UPDATE taxguard_reviewed_facts SET certified_at = NOW() - INTERVAL '15 minutes' WHERE record_id = $1`,
    [fact.recordId],
  );
  await pool.query(
    `INSERT INTO taxguard_tax_calculations (calculation_id, tenant_id, client_id, engagement_id, tax_year, form_type, filing_status, payload_json, schedule_outputs, source_lineage, calculation_status, calculated_by, calculated_at)
     VALUES ($1, $2, $3, $4, $5, '1040', 'SINGLE', '{"ok":true}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'CALCULATED', 'usr-staff-01', NOW() - INTERVAL '10 minutes')
     ON CONFLICT (tenant_id, client_id, tax_year, form_type) DO UPDATE SET calculation_status = 'CALCULATED', calculated_at = NOW() - INTERVAL '10 minutes'`,
    [`calc_${docId}`, scope.tenantId, clientId, `eng_${taxYear}_${clientId}`, taxYear],
  );
  await pool.query(
    `INSERT INTO taxguard_professional_reviews (review_id, tenant_id, client_id, tax_year, case_id, preparer_uid, reviewer_uid, checklist_json, workpaper_notes, review_status, signed_off_by, signed_off_at)
     VALUES ($1, $2, $3, $4, $5, 'usr-staff-01', 'usr-reviewer-01', '[]'::jsonb, 'Independent review ok', 'APPROVED', 'usr-reviewer-01', NOW() - INTERVAL '5 minutes')`,
    [`rev_${docId}`, scope.tenantId, clientId, taxYear, caseRec.caseId],
  );
  return { caseRec, fact };
}

beforeAll(async () => {
  server = await startDatabase({ empty: true });
  const o = server.pool.options as pg.PoolConfig;
  await server.pool.query('CREATE DATABASE r12_conc');
  const url = `postgres://${o.user}:${encodeURIComponent(String(o.password))}@${o.host}:${o.port}/r12_conc`;
  db = await createPgAdapter({ databaseUrl: url });
  await ensureSchema(db);
  await seedDatabase(db);
  pool = new pg.Pool({ connectionString: url, max: 6 });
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
}, 240_000);

afterAll(async () => {
  if (appServer) await new Promise<void>((r) => appServer.close(() => r()));
  await pool?.end();
  await db?.close();
  await server?.stop();
});

describe('MR55 real multi-connection PostgreSQL concurrency, lineage, and Stage 10 eligibility', () => {
  it('AG-D020: refuses superseded v1 extraction even when v2 is VERIFIED+CLEAN', async () => {
    await pool.query(
      `INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, engagement_id, tax_year, category, file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
       VALUES
         ('doc_pg_ver', 1, $1, $2, 'eng_2025', 2025, 'income', 'w2-sup-v1.pdf', 'application/pdf', 100, 'hs1', 'k/s1.pdf', 'SUPERSEDED', 'CLEAN', 'usr-admin-01', 'admin'),
         ('doc_pg_ver', 2, $1, $2, 'eng_2025', 2025, 'income', 'w2-sup-v2.pdf', 'application/pdf', 100, 'hs2', 'k/s2.pdf', 'VERIFIED', 'CLEAN', 'usr-admin-01', 'admin')`,
      [scope.tenantId, scope.clientId],
    );
    await pool.query(
      `INSERT INTO taxguard_evidence_extractions (field_id, tenant_id, client_id, document_id, doc_version, field_key, proposed_value, verified_value, confidence, decision)
       VALUES ('ext_pg_stale', $1, $2, 'doc_pg_ver', 1, 'wages', '999.00'::jsonb, '999.00'::jsonb, 0.99, 'ACCEPTED')`,
      [scope.tenantId, scope.clientId],
    );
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

  it('allows exactly one certified fact with exact version & checksum under 8 simultaneous calls', async () => {
    await workflow.getOrCreateCase(scope.tenantId, scope.clientId, 2025);
    await pool.query(
      `INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, engagement_id, tax_year, category, file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
       VALUES ('doc_pg_r12', 1, $1, $2, 'eng_2025', 2025, 'income', 'w2-pg-v1.pdf', 'application/pdf', 100, 'sha_exact_v1', 'k/1.pdf', 'VERIFIED', 'CLEAN', 'usr-admin-01', 'admin')`,
      [scope.tenantId, scope.clientId],
    );
    await pool.query(
      `INSERT INTO taxguard_evidence_extractions (field_id, tenant_id, client_id, document_id, doc_version, field_key, proposed_value, verified_value, confidence, decision)
       VALUES ('ext_pg_race', $1, $2, 'doc_pg_r12', 1, 'wages', '2500.00'::jsonb, '2500.00'::jsonb, 0.99, 'ACCEPTED')`,
      [scope.tenantId, scope.clientId],
    );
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
    expect(outcomes.filter((o) => o.status === 'fulfilled')).toHaveLength(1);
    const rejected = outcomes.filter((o) => o.status === 'rejected') as PromiseRejectedResult[];
    expect(rejected).toHaveLength(7);
    for (const r of rejected) expect(r.reason).toMatchObject({ code: 'EXTRACTION_ALREADY_RECORDED', status: 409 });

    const stored = await pool.query<{
      source_document_version: number;
      source_document_sha256: string;
      source_extraction_id: string;
    }>(`SELECT source_document_version, source_document_sha256, source_extraction_id FROM taxguard_reviewed_facts WHERE source_document_id = 'doc_pg_r12'`);
    expect(stored.rows[0]).toEqual({
      source_document_version: 1,
      source_document_sha256: 'sha_exact_v1',
      source_extraction_id: 'ext_pg_race',
    });
  });

  it('Branch A (approval commits first): preserves immutable approval snapshot, marks downstream ineligible, and flags audit log', async () => {
    await seedCaseAndEligibleCalc(scope.clientId, 2024, 'doc_pg_a', 'ext_pg_a', '4100.00');
    const approval = await workflow.approveTaxReturn({
      tenantId: scope.tenantId,
      clientId: scope.clientId,
      taxYear: 2024,
      attestationText: 'Branch A approved first',
      actorUid: 'usr-reviewer-01',
      actorRole: 'reviewer',
    });
    expect(approval.status).toBe('APPROVED');

    // Immediately eligible before evidence change
    const before = await evaluateStage10ApprovalEligibility(pool, { tenantId: scope.tenantId, clientId: scope.clientId, taxYear: 2024 });
    expect(before.eligible).toBe(true);

    // Reject v1 AFTER approval commits
    const rej = await fetch(`${baseUrl}/api/vault/clients/${scope.clientId}/documents/doc_pg_a/review`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ version: 1, decision: 'reject', clientReason: 'Post-approval rejection Branch A' }),
    });
    expect(rej.status).toBe(200);

    // Immutable history preserved; calc stays APPROVED; fact is DISPUTED with reason
    const calc = await pool.query(`SELECT calculation_status FROM taxguard_tax_calculations WHERE tenant_id = $1 AND client_id = $2 AND tax_year = 2024 AND form_type = '1040'`, [scope.tenantId, scope.clientId]);
    expect(calc.rows[0].calculation_status).toBe('APPROVED');
    const fact = await pool.query(`SELECT status, invalidation_reason FROM taxguard_reviewed_facts WHERE source_document_id = 'doc_pg_a'`);
    expect(fact.rows[0]).toEqual({ status: 'DISPUTED', invalidation_reason: 'DOCUMENT_REJECTED' });
    const audit = await pool.query(`SELECT 1 FROM taxguard_audit_log WHERE action = 'DOCUMENT_CHANGED_AFTER_APPROVAL' AND target_id = 'doc_pg_a'`);
    expect(audit.rows.length).toBe(1);

    // Authoritative evaluator marks approval ineligible for downstream release
    const after = await evaluateStage10ApprovalEligibility(pool, { tenantId: scope.tenantId, clientId: scope.clientId, taxYear: 2024 });
    expect(after.eligible).toBe(false);
    expect(after.code).toBe('DOCUMENT_CHANGED_AFTER_APPROVAL');
    expect(after.postApprovalChanges).toBeGreaterThanOrEqual(1);
  });

  it('Branch B (rejection commits first): blocks Stage 10 approval with DISPUTED_FACTS_EXIST and downgrades calculation', async () => {
    await seedCaseAndEligibleCalc(scope.clientId, 2023, 'doc_pg_b', 'ext_pg_b', '5200.00');
    const rej = await fetch(`${baseUrl}/api/vault/clients/${scope.clientId}/documents/doc_pg_b/review`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ version: 1, decision: 'reject', clientReason: 'Pre-approval rejection Branch B' }),
    });
    expect(rej.status).toBe(200);

    await expect(workflow.approveTaxReturn({
      tenantId: scope.tenantId,
      clientId: scope.clientId,
      taxYear: 2023,
      attestationText: 'Branch B attempted approval after rejection',
      actorUid: 'usr-reviewer-01',
      actorRole: 'reviewer',
    })).rejects.toMatchObject({ code: 'DISPUTED_FACTS_EXIST', status: 409 });

    const calc = await pool.query(`SELECT calculation_status FROM taxguard_tax_calculations WHERE tenant_id = $1 AND client_id = $2 AND tax_year = 2023 AND form_type = '1040'`, [scope.tenantId, scope.clientId]);
    expect(calc.rows[0].calculation_status).toBe('PROVISIONAL');
    const approvals = await pool.query(`SELECT 1 FROM taxguard_approvals WHERE tenant_id = $1 AND client_id = $2 AND tax_year = 2023`, [scope.tenantId, scope.clientId]);
    expect(approvals.rows.length).toBe(0);
  });

  it('serializes concurrent replacement uploads with distinct versions and supersedes disputed facts cleanly', async () => {
    const { fact } = await seedCaseAndEligibleCalc(scope.clientId, 2022, 'doc_pg_c', 'ext_pg_c', '6300.00');

    // Two concurrent replacement uploads of doc_pg_c MUST allocate distinct versions (2 and 3) with zero deadlock or 500
    const upload = (tag: string) => fetch(`${baseUrl}/api/vault/clients/${scope.clientId}/upload`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({
        documentId: 'doc_pg_c',
        taxYear: 2022,
        category: 'income',
        fileName: `w2-${tag}.pdf`,
        mimeType: 'application/pdf',
        content: `%PDF-1.4\nSynthetic replacement ${tag}\n%%EOF`,
      }),
    });
    const [r1, r2] = await Promise.all([upload('r1'), upload('r2')]);
    expect([r1.status, r2.status]).toEqual([201, 201]);
    const versions = [(await r1.json()).version, (await r2.json()).version].sort((a, b) => a - b);
    expect(versions).toEqual([2, 3]);

    // Verify v3 independently (different reviewer), certify corrected extraction, and supersede old DISPUTED fact
    await pool.query(
      `UPDATE taxguard_documents SET status = 'VERIFIED', quarantine_status = 'CLEAN' WHERE document_id = 'doc_pg_c' AND version = 3`,
    );
    await pool.query(
      `INSERT INTO taxguard_evidence_extractions (field_id, tenant_id, client_id, document_id, doc_version, field_key, proposed_value, verified_value, confidence, decision)
       VALUES ('ext_pg_c_v3', $1, $2, 'doc_pg_c', 3, 'wages', '6400.00'::jsonb, '6400.00'::jsonb, 0.99, 'CORRECTED')`,
      [scope.tenantId, scope.clientId],
    );
    const corrected = await workflow.recordFactFromExtraction({
      tenantId: scope.tenantId,
      clientId: scope.clientId,
      extractionId: 'ext_pg_c_v3',
      category: 'wages',
      subcategory: 'w2',
      description: 'Corrected W-2 wages v3',
      supersedesRecordId: fact.recordId,
      actorUid: 'usr-staff-01',
      actorRole: 'accountant',
    });
    expect(corrected).toMatchObject({
      sourceDocumentVersion: 3,
      normalizedValue: 6400,
      supersedesRecordId: fact.recordId,
      status: 'RECORDED',
    });

    const oldFact = await pool.query(`SELECT status FROM taxguard_reviewed_facts WHERE record_id = $1`, [fact.recordId]);
    expect(oldFact.rows[0].status).toBe('SUPERSEDED');

    // Retrieve full fact lineage through the new GET /vault/clients/:clientId/facts endpoint
    const listed = await fetch(`${baseUrl}/api/vault/clients/${scope.clientId}/facts?taxYear=2022`, {
      headers: { authorization: `Bearer ${adminToken}` },
    });
    expect(listed.status).toBe(200);
    const facts = (await listed.json()).facts as Array<{ recordId: string; status: string; sourceDocumentVersion: number; supersedesRecordId: string | null }>;
    expect(facts.find((f) => f.recordId === corrected.recordId)?.sourceDocumentVersion).toBe(3);
    expect(facts.find((f) => f.recordId === fact.recordId)?.status).toBe('SUPERSEDED');
  });

  it('recovers cleanly after post-approval evidence change: new approval becomes eligible while old approval stays superseded/ineligible', async () => {
    const { fact: v1Fact } = await seedCaseAndEligibleCalc(scope.clientId, 2021, 'doc_pg_rec', 'ext_pg_rec_v1', '3300.00');
    const appr1 = await workflow.approveTaxReturn({
      tenantId: scope.tenantId,
      clientId: scope.clientId,
      taxYear: 2021,
      attestationText: 'Initial approval before evidence change',
      actorUid: 'usr-reviewer-01',
      actorRole: 'reviewer',
    });
    expect(appr1.status).toBe('APPROVED');

    // Evidence change after approval -> historical approval preserved, eligibility blocked
    const rej = await fetch(`${baseUrl}/api/vault/clients/${scope.clientId}/documents/doc_pg_rec/review`, {
      method: 'POST',
      headers: { authorization: `Bearer ${adminToken}`, 'content-type': 'application/json' },
      body: JSON.stringify({ version: 1, decision: 'reject', clientReason: 'Post-approval recovery test' }),
    });
    expect(rej.status).toBe(200);
    const blocked = await evaluateStage10ApprovalEligibility(pool, { tenantId: scope.tenantId, clientId: scope.clientId, taxYear: 2021 });
    expect(blocked.eligible).toBe(false);
    expect(blocked.code).toBe('DOCUMENT_CHANGED_AFTER_APPROVAL');

    // Reopen approval/calc via replacement v2, corrected fact supersession, new calc, renewed review, and fresh approval
    await pool.query(
      `INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, engagement_id, tax_year, category, file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
       VALUES ('doc_pg_rec', 2, $1, $2, 'eng_2021_CLIENT-1001', 2021, 'income', 'w2-v2.pdf', 'application/pdf', 100, 'sha_rec_v2', 'k/rec/v2.pdf', 'VERIFIED', 'CLEAN', 'usr-admin-01', 'admin')`,
      [scope.tenantId, scope.clientId],
    );
    await pool.query(
      `INSERT INTO taxguard_evidence_extractions (field_id, tenant_id, client_id, document_id, doc_version, field_key, proposed_value, verified_value, confidence, decision)
       VALUES ('ext_pg_rec_v2', $1, $2, 'doc_pg_rec', 2, 'wages', '3400.00'::jsonb, '3400.00'::jsonb, 0.99, 'CORRECTED')`,
      [scope.tenantId, scope.clientId],
    );
    await workflow.recordFactFromExtraction({
      tenantId: scope.tenantId,
      clientId: scope.clientId,
      extractionId: 'ext_pg_rec_v2',
      category: 'wages',
      subcategory: 'w2',
      description: 'Corrected W-2 wages after approval',
      supersedesRecordId: v1Fact.recordId,
      actorUid: 'usr-staff-01',
      actorRole: 'accountant',
    });
    const caseRec = await workflow.getOrCreateCase(scope.tenantId, scope.clientId, 2021);
    await pool.query(
      `UPDATE taxguard_tax_calculations SET calculation_status = 'CALCULATED', calculated_at = clock_timestamp() + INTERVAL '1 millisecond'
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = 2021 AND form_type = '1040'`,
      [scope.tenantId, scope.clientId],
    );
    await pool.query(
      `INSERT INTO taxguard_professional_reviews (review_id, tenant_id, client_id, tax_year, case_id, preparer_uid, reviewer_uid, checklist_json, workpaper_notes, review_status, signed_off_by, signed_off_at)
       VALUES ('rev_pg_rec_v2', $1, $2, 2021, $3, 'usr-staff-01', 'usr-reviewer-01', '[]'::jsonb, 'Renewed review after v2', 'APPROVED', 'usr-reviewer-01', clock_timestamp() + INTERVAL '2 milliseconds')`,
      [scope.tenantId, scope.clientId, caseRec.caseId],
    );
    await new Promise((r) => setTimeout(r, 15));
    const appr2 = await workflow.approveTaxReturn({
      tenantId: scope.tenantId,
      clientId: scope.clientId,
      taxYear: 2021,
      attestationText: 'Renewed Stage 10 approval after correction',
      actorUid: 'usr-reviewer-01',
      actorRole: 'reviewer',
    });
    expect(appr2.approvalId).not.toBe(appr1.approvalId);

    // Latest approval is now eligible while historical appr1 remains preserved in DB
    const recovered = await evaluateStage10ApprovalEligibility(pool, { tenantId: scope.tenantId, clientId: scope.clientId, taxYear: 2021 });
    expect(recovered.eligible).toBe(true);
    expect(recovered.approval?.approval_id).toBe(appr2.approvalId);
    const preserved = await pool.query(`SELECT COUNT(*)::int AS cnt FROM taxguard_approvals WHERE tenant_id = $1 AND client_id = $2 AND tax_year = 2021`, [scope.tenantId, scope.clientId]);
    expect(preserved.rows[0].cnt).toBe(2);
  });
});
