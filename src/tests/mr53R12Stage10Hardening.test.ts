import http from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createPgAdapter, type DbClient } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';
import { LiveWorkflowRepository } from '../server/taxguard/postgresWorkflow.repository';

let pg: DbClient;
let server: http.Server;
let baseUrl = '';
let repo: LiveWorkflowRepository;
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
  repo = new LiveWorkflowRepository(pg);
  const app = createTaxGuardApp(pg);
  server = app.listen(0, '127.0.0.1');
  await new Promise<void>((r) => server.once('listening', r));
  baseUrl = `http://127.0.0.1:${(server.address() as { port: number }).port}`;

  tokens.admin = await login('admin@destriatax.com', 'DemoAdminPassword123!');
  tokens.reviewer = await login('reviewer@destriatax.com', 'DemoReviewerPassword123!');

  const caseRow = await pg.query<{ case_id: string }>(
    `INSERT INTO taxguard_workflow_cases (case_id, tenant_id, client_id, engagement_id, tax_year, active_stage, preparer_uid, reviewer_uid)
     VALUES ('case_mr53_2025', 'tenant_destria_default', 'CLIENT-1001', 'eng_2025_CLIENT-1001', 2025, 10, 'usr-staff-01', 'usr-reviewer-01')
     ON CONFLICT (tenant_id, client_id, tax_year) DO UPDATE SET preparer_uid = 'usr-staff-01', reviewer_uid = 'usr-reviewer-01', active_stage = 10
     RETURNING case_id`,
  );
  const caseId = caseRow.rows[0].case_id;
  await pg.query(
    `INSERT INTO taxguard_tax_calculations (calculation_id, tenant_id, client_id, engagement_id, tax_year, form_type, filing_status, payload_json, schedule_outputs, source_lineage, calculation_status, calculated_by, calculated_at)
     VALUES ('calc_mr53_1', 'tenant_destria_default', 'CLIENT-1001', 'eng_2025_CLIENT-1001', 2025, '1040', 'SINGLE', '{"ok":true}'::jsonb, '{}'::jsonb, '[]'::jsonb, 'CALCULATED', 'usr-staff-01', NOW() - INTERVAL '10 minutes')
     ON CONFLICT (tenant_id, client_id, tax_year, form_type) DO UPDATE SET calculation_status = 'CALCULATED', calculated_at = NOW() - INTERVAL '10 minutes'`,
  );
  await pg.query(
    `INSERT INTO taxguard_professional_reviews (review_id, tenant_id, client_id, tax_year, case_id, preparer_uid, reviewer_uid, checklist_json, workpaper_notes, review_status, signed_off_by, signed_off_at)
     VALUES ('rev_mr53_1', 'tenant_destria_default', 'CLIENT-1001', 2025, $1, 'usr-staff-01', 'usr-reviewer-01', '[]'::jsonb, 'Independent review ok', 'APPROVED', 'usr-reviewer-01', NOW() - INTERVAL '5 minutes')`,
    [caseId],
  );
}, 60_000);

afterAll(async () => {
  await new Promise<void>((r) => server.close(() => r()));
  await pg.close();
});

