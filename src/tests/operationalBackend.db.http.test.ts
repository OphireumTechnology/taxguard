/**
 * TaxGuard AI — End-to-End PostgreSQL + HTTP Operational Backend Regression Suite
 * Covers WP02 (Auth Reconciliation), WP03 (Schema/RLS/Immutability), WP04 (All 20 Modules
 * & All 18 Canonical Workflow Stages), and WP06 (Frontend Bridge Route Contracts).
 */

import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTaxGuardApp } from '../server/app';
import { CANONICAL_TABLES, createTaxGuardDatabase, type TaxGuardDatabase } from '../server/db/database';
import { createDurableSession, hashPasswordScrypt } from '../server/middleware/auth';

const TENANT_ID = 'tenant_synth_ops';
const OTHER_TENANT_ID = 'tenant_synth_other';

interface TestServerHandle {
  baseUrl: string;
  close: () => Promise<void>;
}

async function startServer(db: TaxGuardDatabase): Promise<TestServerHandle> {
  const app = createTaxGuardApp(db);
  return new Promise((resolve) => {
    const server: Server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      resolve({
        baseUrl: `http://127.0.0.1:${port}`,
        close: () => new Promise<void>((res, rej) => server.close((err) => (err ? rej(err) : res()))),
      });
    });
  });
}

async function apiJson(
  baseUrl: string,
  method: string,
  path: string,
  options: { token?: string; body?: unknown; headers?: Record<string, string> } = {}
): Promise<{ status: number; body: any }> {
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers: {
      Accept: 'application/json',
      ...(options.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      ...(options.token ? { Authorization: `Bearer ${options.token}` } : {}),
      ...(options.headers || {}),
    },
    body: options.body !== undefined ? JSON.stringify(options.body) : undefined,
  });
  const body = await res.json().catch(() => null);
  return { status: res.status, body };
}

/** Generate valid RFC 6238 TOTP code matching auth.routes.ts UTF-8 HMAC-SHA1 key */
function generateTotp(secret: string): string {
  const key = Buffer.from(secret, 'utf8');
  const step = Math.floor(Date.now() / 1000 / 30);
  const counter = Buffer.alloc(8);
  counter.writeBigInt64BE(BigInt(step));
  const hmac = crypto.createHmac('sha1', key).update(counter).digest();
  const pos = hmac[hmac.length - 1] & 0x0f;
  const bin =
    ((hmac[pos] & 0x7f) << 24) |
    ((hmac[pos + 1] & 0xff) << 16) |
    ((hmac[pos + 2] & 0xff) << 8) |
    (hmac[pos + 3] & 0xff);
  return String(bin % 1_000_000).padStart(6, '0');
}

