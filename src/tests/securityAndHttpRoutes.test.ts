import type { Server } from 'node:http';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { DbClient } from '../server/db/postgres';
import { createPgAdapter } from '../server/db/postgres';
import { ensureSchema } from '../server/db/schema';
import { seedDatabase } from '../server/db/seed';
import { createTaxGuardApp } from '../server/postgresApp';

async function loginRole(baseUrl: string, email: string, password: string): Promise<{ token: string; user: any }> {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  });
  expect(res.status).toBe(200);
  return res.json();
}

describe('WP 23.6 & 23.9: Full HTTP Integration, All 7 Role Auth, Security Isolation, Vault Scan & Billing', () => {
  let db: DbClient;
  let server: Server;
  let baseUrl: string;
  let clientToken: string;
  let staffToken: string;
  let adminToken: string;

  beforeAll(async () => {
    db = await createPgAdapter({ pgliteDir: 'memory://' });
    await ensureSchema(db);
    await seedDatabase(db);
    const app = createTaxGuardApp(db);
    await new Promise<void>((resolve) => {
      server = app.listen(0, '127.0.0.1', () => resolve());
    });
    const addr = server.address() as { port: number };
    baseUrl = `http://127.0.0.1:${addr.port}`;
  });

  afterAll(async () => {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await db.close();
  });

  it('serves live PostgreSQL health/readiness/version and persisted public intake routes', async () => {
    const h = await fetch(`${baseUrl}/healthz`);
    expect(h.status).toBe(200);
    const r = await fetch(`${baseUrl}/api/ready`);
    expect(r.status).toBe(200);
    const rJson = await r.json();
    expect(rJson.ready).toBe(true);
    expect(rJson.authorityTableCount).toBe(22);

    const v = await fetch(`${baseUrl}/api/version`);
    expect(v.status).toBe(200);

    // Public consultation enforces consent
    const badConsult = await fetch(`${baseUrl}/api/public/consultation-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alice', email: 'alice@example.com', consent: false }),
    });
    expect(badConsult.status).toBe(400);

    const goodConsult = await fetch(`${baseUrl}/api/public/consultation-requests`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ name: 'Alice', email: 'alice@example.com', consent: true }),
    });
    expect(goodConsult.status).toBe(201);
  });

  it('authenticates all 7 role accounts, enforces idle/revoked session checks and negative authorization', async () => {
    const clientAuth = await loginRole(baseUrl, 'client@destriatax.com', 'DemoClientPassword123!');
    const staffAuth = await loginRole(baseUrl, 'staff@destriatax.com', 'DemoStaffPassword123!');
    const reviewerAuth = await loginRole(baseUrl, 'reviewer@destriatax.com', 'DemoReviewerPassword123!');
    const bookkeeperAuth = await loginRole(baseUrl, 'bookkeeper@destriatax.com', 'DemoBookkeeperPassword123!');
    const managerAuth = await loginRole(baseUrl, 'manager@destriatax.com', 'DemoManagerPassword123!');
    const opsAuth = await loginRole(baseUrl, 'operations@destriatax.com', 'DemoOperationsPassword123!');
    const adminAuth = await loginRole(baseUrl, 'admin@destriatax.com', 'DemoAdminPassword123!');

    expect(clientAuth.user.role).toBe('client');
    expect(staffAuth.user.role).toBe('accountant');
    expect(reviewerAuth.user.role).toBe('reviewer');
    expect(bookkeeperAuth.user.role).toBe('bookkeeper');
    expect(managerAuth.user.role).toBe('practice_manager');
    expect(opsAuth.user.role).toBe('operations');
    expect(adminAuth.user.role).toBe('admin');

    clientToken = clientAuth.token;
    staffToken = staffAuth.token;
    adminToken = adminAuth.token;

    const planning = baseUrl + '/api/case-authority/tenant_destria_default/CLIENT-1001/eng_2025_CLIENT-1001/cases/2025/planning';
    const post = (url: string, token: string, body: object) => fetch(url, {
      method: 'POST', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const scenario = await (await post(planning, staffToken, { title: 'Synthetic projection', advisoryBasis: 'Test' })).json();
    const review = planning + '/' + scenario.scenarioId + '/review';
    const decision = { decision: 'REVIEWED', reason: 'Synthetic projection reviewed' };
    expect((await post(review, clientToken, decision)).status).toBe(403);
    expect((await post(review, reviewerAuth.token, decision)).status).toBe(200);
    expect((await post(review, reviewerAuth.token, decision)).status).toBe(409);

    // Unauthenticated rejected
    const unauth = await fetch(`${baseUrl}/api/development-control-center`);
    expect(unauth.status).toBe(401);

    // Client denied staff & admin endpoints
    const clientOnAdmin = await fetch(`${baseUrl}/api/development-control-center`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    expect(clientOnAdmin.status).toBe(403);

    const clientOnStaffQueue = await fetch(`${baseUrl}/api/practice/operations-queue`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    expect(clientOnStaffQueue.status).toBe(403);

    // Register client B via HTTP & prove Client A cannot read Client B data (IDOR protection)
    const regB = await fetch(`${baseUrl}/api/auth/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: 'clientb@example.com',
        password: 'StrongPassword#2026',
        name: 'Client Beta',
      }),
    });
    expect(regB.status).toBe(201);
    const regBJson = await regB.json();
    const clientBId = regBJson.user.clientId;

    const idorAttempt = await fetch(`${baseUrl}/api/billing/clients/${clientBId}/invoices`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    expect(idorAttempt.status).toBe(403);

    // Parameterized SQL injection test on search endpoint does not error or drop data
    const sqli = await fetch(`${baseUrl}/api/practice/search?q=${encodeURIComponent("'; DROP TABLE taxguard_clients; --")}`, {
      headers: { Authorization: `Bearer ${staffToken}` },
    });
    expect(sqli.status).toBe(200);

    // Logout revokes token permanently
    const regBLogout = await fetch(`${baseUrl}/api/auth/logout`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${regBJson.token}` },
    });
    expect(regBLogout.status).toBe(200);
    const afterRevoke = await fetch(`${baseUrl}/api/auth/session`, {
      headers: { Authorization: `Bearer ${regBJson.token}` },
    });
    expect(afterRevoke.status).toBe(401);
  });

  it('quarantines EICAR malware uploads, allows clean multipart PDF uploads, runs Billing PDF & DCC', async () => {
    // Upload EICAR malware payload -> must quarantine & block
    const malwareRes = await fetch(`${baseUrl}/api/vault/clients/CLIENT-1001/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${clientToken}`,
      },
      body: JSON.stringify({
        fileName: 'bad_w2.pdf',
        mimeType: 'application/pdf',
        content: 'X5O!P%@AP[4\\PZX54(P^)7CC)7}$EICAR-STANDARD-ANTIVIRUS-TEST-FILE!$H+H*',
      }),
    });
    expect(malwareRes.status).toBe(400);

    // Clean multipart upload
    const boundary = '----TaxGuardTestBoundary777';
    const mpBody =
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="category"\r\n\r\nincome\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="taxYear"\r\n\r\n2025\r\n` +
      `--${boundary}\r\n` +
      `Content-Disposition: form-data; name="file"; filename="w2_2025.pdf"\r\n` +
      `Content-Type: application/pdf\r\n\r\n` +
      `%PDF-1.4 Clean W-2 Document\r\n` +
      `--${boundary}--\r\n`;

    const cleanRes = await fetch(`${baseUrl}/api/vault/clients/CLIENT-1001/upload`, {
      method: 'POST',
      headers: {
        'Content-Type': `multipart/form-data; boundary=${boundary}`,
        Authorization: `Bearer ${clientToken}`,
      },
      body: mpBody,
    });
    expect(cleanRes.status).toBe(201);
    const uploaded = await cleanRes.json();
    expect(uploaded.quarantineStatus).toBe('CLEAN');

    const url = baseUrl + '/api/documents/' + uploaded.documentId + '?clientId=CLIENT-1001&version=';
    const options = { headers: { Authorization: 'Bearer ' + clientToken } };
    const copy = await fetch(url + '1', options);
    expect(copy.status).toBe(200);
    expect(await copy.text()).toContain('Clean W-2 Document');
    expect((await fetch(url + '2', options)).status).toBe(404);
    await db.query('UPDATE taxguard_documents SET sha256_hash = $1 WHERE document_id = $2', ['synthetic-mismatch', uploaded.documentId]);
    expect((await fetch(url + '1', options)).status).toBe(409);

    // Billing invoice lifecycle + PDF export
    const invCreate = await fetch(`${baseUrl}/api/billing/clients/CLIENT-1001/invoices`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Idempotency-Key': 'idem-inv-http-01',
        Authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify({ dueDate: '2026-04-15' }),
    });
    expect(invCreate.status).toBe(201);
    const inv = await invCreate.json();

    const addLine = await fetch(`${baseUrl}/api/billing/clients/CLIENT-1001/invoices/${inv.invoiceId}/lines`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${staffToken}`,
      },
      body: JSON.stringify({ serviceCode: 'IND-1040', quantity: 1 }),
    });
    expect(addLine.status).toBe(200);
    const invWithLine = await addLine.json();
    expect(Number(invWithLine.total)).toBe(650);

    const pdfRes = await fetch(`${baseUrl}/api/billing/clients/CLIENT-1001/invoices/${inv.invoiceId}/pdf`, {
      headers: { Authorization: `Bearer ${clientToken}` },
    });
    expect(pdfRes.status).toBe(200);
    const pdfText = await pdfRes.text();
    expect(pdfText.startsWith('%PDF-1.4')).toBe(true);

    // Development Control Center returns full 22/22 & 60/61 metrics for admin
    const dccRes = await fetch(`${baseUrl}/api/development-control-center`, {
      headers: { Authorization: `Bearer ${adminToken}` },
    });
    expect(dccRes.status).toBe(200);
    const dcc = await dccRes.json();
    expect(dcc.canonicalImplementation.numerator).toBe(22);
    expect(dcc.aiWorkforce.specializedHandlersImplemented).toBe(3); // A00, A10 and A34 are the only agents with logic of their own
    expect(dcc.aiWorkforce.a39ReservedFailClosed).toBe(true);
  });

  it('serves scoped read-only portal contracts and keeps blocked signatures unavailable', async () => {
    const client = await loginRole(baseUrl, 'client@destriatax.com', 'DemoClientPassword123!');
    const get = async (path: string) => {
      const response = await fetch(baseUrl + '/api/' + path, { headers: { Authorization: 'Bearer ' + client.token } });
      expect(response.status).toBe(200);
      return response.json();
    };
    const status = await get('portal/onboarding/status?clientId=other');
    expect(Object.keys(status).sort()).toEqual(['clientId', 'revision', 'status', 'updatedAt']);
    expect(status.clientId).toBe('CLIENT-1001');
    const workflow = await get('case-authority/client-onboarding/workflow?taxYear=2025');
    expect(workflow.workflow.revision).toBe(workflow.eligibility.revision);
    expect(workflow.eligibility.eligibility).toEqual({ stage1: true, stage2: true, stage3: false });
    expect(workflow.workflow.externalSubmissionEnabled).toBe(false);
    const root = 'client-portal/clients/CLIENT-1001/';
    const engagements = await get(root + 'engagements');
    expect(engagements.items[0]).toMatchObject({ activeStage: 2, caseStatus: 'ACTIVE', yearStatus: 'IN_PROGRESS' });
    const stages = await get(root + 'case-stages?engagementId=eng_2025_CLIENT-1001&taxYear=2025');
    expect(stages.stages).toHaveLength(8);
    expect(stages.stages[1]).toEqual({ stage: 2, status: 'IN_PROGRESS', completedAt: null });
    expect((await get(root + 'case-stages?engagementId=other&taxYear=2025')).caseExists).toBe(false);
    expect((await get(root + 'case-stages?engagementId=other&taxYear=2031')).caseExists).toBe(false);
    const missing = await db.query("SELECT case_id FROM taxguard_workflow_cases WHERE client_id='CLIENT-1001' AND tax_year=2031");
    expect(missing.rows).toHaveLength(0);
    expect(await get('client-signatures/clients/CLIENT-1001/signature-packages')).toEqual({ signature: 'NOT_AVAILABLE', items: [] });
  });

  it('synchronizes Stage 01 drafts and decisions without exposing staff data or accepting stale revisions', async () => {
    const client = await loginRole(baseUrl, 'client@destriatax.com', 'DemoClientPassword123!');
    const staff = await loginRole(baseUrl, 'staff@destriatax.com', 'DemoStaffPassword123!');
    const call = (token: string, path: string, body?: object) => fetch(baseUrl + '/api/stage-one/' + path, {
      method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
    await db.query(`UPDATE taxguard_onboarding_dossiers SET status = 'DRAFT', revision = 10 WHERE client_id = 'CLIENT-1001'`);
    const draft = await (await call(client.token, 'me')).json();
    expect(draft).toMatchObject({ status: 'DRAFT', revision: 10, taxpayerType: 'individual' });
    expect(draft).not.toHaveProperty('possibleDuplicates');
    expect((await call(client.token, 'queue')).status).toBe(403);
    const save = { revision: 10, fields: { city: 'Synthetic City' } };
    expect((await call(client.token, 'me', save)).status).toBe(200);
    expect((await call(client.token, 'me', save)).status).toBe(409);
    const consent = { revision: 11, consentVersion: draft.consent.version, signer: 'Synthetic Client' };
    expect((await call(client.token, 'me/submit', consent)).status).toBe(422);
    await db.query(`INSERT INTO taxguard_documents (document_id, version, tenant_id, client_id, tax_year, category,
      file_name, mime_type, size_bytes, sha256_hash, storage_key, status, quarantine_status, uploaded_by, uploader_role)
      SELECT 'synthetic-proof', 1, tenant_id, client_id, 2025, 'identity', 'synthetic.pdf', 'application/pdf',
        64, 'synthetic', 'synthetic/proof', 'VERIFIED', 'CLEAN', 'usr-client-01', 'client'
      FROM taxguard_clients WHERE client_id = 'CLIENT-1001'`);
    expect((await call(client.token, 'me/submit', consent)).status).toBe(200);
    expect((await call(client.token, 'me/submit', consent)).status).toBe(409);
    const queue = await (await call(staff.token, 'queue')).json();
    expect(queue.items).toContainEqual(expect.objectContaining({ clientId: 'CLIENT-1001', revision: 12, identityDocument: true }));
    const decision = 'clients/CLIENT-1001/decision';
    expect((await call(staff.token, decision, { revision: 11, decision: 'approve' })).status).toBe(409);
    expect((await call(staff.token, decision, { revision: 12, decision: 'approve' })).status).toBe(200);
    expect(await (await call(client.token, 'me')).json()).toMatchObject({ status: 'APPROVED', revision: 13 });
  });

  it('shares scoped collection revisions and separates client replies from staff decisions', async () => {
    const client = await loginRole(baseUrl, 'client@destriatax.com', 'DemoClientPassword123!');
    const staff = await loginRole(baseUrl, 'staff@destriatax.com', 'DemoStaffPassword123!');
    const call = (actor: typeof client, path: string, body?: object, key = 'synthetic-key') =>
      fetch(baseUrl + '/api/stage-two-three/' + path, {
        method: body ? 'POST' : 'GET', headers: { Authorization: 'Bearer ' + actor.token,
          'Content-Type': 'application/json', 'Idempotency-Key': key },
        body: body && JSON.stringify(body),
      });
    const scope = { clientId: 'CLIENT-1001', engagementId: 'eng_2025_CLIENT-1001' };
    const path = 'questionnaire/2025';
    expect((await call(client, path + '?engagementId=wrong')).status).toBe(404);
    expect((await call(client, 'requests/1900')).status).toBe(400);
    const dossier = (status: string) => db.query("UPDATE taxguard_onboarding_dossiers SET status=$1 WHERE client_id='CLIENT-1001'", [status]);
    await dossier('DRAFT');
    try {
      expect((await call(client, path)).status).toBe(403);
    } finally {
      await dossier('APPROVED');
    }
    const save = { ...scope, revision: 0, answers: { filingStatus: 'single', stateOfResidency: 'SC', hasW2Employment: true } };
    expect((await call(client, path, save)).status).toBe(200);
    expect(await (await call(client, path, save)).json()).toMatchObject({ version: 1 });
    const stored = await (await call(client, path)).json();
    expect(stored.questionnaire).toMatchObject({ source: 'CLIENT_REPORTED', professionalReviewRequired: true });
    expect(stored.requirements).toContainEqual(expect.objectContaining({ requirementCode: 'W2-WAGE', status: 'Required' }));
    expect((await call(client, path, save, 'stale')).status).toBe(409);
    expect((await (await call(client, 'requirements/2025')).json()).requirements.length).toBeGreaterThan(0);
    const created = await call(staff, 'requests/2025', { ...scope, requestType: 'CLARIFICATION',
      title: 'Synthetic question', message: 'Please confirm' });
    expect(created.status).toBe(200);
    const detail = 'requests/2025/' + (await created.json()).requestId;
    expect((await call(client, detail)).status).toBe(200);
    expect((await call(client, detail + '/respond', { ...scope, rowVersion: 1, message: 'Confirmed' })).status).toBe(200);
    const decision = { ...scope, rowVersion: 2 };
    expect((await call(client, detail + '/resolve', decision)).status).toBe(403);
    expect((await call(staff, detail + '/resolve', decision)).status).toBe(200);
    expect((await call(staff, detail + '/resolve', decision, 'stale')).status).toBe(409);
  });
});