describe('MR53: R12 -> Stage 10 hardening & post-approval immutability (AG-D022 / AG-D023)', () => {
  it('AG-D022: blocks Stage 10 approval when DISPUTED facts exist for that year', async () => {
    await pg.query(
      `INSERT INTO taxguard_reviewed_facts (record_id, tenant_id, client_id, engagement_id, tax_year, category, subcategory, description, normalized_value, status, certified_by, certified_at)
       VALUES ('fact_mr53_disputed', 'tenant_destria_default', 'CLIENT-1001', 'eng_2025_CLIENT-1001', 2025, 'wages', 'w2', 'Disputed wages', 1000.00, 'DISPUTED', 'usr-staff-01', NOW() - INTERVAL '20 minutes')`,
    );
    await expect(repo.approveTaxReturn({
      tenantId: 'tenant_destria_default',
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      attestationText: 'Reviewed and approved',
      actorUid: 'usr-reviewer-01',
      actorRole: 'reviewer',
    })).rejects.toMatchObject({ code: 'DISPUTED_FACTS_EXIST', status: 409 });

    await pg.query(`DELETE FROM taxguard_reviewed_facts WHERE record_id = 'fact_mr53_disputed'`);
  });

  it('AG-D022: blocks Stage 10 approval when a RECORDED fact cites an unaccepted source document', async () => {
    await pg.query(
      `INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, engagement_id, tax_year, category, file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
       VALUES ('doc_mr53_quar', 1, 'tenant_destria_default', 'CLIENT-1001', 'eng_2025_CLIENT-1001', 2025, 'income', 'bad.pdf', 'application/pdf', 10, 'hq', 'k/q.pdf', 'VERIFIED', 'QUARANTINED', 'usr-admin-01', 'admin')`,
    );
    await pg.query(
      `INSERT INTO taxguard_reviewed_facts (record_id, tenant_id, client_id, engagement_id, tax_year, category, subcategory, description, source_document_id, normalized_value, status, certified_by, certified_at)
       VALUES ('fact_mr53_quar', 'tenant_destria_default', 'CLIENT-1001', 'eng_2025_CLIENT-1001', 2025, 'wages', 'w2', 'Quarantined doc wages', 'doc_mr53_quar', 500.00, 'RECORDED', 'usr-staff-01', NOW() - INTERVAL '20 minutes')`,
    );
    await expect(repo.approveTaxReturn({
      tenantId: 'tenant_destria_default',
      clientId: 'CLIENT-1001',
      taxYear: 2025,
      attestationText: 'Reviewed and approved',
      actorUid: 'usr-reviewer-01',
      actorRole: 'reviewer',
    })).rejects.toMatchObject({ code: 'SOURCE_DOCUMENT_NOT_ACCEPTED', status: 409 });

    await pg.query(`DELETE FROM taxguard_reviewed_facts WHERE record_id = 'fact_mr53_quar'`);
  });

  it('AG-D023: preserves APPROVED calculation untouched and emits DOCUMENT_CHANGED_AFTER_APPROVAL on late rejection', async () => {
    await pg.query(
      `INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, engagement_id, tax_year, category, file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
       VALUES ('doc_mr53_ok', 1, 'tenant_destria_default', 'CLIENT-1001', 'eng_2025_CLIENT-1001', 2025, 'income', 'w2-ok.pdf', 'application/pdf', 10, 'hok', 'k/ok.pdf', 'VERIFIED', 'CLEAN', 'usr-admin-01', 'admin')`,
    );
    await pg.query(
      `INSERT INTO taxguard_reviewed_facts (record_id, tenant_id, client_id, engagement_id, tax_year, category, subcategory, description, source_document_id, normalized_value, status, certified_by, certified_at)
       VALUES ('fact_mr53_ok', 'tenant_destria_default', 'CLIENT-1001', 'eng_2025_CLIENT-1001', 2025, 'wages', 'w2', 'Verified wages', 'doc_mr53_ok', 5000.00, 'RECORDED', 'usr-staff-01', NOW() - INTERVAL '20 minutes')`,
    );
    await pg.query(
      `INSERT INTO taxguard_reviewed_facts (record_id, tenant_id, client_id, engagement_id, tax_year, category, subcategory, description, source_document_id, normalized_value, status, certified_by, certified_at)
       VALUES ('fact_mr53_2024', 'tenant_destria_default', 'CLIENT-1001', 'eng_2024_CLIENT-1001', 2024, 'wages', 'w2', 'Prior year wages', 'doc_mr53_ok', 4000.00, 'RECORDED', 'usr-staff-01', NOW() - INTERVAL '20 minutes')`,
    );

    await pg.query(
      `UPDATE taxguard_tax_calculations SET calculation_status = 'APPROVED'
       WHERE tenant_id = 'tenant_destria_default' AND client_id = 'CLIENT-1001' AND tax_year = 2025`,
    );

    const rev = await fetch(`${baseUrl}/api/vault/clients/CLIENT-1001/documents/doc_mr53_ok/review`, {
      method: 'POST',
      headers: headers(tokens.admin),
      body: JSON.stringify({ version: 1, decision: 'reject', clientReason: 'Late discovery of wrong W-2 box' }),
    });
    expect(rev.status).toBe(200);

    // 2025 APPROVED calculation must remain immutable (NOT silently rewritten to PROVISIONAL).
    const calcAfter = await pg.query<{ calculation_status: string }>(
      `SELECT calculation_status FROM taxguard_tax_calculations WHERE tenant_id = 'tenant_destria_default' AND client_id = 'CLIENT-1001' AND tax_year = 2025`,
    );
    expect(calcAfter.rows[0].calculation_status).toBe('APPROVED');

    // 2025 fact is DISPUTED; 2024 fact (different tax year) stays RECORDED!
    const f2025 = await pg.query<{ status: string }>(`SELECT status FROM taxguard_reviewed_facts WHERE record_id = 'fact_mr53_ok'`);
    const f2024 = await pg.query<{ status: string }>(`SELECT status FROM taxguard_reviewed_facts WHERE record_id = 'fact_mr53_2024'`);
    expect(f2025.rows[0].status).toBe('DISPUTED');
    expect(f2024.rows[0].status).toBe('RECORDED');

    // Immutable post-approval audit flag emitted.
    const audit = await pg.query<{ action: string }>(
      `SELECT action FROM taxguard_audit_log WHERE action = 'DOCUMENT_CHANGED_AFTER_APPROVAL' AND target_id = 'doc_mr53_ok'`,
    );
    expect(audit.rows.length).toBe(1);
  });
});