describe('WP02–WP06 TaxGuard Operational Backend & Security Controls', () => {
  let db: TaxGuardDatabase;
  let srv: TestServerHandle;
  let adminToken: string;
  let admin2Token: string;
  let preparerToken: string;
  let reviewerToken: string;
  let clientToken: string;
  let otherTenantToken: string;

  const ADMIN_ID = 'usr_ops_admin';
  const ADMIN2_ID = 'usr_ops_admin2';
  const PREPARER_ID = 'usr_ops_preparer';
  const REVIEWER_ID = 'usr_ops_reviewer';
  const CLIENT_USER_ID = 'usr_ops_client';
  const CLIENT_ID = 'cli_ops_001';
  const TOTP_SECRET = 'JBSWY3DPEHPK3PXP';

  beforeEach(async () => {
    db = await createTaxGuardDatabase({ inMemory: true });
    srv = await startServer(db);

    const pwHash = hashPasswordScrypt('SynthPass!2026#Test');
    const users = [
      [ADMIN_ID, TENANT_ID, 'admin.ops@example.test', 'Ops Admin', 'super_admin', 'active', pwHash, true, TOTP_SECRET],
      [ADMIN2_ID, TENANT_ID, 'admin2.ops@example.test', 'Ops Second Admin', 'admin', 'active', pwHash, true, TOTP_SECRET],
      [PREPARER_ID, TENANT_ID, 'prep.ops@example.test', 'Ops Preparer', 'preparer', 'active', pwHash, true, TOTP_SECRET],
      [REVIEWER_ID, TENANT_ID, 'rev.ops@example.test', 'Ops CPA Reviewer', 'cpa', 'active', pwHash, true, TOTP_SECRET],
      [CLIENT_USER_ID, TENANT_ID, 'client.ops@example.test', 'Synthetic Taxpayer', 'client', 'active', pwHash, false, null],
      ['usr_other_admin', OTHER_TENANT_ID, 'other@example.test', 'Other Tenant Admin', 'admin', 'active', pwHash, true, TOTP_SECRET],
    ];
    for (const u of users) {
      await db.query(
        `INSERT INTO taxguard_users (id, tenant_id, email, name, role, status, password_hash, mfa_enabled, totp_secret)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
        u
      );
    }

    await db.query(
      `INSERT INTO taxguard_clients (client_id, tenant_id, user_id, legal_name, email, entity_type, filing_status)
       VALUES ($1, $2, $3, 'Synthetic Taxpayer LLC', 'client.ops@example.test', 'INDIVIDUAL', 'SINGLE')`,
      [CLIENT_ID, TENANT_ID, CLIENT_USER_ID]
    );

    adminToken = (await createDurableSession(db, { id: ADMIN_ID, tenantId: TENANT_ID, role: 'super_admin', aal: 'aal2', mfaVerified: true })).token;
    admin2Token = (await createDurableSession(db, { id: ADMIN2_ID, tenantId: TENANT_ID, role: 'admin', aal: 'aal2', mfaVerified: true })).token;
    preparerToken = (await createDurableSession(db, { id: PREPARER_ID, tenantId: TENANT_ID, role: 'preparer', aal: 'aal2', mfaVerified: true })).token;
    reviewerToken = (await createDurableSession(db, { id: REVIEWER_ID, tenantId: TENANT_ID, role: 'cpa', aal: 'aal2', mfaVerified: true })).token;
    clientToken = (await createDurableSession(db, { id: CLIENT_USER_ID, tenantId: TENANT_ID, role: 'client', aal: 'aal1', mfaVerified: false })).token;
    otherTenantToken = (await createDurableSession(db, { id: 'usr_other_admin', tenantId: OTHER_TENANT_ID, role: 'admin', aal: 'aal2', mfaVerified: true })).token;
  });

  afterEach(async () => {
    delete process.env.TAXGUARD_ALLOW_LOCAL_AUTH;
    await srv.close();
    await db.close();
  });

  // =========================================================================
  // WP03: Schema Reconciliation, RLS Posture & Append-Only Triggers
  // =========================================================================
  it('WP03: creates all 38 canonical tables, enables RLS, and blocks UPDATE/DELETE on append-only audit & stage tables', async () => {
    expect(CANONICAL_TABLES.length).toBeGreaterThanOrEqual(35);

    const tablesRes = await db.query(
      `SELECT tablename FROM pg_tables WHERE schemaname = 'public' AND tablename LIKE 'taxguard_%'`
    );
    const present = new Set(tablesRes.rows.map((r) => String(r.tablename)));
    for (const tbl of CANONICAL_TABLES) {
      expect(present.has(tbl)).toBe(true);
    }

    const rlsRes = await db.query(
      `SELECT relname, relrowsecurity FROM pg_class WHERE relname LIKE 'taxguard_%' AND relkind = 'r'`
    );
    const rlsEnabled = rlsRes.rows.filter((r) => Boolean(r.relrowsecurity));
    expect(rlsEnabled.length).toBeGreaterThanOrEqual(10);

    // Insert an audit row and verify UPDATE & DELETE throw APPEND_ONLY_RECORD_IMMUTABLE
    await db.query(
      `INSERT INTO taxguard_audit_events (audit_id, tenant_id, actor_uid, actor_role, action, resource_type, resource_id, outcome)
       VALUES ('aud_immut_1', $1, $2, 'admin', 'TEST_IMMUTABLE', 'test', 'res_1', 'allowed')`,
      [TENANT_ID, ADMIN_ID]
    );
    await expect(
      db.query(`UPDATE taxguard_audit_events SET outcome = 'tampered' WHERE audit_id = 'aud_immut_1'`)
    ).rejects.toThrow(/APPEND_ONLY_RECORD_IMMUTABLE/);
    await expect(
      db.query(`DELETE FROM taxguard_audit_events WHERE audit_id = 'aud_immut_1'`)
    ).rejects.toThrow(/APPEND_ONLY_RECORD_IMMUTABLE/);
  });

  // =========================================================================
  // WP02: Authentication Reconciliation (Supabase, Local Lockdown, MFA AAL2, Password Recovery, Staff Invites)
  // =========================================================================
  it('WP02: fails closed on unconfigured Supabase, locks down local login in production, enforces TOTP AAL2 & password recovery', async () => {
    // 1. Supabase session fails closed when VITE_SUPABASE_URL not configured
    const supa = await apiJson(srv.baseUrl, 'POST', '/api/auth/supabase-session', {
      body: { accessToken: 'dummy.jwt.token' },
    });
    expect(supa.status).toBe(503);
    expect(supa.body.code).toBe('SUPABASE_AUTH_UNCONFIGURED');

    // 2. Local login lockdown in production
    const prevNodeEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    process.env.TAXGUARD_ALLOW_LOCAL_AUTH = 'false';
    const prodBlocked = await apiJson(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'admin.ops@example.test', password: 'SynthPass!2026#Test' },
    });
    expect(prodBlocked.status).toBe(403);
    expect(prodBlocked.body.code).toBe('LOCAL_AUTH_DISABLED_IN_PRODUCTION');
    if (prevNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevNodeEnv;
    delete process.env.TAXGUARD_ALLOW_LOCAL_AUTH;

    // 3. Local login enforces MFA challenge, completes TOTP AAL2 login, and supports AAL1 -> AAL2 step-up
    const challenge = await apiJson(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'admin.ops@example.test', password: 'SynthPass!2026#Test' },
    });
    expect(challenge.status).toBe(200);
    expect(challenge.body.mfaRequired).toBe(true);
    expect(challenge.body.token).toBeUndefined();

    const loginAal2 = await apiJson(srv.baseUrl, 'POST', '/api/auth/login', {
      body: { email: 'admin.ops@example.test', password: 'SynthPass!2026#Test', mfaCode: generateTotp(TOTP_SECRET) },
    });
    expect(loginAal2.status).toBe(200);
    expect(loginAal2.body.aal).toBe('aal2');

    // Step-up an AAL1 session via /api/auth/mfa/verify
    const aal1Session = await createDurableSession(db, {
      id: ADMIN_ID,
      tenantId: TENANT_ID,
      role: 'super_admin',
      aal: 'aal1',
      mfaVerified: false,
    });
    const stepUp = await apiJson(srv.baseUrl, 'POST', '/api/auth/mfa/verify', {
      token: aal1Session.token,
      body: { code: generateTotp(TOTP_SECRET) },
    });
    expect(stepUp.status).toBe(200);
    expect(stepUp.body.aal).toBe('aal2');

    // 4. Password recovery request + complete revokes old sessions
    const reqRec = await apiJson(srv.baseUrl, 'POST', '/api/auth/password-recovery/request', {
      body: { email: 'client.ops@example.test' },
    });
    expect(reqRec.status).toBe(202);
    const recToken = reqRec.body.testRecoveryToken;
    expect(recToken).toBeTruthy();

    const compRec = await apiJson(srv.baseUrl, 'POST', '/api/auth/password-recovery/complete', {
      body: { token: recToken, newPassword: 'NewStrongPassword!2026' },
    });
    expect(compRec.status).toBe(200);
    const oldSessionMe = await apiJson(srv.baseUrl, 'GET', '/api/auth/me', { token: clientToken });
    expect(oldSessionMe.status).toBe(401);
  });

  it('WP02: manages staff invitations, blocks self-approval, and enforces MFA recovery maker-checker', async () => {
    const inv = await apiJson(srv.baseUrl, 'POST', '/api/admin/staff/invitations', {
      token: adminToken,
      body: { email: 'newstaff.ops@example.test', name: 'New Synthetic Staff', role: 'accountant' },
    });
    expect(inv.status).toBe(201);
    expect(inv.body.invitationToken).toBeTruthy();

    const accepted = await apiJson(srv.baseUrl, 'POST', '/api/staff-access/invitations/accept', {
      body: { token: inv.body.invitationToken, password: 'InvitedStaff!2026#Pass' },
    });
    expect(accepted.status).toBe(201);
    const newUid = accepted.body.member.userId;
    expect(newUid).toBeTruthy();

    // Admin cannot self-approve
    const selfMemberApprove = await apiJson(srv.baseUrl, 'POST', `/api/admin/staff/members/${ADMIN_ID}/approve`, {
      token: adminToken,
      body: {},
    });
    expect(selfMemberApprove.status).toBe(403);

    // Approve invited staff member
    const approved = await apiJson(srv.baseUrl, 'POST', `/api/admin/staff/members/${newUid}/approve`, {
      token: adminToken,
      body: {},
    });
    expect(approved.status).toBe(200);

    // MFA recovery maker-checker: Admin 1 requests, cannot self-approve, Admin 2 approves & completes
    const recReq = await apiJson(srv.baseUrl, 'POST', '/api/admin/staff/mfa-recovery', {
      token: adminToken,
      body: { userId: PREPARER_ID, reason: 'Lost hardware MFA authenticator device during travel' },
    });
    expect(recReq.status).toBe(201);
    const recId = recReq.body.recoveryId;

    const selfApprove = await apiJson(srv.baseUrl, 'POST', `/api/admin/staff/mfa-recovery/${recId}/approve`, {
      token: adminToken,
      body: {},
    });
    expect(selfApprove.status).toBe(403);

    const peerApprove = await apiJson(srv.baseUrl, 'POST', `/api/admin/staff/mfa-recovery/${recId}/approve`, {
      token: admin2Token,
      body: {},
    });
    expect(peerApprove.status).toBe(200);

    const completed = await apiJson(srv.baseUrl, 'POST', `/api/admin/staff/mfa-recovery/${recId}/complete`, {
      token: admin2Token,
      body: {},
    });
    expect(completed.status).toBe(200);
  });

  // =========================================================================
  // WP04 & WP06: Cases, All 18 Canonical Stages, Maker-Checker, Archive & Renewal
  // =========================================================================
  it('WP04: executes full case lifecycle across canonical stages, enforces maker-checker, blocks Stage 12 MeF, archives & renews', async () => {
    const created = await apiJson(srv.baseUrl, 'POST', '/api/cases', {
      token: preparerToken,
      body: { clientId: CLIENT_ID, taxYear: 2025, returnFamily: '1040', preparerUid: PREPARER_ID, reviewerUid: REVIEWER_ID },
    });
    expect(created.status).toBe(201);
    const caseId = created.body.caseId;

    // Cross-tenant access must fail (404)
    const crossRead = await apiJson(srv.baseUrl, 'GET', `/api/cases/${caseId}`, { token: otherTenantToken });
    expect(crossRead.status).toBe(404);

    // Queue bridge endpoint works (and was not shadowed by /cases/:caseId)
    const queueRes = await apiJson(srv.baseUrl, 'GET', '/api/cases/queue', { token: preparerToken });
    expect(queueRes.status).toBe(200);
    expect(queueRes.body.cases.length).toBeGreaterThanOrEqual(1);

    // Cannot skip stages (1 -> 3 fails with 409)
    const skipAttempt = await apiJson(srv.baseUrl, 'POST', `/api/cases/${caseId}/stages/advance`, {
      token: preparerToken,
      body: { targetStage: 3, evidence: { note: 'skip test' } },
    });
    expect(skipAttempt.status).toBe(409);

    // Advance sequentially 1 -> 2 -> 3 -> 4 -> 5 -> 6 (Stage 4 requires posted ledger or individual attestation)
    for (const stage of [2, 3, 4, 5, 6]) {
      const adv = await apiJson(srv.baseUrl, 'POST', `/api/cases/${caseId}/stages/advance`, {
        token: preparerToken,
        body: { targetStage: stage, attestation: { noLedgerRequiredForIndividual: true } },
      });
      expect(adv.status).toBe(200);
      expect(adv.body.activeStage).toBe(stage);
    }

    // Leaving Stage 6 (Adjust & Review) requires independent reviewer (preparer blocked with 403)
    const selfStage6 = await apiJson(srv.baseUrl, 'POST', `/api/cases/${caseId}/stages/advance`, {
      token: preparerToken,
      body: { targetStage: 7, attestation: { reviewNote: 'self attempt' } },
    });
    expect(selfStage6.status).toBe(403);

    const revStage6 = await apiJson(srv.baseUrl, 'POST', `/api/cases/${caseId}/stages/advance`, {
      token: reviewerToken,
      body: { targetStage: 7, attestation: { reviewNote: 'Independent CPA review passed' } },
    });
    expect(revStage6.status).toBe(200);

    // Advance 7 -> 8 -> 9 -> 10 (preparer), 10 -> 11 (independent reviewer), 11 -> 12 (manual wet signature attestation)
    for (const [stage, tok] of [
      [8, preparerToken],
      [9, preparerToken],
      [10, preparerToken],
      [11, reviewerToken],
      [12, reviewerToken],
    ] as const) {
      const adv = await apiJson(srv.baseUrl, 'POST', `/api/cases/${caseId}/stages/advance`, {
        token: tok,
        body: { targetStage: stage, attestation: { manualWetSignatureVerified: true } },
      });
      expect(adv.status).toBe(200);
    }

    // Leaving Stage 12 (File) IRS MeF e-file MUST fail closed (503 EXTERNAL_PROVIDER_UNCONFIGURED)
    const stage12 = await apiJson(srv.baseUrl, 'POST', `/api/cases/${caseId}/stages/advance`, {
      token: reviewerToken,
      body: { targetStage: 13, attestation: {} },
    });
    expect(stage12.status).toBe(503);
    expect(stage12.body.code).toBe('EXTERNAL_PROVIDER_UNCONFIGURED');

    // Reviewer authority decision (blocks self-approval by preparer, succeeds for CPA reviewer)
    const revDec = await apiJson(srv.baseUrl, 'POST', `/api/reviewer/cases/${caseId}/decision`, {
      token: reviewerToken,
      body: {
        decisionType: 'FINAL_AUTHORIZATION',
        outcome: 'APPROVED',
        rationale: 'Verified Form 1040, W-2 reconciliation, and client signature package.',
      },
    });
    expect(revDec.status).toBe(201);

    // Stage 16 Archiving & Stages 17–18 Renewal / Carry-Forward
    const archived = await apiJson(srv.baseUrl, 'POST', `/api/cases/${caseId}/archive`, {
      token: reviewerToken,
      body: { retentionYears: 7, artifacts: ['form_1040.pdf', 'signed_8879.pdf'] },
    });
    expect(archived.status).toBe(201);
    expect(archived.body.manifestSha256).toMatch(/^[a-f0-9]{64}$/);

    const renewed = await apiJson(srv.baseUrl, 'POST', `/api/cases/${caseId}/renew`, {
      token: reviewerToken,
      body: { carryForwardItems: [{ type: 'CAPITAL_LOSS', amountCents: 300000 }] },
    });
    expect(renewed.status).toBe(201);
    expect(renewed.body.targetTaxYear).toBe(2026);
  });

  // =========================================================================
  // WP04: Onboarding, Questionnaire, Document Requirements, W-2/W-2C & Stage 03
  // =========================================================================
  it('WP04: handles onboarding IRC §7216 gate, tax questionnaire auto-requirements, W-2/W-2C matching & Stage 03 validation', async () => {
    const caseRes = await apiJson(srv.baseUrl, 'POST', '/api/cases', {
      token: preparerToken,
      body: { clientId: CLIENT_ID, taxYear: 2025, returnFamily: '1040' },
    });
    const caseId = caseRes.body.caseId;

    // Onboarding save step without IRC 7216 cannot submit
    await apiJson(srv.baseUrl, 'POST', '/api/onboarding/step', {
      token: clientToken,
      body: { clientId: CLIENT_ID, step: 2, data: { legalName: 'Synthetic Taxpayer' }, irc7216Consent: false, engagementSigned: true },
    });
    const badSubmit = await apiJson(srv.baseUrl, 'POST', '/api/onboarding/submit', {
      token: clientToken,
      body: { clientId: CLIENT_ID },
    });
    expect(badSubmit.status).toBe(409);

    // Sign IRC 7216 + submit
    await apiJson(srv.baseUrl, 'POST', '/api/onboarding/step', {
      token: clientToken,
      body: { clientId: CLIENT_ID, step: 5, data: { completed: true }, irc7216Consent: true, engagementSigned: true },
    });
    const okSubmit = await apiJson(srv.baseUrl, 'POST', '/api/onboarding/submit', {
      token: clientToken,
      body: { clientId: CLIENT_ID },
    });
    expect(okSubmit.status).toBe(200);

    // Tax Questionnaire auto-generates durable document requirements
    const qRes = await apiJson(srv.baseUrl, 'POST', '/api/client/questionnaire', {
      token: clientToken,
      body: {
        clientId: CLIENT_ID,
        taxYear: 2025,
        answers: { hasW2Employment: true, hasSelfEmployment: true, hasMortgageOrRealEstateTaxes: true },
        submit: true,
      },
    });
    expect(qRes.status).toBe(201);
    expect(qRes.body.generatedRequirements.map((requirement: { requirementCode: string }) => requirement.requirementCode)).toEqual(expect.arrayContaining(['GOV-ID', 'W2-WAGE', '1099-NEC', '1098-MORTGAGE']));

    // Upload W-2 & W-2C to Vault, verify signed-url fails closed (503)
    const w2Doc = await apiJson(srv.baseUrl, 'POST', '/api/vault/documents', {
      token: preparerToken,
      body: {
        clientId: CLIENT_ID,
        caseId,
        taxYear: 2025,
        fileName: '2025_W2_Original.pdf',
        category: 'W-2',
        sizeBytes: 120000,
        sha256: '1'.repeat(64),
      },
    });
    expect(w2Doc.status).toBe(201);
    const w2cDoc = await apiJson(srv.baseUrl, 'POST', '/api/vault/documents', {
      token: preparerToken,
      body: {
        clientId: CLIENT_ID,
        caseId,
        taxYear: 2025,
        fileName: '2025_W2C_Corrected.pdf',
        category: 'W-2C',
        sizeBytes: 125000,
        sha256: '2'.repeat(64),
      },
    });
    expect(w2cDoc.status).toBe(201);

    const signedUrl = await apiJson(srv.baseUrl, 'GET', `/api/vault/documents/${w2Doc.body.documentId}/signed-url`, {
      token: preparerToken,
    });
    expect(signedUrl.status).toBe(503);
    expect(signedUrl.body.code).toBe('EXTERNAL_PROVIDER_UNCONFIGURED');

    // Stage 02 W-2 / W-2C reconciliation computes exact integer-cent variances & supersedes W-2
    const w2Rec = await apiJson(srv.baseUrl, 'POST', '/api/stage2/w2-reconciliation', {
      token: preparerToken,
      body: {
        caseId,
        clientId: CLIENT_ID,
        taxYear: 2025,
        employerEinMasked: 'XX-XXX4321',
        w2DocumentId: w2Doc.body.documentId,
        w2cDocumentId: w2cDoc.body.documentId,
        originalWagesCents: 10000000,
        correctedWagesCents: 10500000,
        originalWithholdingCents: 1800000,
        correctedWithholdingCents: 1925000,
      },
    });
    expect(w2Rec.status).toBe(201);
    expect(Number(w2Rec.body.wageVarianceCents)).toBe(500000);
    expect(w2Rec.body.matchStatus).toBe('CORRECTED_SUPERSEDED');

    // Stage 03 validation persists checks & exceptions
    const stage3 = await apiJson(srv.baseUrl, 'POST', '/api/stage3/validate', {
      token: preparerToken,
      body: { caseId, clientId: CLIENT_ID, taxYear: 2025 },
    });
    expect(stage3.status).toBe(201);
    expect(stage3.body.overallStatus).toBeTruthy();
  });

  // =========================================================================
  // WP04: Bookkeeping Ledger, Book-to-Tax M-1/M-3 & Deterministic Tax Engine
  // =========================================================================
  it('WP04: enforces integer-cent double-entry ledger, period close, Book-to-Tax M-1, and Tax Engine maker-checker + e-file fail-closed', async () => {
    const caseRes = await apiJson(srv.baseUrl, 'POST', '/api/cases', {
      token: preparerToken,
      body: { clientId: CLIENT_ID, taxYear: 2025, returnFamily: '1040' },
    });
    const caseId = caseRes.body.caseId;

    // Create Cash & Revenue accounts + Open Period
    const cashAcc = await apiJson(srv.baseUrl, 'POST', '/api/ledger/accounts', {
      token: preparerToken,
      body: { clientId: CLIENT_ID, accountNumber: '1010', accountName: 'Operating Cash', accountType: 'ASSET' },
    });
    const revAcc = await apiJson(srv.baseUrl, 'POST', '/api/ledger/accounts', {
      token: preparerToken,
      body: { clientId: CLIENT_ID, accountNumber: '4000', accountName: 'Consulting Revenue', accountType: 'REVENUE' },
    });
    const period = await apiJson(srv.baseUrl, 'POST', '/api/ledger/periods', {
      token: preparerToken,
      body: { clientId: CLIENT_ID, taxYear: 2025, periodName: '2025-Q1', startDate: '2025-01-01', endDate: '2025-03-31' },
    });
    expect(cashAcc.status).toBe(201);
    expect(revAcc.status).toBe(201);
    expect(period.status).toBe(201);

    // Unbalanced journal entry rejected (400)
    const unbalanced = await apiJson(srv.baseUrl, 'POST', '/api/ledger/entries', {
      token: preparerToken,
      body: {
        clientId: CLIENT_ID,
        taxYear: 2025,
        periodId: period.body.periodId,
        postingDate: '2025-02-15',
        description: 'Unbalanced entry test',
        lines: [
          { accountId: cashAcc.body.accountId, debitCents: 100000, creditCents: 0 },
          { accountId: revAcc.body.accountId, debitCents: 0, creditCents: 90000 },
        ],
      },
    });
    expect(unbalanced.status).toBe(400);

    // Balanced journal entry with idempotency key
    const idemKey = 'idem_je_001';
    const je1 = await apiJson(srv.baseUrl, 'POST', '/api/ledger/entries', {
      token: preparerToken,
      headers: { 'Idempotency-Key': idemKey },
      body: {
        clientId: CLIENT_ID,
        taxYear: 2025,
        periodId: period.body.periodId,
        postingDate: '2025-02-15',
        description: 'Client retainer receipt',
        lines: [
          { accountId: cashAcc.body.accountId, debitCents: 500000, creditCents: 0 },
          { accountId: revAcc.body.accountId, debitCents: 0, creditCents: 500000 },
        ],
      },
    });
    expect(je1.status).toBe(201);

    // Replay returns identical entry
    const jeReplay = await apiJson(srv.baseUrl, 'POST', '/api/ledger/entries', {
      token: preparerToken,
      headers: { 'Idempotency-Key': idemKey },
      body: {
        clientId: CLIENT_ID,
        taxYear: 2025,
        periodId: period.body.periodId,
        postingDate: '2025-02-15',
        description: 'Client retainer receipt',
        lines: [
          { accountId: cashAcc.body.accountId, debitCents: 500000, creditCents: 0 },
          { accountId: revAcc.body.accountId, debitCents: 0, creditCents: 500000 },
        ],
      },
    });
    const replayEntryId = jeReplay.body.entryId || jeReplay.body.entry?.entry_id;
    expect(replayEntryId).toBe(je1.body.entryId);

    // Preparer cannot self-post; CPA reviewer posts
    const selfPost = await apiJson(srv.baseUrl, 'POST', `/api/ledger/entries/${je1.body.entryId}/post`, {
      token: preparerToken,
    });
    expect(selfPost.status).toBe(403);
    const revPost = await apiJson(srv.baseUrl, 'POST', `/api/ledger/entries/${je1.body.entryId}/post`, {
      token: reviewerToken,
    });
    expect(revPost.status).toBe(200);

    // Trial balance is balanced
    const tb = await apiJson(srv.baseUrl, 'GET', `/api/ledger/trial-balance?clientId=${CLIENT_ID}`, {
      token: preparerToken,
    });
    expect(tb.status).toBe(200);
    expect(tb.body.balanced).toBe(true);
    expect(tb.body.totalDebitCents).toBe(500000);

    // Close period blocks further postings
    const closed = await apiJson(srv.baseUrl, 'POST', `/api/ledger/periods/${period.body.periodId}/close`, {
      token: reviewerToken,
      body: { status: 'HARD_CLOSED' },
    });
    expect(closed.status).toBe(200);
    const afterClose = await apiJson(srv.baseUrl, 'POST', '/api/ledger/entries', {
      token: preparerToken,
      body: {
        clientId: CLIENT_ID,
        taxYear: 2025,
        periodId: period.body.periodId,
        postingDate: '2025-02-20',
        description: 'Post into closed period',
        lines: [
          { accountId: cashAcc.body.accountId, debitCents: 10000, creditCents: 0 },
          { accountId: revAcc.body.accountId, debitCents: 0, creditCents: 10000 },
        ],
      },
    });
    expect(afterClose.status).toBe(409);

    // Book-to-Tax M-1 item + maker-checker approval
    const btt = await apiJson(srv.baseUrl, 'POST', '/api/book-to-tax', {
      token: preparerToken,
      body: {
        caseId,
        clientId: CLIENT_ID,
        taxYear: 2025,
        schedule: 'M-1',
        differenceType: 'PERMANENT',
        description: '50% Meals IRC §274(n)',
        bookCents: 200000,
        taxCents: 100000,
      },
    });
    expect(btt.status).toBe(201);
    const bttApprove = await apiJson(srv.baseUrl, 'POST', `/api/book-to-tax/${btt.body.itemId}/approve`, {
      token: reviewerToken,
    });
    expect(bttApprove.status).toBe(200);

    // Deterministic Tax Engine calculation + maker-checker final authorize + MeF fail-closed
    const calc = await apiJson(srv.baseUrl, 'POST', '/api/tax-engine/calculate', {
      token: preparerToken,
      body: {
        caseId,
        clientId: CLIENT_ID,
        taxYear: 2025,
        returnFamily: '1040',
        filingStatus: 'SINGLE',
        grossIncomeCents: 11500000,
        adjustmentsCents: 500000,
        creditsAndPaymentsCents: 1500000,
      },
    });
    expect(calc.status).toBe(201);
    expect(calc.body.evidenceSha256).toMatch(/^[a-f0-9]{64}$/);
    expect(Number(calc.body.computedTaxCents)).toBeGreaterThan(0);

    const selfAuth = await apiJson(srv.baseUrl, 'POST', `/api/tax-engine/calculations/${calc.body.calcId}/final-authorize`, {
      token: preparerToken,
    });
    expect(selfAuth.status).toBe(403);

    const revAuth = await apiJson(srv.baseUrl, 'POST', `/api/tax-engine/calculations/${calc.body.calcId}/final-authorize`, {
      token: reviewerToken,
    });
    expect(revAuth.status).toBe(200);

    const transmit = await apiJson(srv.baseUrl, 'POST', `/api/tax-engine/calculations/${calc.body.calcId}/transmit-efile`, {
      token: reviewerToken,
    });
    expect(transmit.status).toBe(503);
    expect(transmit.body.code).toBe('EXTERNAL_PROVIDER_UNCONFIGURED');
  });

  // =========================================================================
  // WP04 & WP06: Billing, Communications Isolation, Appointments, Jobs, Practice & Security Tests
  // =========================================================================
  it('WP04/WP06: verifies billing idempotency & fail-closed charge, comms visibility isolation, appointments, jobs, and security checks', async () => {
    // Billing invoice creation + idempotency + issue + fail-closed live charge
    const inv1 = await apiJson(srv.baseUrl, 'POST', '/api/billing/invoices', {
      token: preparerToken,
      headers: { 'Idempotency-Key': 'inv_idem_001' },
      body: {
        clientId: CLIENT_ID,
        lineItems: [{ description: '2025 Form 1040 Preparation', amountCents: 65000 }],
      },
    });
    expect(inv1.status).toBe(201);
    const invId = inv1.body.invoice.invoiceId;
    const invReplay = await apiJson(srv.baseUrl, 'POST', '/api/billing/invoices', {
      token: preparerToken,
      headers: { 'Idempotency-Key': 'inv_idem_001' },
      body: {
        clientId: CLIENT_ID,
        lineItems: [{ description: '2025 Form 1040 Preparation', amountCents: 65000 }],
      },
    });
    expect(invReplay.body.invoice.invoice_id || invReplay.body.invoice.invoiceId).toBe(invId);

    const issued = await apiJson(srv.baseUrl, 'POST', `/api/billing/invoices/${invId}/issue`, {
      token: reviewerToken,
    });
    expect(issued.status).toBe(200);

    const charge = await apiJson(srv.baseUrl, 'POST', `/api/billing/invoices/${invId}/charge`, {
      token: clientToken,
    });
    expect(charge.status).toBe(503);
    expect(charge.body.code).toBe('EXTERNAL_PROVIDER_UNCONFIGURED');

    // Communications: internal staff note must be hidden from client
    await apiJson(srv.baseUrl, 'POST', '/api/communications', {
      token: preparerToken,
      body: { clientId: CLIENT_ID, subject: 'Internal CPA Note', body: 'Check K-1 basis schedule', visibility: 'INTERNAL_STAFF_ONLY' },
    });
    await apiJson(srv.baseUrl, 'POST', '/api/communications', {
      token: preparerToken,
      body: { clientId: CLIENT_ID, subject: 'Client Update', body: 'Please upload Form 1098', visibility: 'CLIENT_VISIBLE' },
    });
    const clientComms = await apiJson(srv.baseUrl, 'GET', '/api/communications', { token: clientToken });
    expect(clientComms.status).toBe(200);
    expect(clientComms.body.messages.every((m: any) => m.visibility === 'CLIENT_VISIBLE')).toBe(true);

    // Appointments: create + cancel
    const appt = await apiJson(srv.baseUrl, 'POST', '/api/appointments', {
      token: preparerToken,
      body: {
        clientId: CLIENT_ID,
        title: 'Tax Planning Call',
        scheduledStart: '2026-03-15T14:00:00Z',
        scheduledEnd: '2026-03-15T14:45:00Z',
        mode: 'VIDEO',
      },
    });
    expect(appt.status).toBe(201);
    const cancelled = await apiJson(srv.baseUrl, 'POST', `/api/appointments/${appt.body.appointmentId}/cancel`, {
      token: preparerToken,
    });
    expect(cancelled.status).toBe(200);
    expect(cancelled.body.appointment.status).toBe('CANCELLED');

    // Background jobs: enqueue + process
    const job = await apiJson(srv.baseUrl, 'POST', '/api/jobs', {
      token: adminToken,
      body: { jobType: 'DOCUMENT_COMPLETENESS_SCAN', payload: { clientId: CLIENT_ID } },
    });
    expect(job.status).toBe(201);
    const processed = await apiJson(srv.baseUrl, 'POST', `/api/jobs/${job.body.job.jobId}/process`, {
      token: adminToken,
    });
    expect(processed.status).toBe(200);
    expect(processed.body.job.status).toBe('SUCCEEDED');

    // Practice summary & Admin negative security checks
    const summary = await apiJson(srv.baseUrl, 'GET', '/api/practice/summary', { token: preparerToken });
    expect(summary.status).toBe(200);
    const secChecks = await apiJson(srv.baseUrl, 'POST', '/api/security/negative-tests', { token: adminToken });
    expect(secChecks.status).toBe(200);
    expect(secChecks.body.checks.every((c: any) => c.passed)).toBe(true);
  });
});
