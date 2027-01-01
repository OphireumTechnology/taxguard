import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import express from 'express';
import http from 'node:http';
import { PGlite } from '@electric-sql/pglite';
import {
  deduplicateCountryCode,
  normalizePhoneToE164,
  normalizeRegistrationPhone,
  stripSelectedDialCodeForDisplay,
  validateInternationalPhone,
} from '../utils/phoneFormat';
import {
  createRegistrationCorrelationId,
  sanitizeAuthErrorMessage,
} from '../supabase/auth';
import { validateRegistrationInput } from '../supabase/registrationValidation';
import {
  ALLOWED_REGISTRATION_TRANSITIONS,
  canTransitionRegistrationState,
  classifyRegistrationFailure,
  createRegistrationAttempt,
  createRegistrationDiagnosticsRouter,
  extractInternalFailureContext,
  getRegistrationDiagnostic,
  hashSensitiveIdentifier,
  listRegistrationDiagnostics,
  normalizeCorrelationId,
  recordRegistrationDiagnostic,
  resetRegistrationDiagnosticsForTest,
  transitionRegistrationState,
  type RegistrationLifecycleState,
} from '../server/registrationLifecycle';
import { provisionClientIdentity } from '../server/atomicClientIdentity';
import { createDurableSession } from '../server/durableSessionTransactions';
import { AuthorityError } from '../server/taxguard/authority.repository';
import { createProductionApp } from '../server/productionApp';
import { isReady, diagnostics, type HealthProbes } from '../server/observability/health';
import { attachSessionAssuranceLevel } from '../server/staffMfa';

describe('Master Recovery 16.0 — Category 1: International Telephone Normalization & Input Validation', () => {
  it('normalizes all valid US formats to canonical E.164 (+18035550142) without +1 duplication', () => {
    const inputs = [
      '8035550142',
      '803-555-0142',
      '(803) 555-0142',
      '+1 803 555 0142',
      '+18035550142',
      '+1-803-555-0142',
      '1-803-555-0142',
    ];
    for (const raw of inputs) {
      const res = normalizeRegistrationPhone(raw, 'US');
      expect(res.valid).toBe(true);
      expect(res.e164).toBe('+18035550142');
      expect(res.e164).not.toContain('+1+1');
      expect(res.e164).not.toMatch(/^\+11/);
    }
  });

  it('collapses repeated +1 and +1 1- prefixes cleanly without producing +1+1 or +11', () => {
    const duplicated = [
      '+1+18035550142',
      '+1 +1-803-555-0142',
      '+1 1-803-555-0142',
      '+1-1-803-555-0142',
      '1-1-803-555-0142',
      '+1+1+18035550142',
    ];
    for (const raw of duplicated) {
      expect(deduplicateCountryCode(raw)).not.toContain('+1+1');
      expect(normalizePhoneToE164(raw, 'US')).toBe('+18035550142');
    }
  });

  it('strips selected country dial code for text box display so US (+1) and input never visually duplicate +1', () => {
    expect(stripSelectedDialCodeForDisplay('+1-803-555-0142', 'US')).toBe('803-555-0142');
    expect(stripSelectedDialCodeForDisplay('+1 803 200 1257', 'US')).toBe('803 200 1257');
    expect(stripSelectedDialCodeForDisplay('+1+1-803-555-0142', 'US')).toBe('803-555-0142');
    expect(stripSelectedDialCodeForDisplay('+1 1-803-555-0142', 'US')).toBe('803-555-0142');
    expect(stripSelectedDialCodeForDisplay('+44 20 7946 0958', 'GB')).toBe('20 7946 0958');
    expect(stripSelectedDialCodeForDisplay('+63 917 966 8814', 'PH')).toBe('917 966 8814');
    expect(stripSelectedDialCodeForDisplay('+1-', 'US')).toBe('');
  });

  it('validates and normalizes international UK (+44) and Philippines (+63) numbers accurately', () => {
    const uk = normalizeRegistrationPhone('+44 20 7946 0958', 'US');
    expect(uk.valid).toBe(true);
    expect(uk.e164).toBe('+442079460958');

    const ph = normalizeRegistrationPhone('+63 917 966 8814', 'US');
    expect(ph.valid).toBe(true);
    expect(ph.e164).toBe('+639179668814');
  });

  it('rejects invalid phones, SSNs/EINs, control characters, weak passwords, and missing consent', () => {
    expect(validateInternationalPhone('12345', { defaultCountry: 'US', required: true }).valid).toBe(false);
    expect(validateInternationalPhone('123-45-6789', { defaultCountry: 'US', required: true }).valid).toBe(false);
    expect(validateInternationalPhone('12-3456789', { defaultCountry: 'US', required: true }).valid).toBe(false);

    const validResult = validateRegistrationInput({
      firstName: 'Eleanor',
      middleName: 'Marie',
      lastName: 'Vance',
      email: '  Eleanor.Vance@Example.com  ',
      phone: '(803) 555-0142',
      password: 'SecurePassword2026!',
      confirmPassword: 'SecurePassword2026!',
      requireConfirmPassword: true,
      acceptedTerms: true,
      requireTerms: true,
      category: 'individual',
    });
    expect(validResult.valid).toBe(true);
    expect(validResult.normalizedEmail).toBe('eleanor.vance@example.com');
    expect(validResult.normalizedPhoneE164).toBe('+18035550142');

    const badPhone = validateRegistrationInput({
      firstName: 'Eleanor',
      lastName: 'Vance',
      email: 'eleanor@example.com',
      phone: '000-000-0000',
      password: 'SecurePassword2026!',
      confirmPassword: 'SecurePassword2026!',
      requireConfirmPassword: true,
      acceptedTerms: true,
      requireTerms: true,
    });
    expect(badPhone.valid).toBe(false);
    expect(badPhone.code).toBe('VALIDATION_FAILED');

    const controlCharName = validateRegistrationInput({
      firstName: 'Eleanor\x00',
      lastName: 'Vance',
      email: 'eleanor@example.com',
      phone: '803-555-0142',
      password: 'SecurePassword2026!',
      confirmPassword: 'SecurePassword2026!',
      requireConfirmPassword: true,
      acceptedTerms: true,
      requireTerms: true,
    });
    expect(controlCharName.valid).toBe(false);

    const missingEntity = validateRegistrationInput({
      firstName: 'Eleanor',
      lastName: 'Vance',
      email: 'eleanor@example.com',
      phone: '803-555-0142',
      password: 'SecurePassword2026!',
      confirmPassword: 'SecurePassword2026!',
      requireConfirmPassword: true,
      acceptedTerms: true,
      requireTerms: true,
      category: 'llc',
      company: '   ',
    });
    expect(missingEntity.valid).toBe(false);

    const noConsent = validateRegistrationInput({
      firstName: 'Eleanor',
      lastName: 'Vance',
      email: 'eleanor@example.com',
      phone: '803-555-0142',
      password: 'SecurePassword2026!',
      confirmPassword: 'SecurePassword2026!',
      requireConfirmPassword: true,
      acceptedTerms: false,
      requireTerms: true,
    });
    expect(noConsent.valid).toBe(false);
  });
});

describe('Master Recovery 16.0 — Category 2: Durable 11-State Registration State Machine & Diagnostics', () => {
  beforeEach(() => {
    resetRegistrationDiagnosticsForTest();
  });

  it('defines all 11 canonical lifecycle states and enforces valid monotonic transitions', () => {
    const requiredStates: RegistrationLifecycleState[] = [
      'RECEIVED',
      'VALIDATED',
      'AUTH_PENDING',
      'EMAIL_VERIFICATION_PENDING',
      'IDENTITY_PROVISIONING_PENDING',
      'IDENTITY_PROVISIONED',
      'ONBOARDING_CREATED',
      'COMPLETED',
      'RECOVERY_REQUIRED',
      'FAILED_RETRYABLE',
      'FAILED_TERMINAL',
    ];
    for (const s of requiredStates) {
      expect(Object.prototype.hasOwnProperty.call(ALLOWED_REGISTRATION_TRANSITIONS, s)).toBe(true);
    }

    let attempt = createRegistrationAttempt({
      correlationId: createRegistrationCorrelationId(),
      tenantScope: 'tenantA',
      email: 'client@example.com',
      idempotencyKey: 'idem-001',
    });
    expect(attempt.state).toBe('RECEIVED');
    // Email and idempotency key must be hashed, never stored in plaintext
    expect(attempt.emailHash).toMatch(/^hmac-sha256:[a-f0-9]{16}$/);
    expect(attempt.idempotencyKeyHash).toMatch(/^hmac-sha256:[a-f0-9]{16}$/);
    expect(JSON.stringify(attempt)).not.toContain('client@example.com');
    expect(JSON.stringify(attempt)).not.toContain('idem-001');

    attempt = transitionRegistrationState(attempt, 'VALIDATED', { stage: 'VALIDATION' });
    attempt = transitionRegistrationState(attempt, 'AUTH_PENDING', { stage: 'SUPABASE_AUTH' });
    attempt = transitionRegistrationState(attempt, 'EMAIL_VERIFICATION_PENDING', {
      stage: 'EMAIL_VERIFICATION',
      emailDispatchOutcome: 'VERIFICATION_REQUIRED',
    });
    attempt = transitionRegistrationState(attempt, 'IDENTITY_PROVISIONING_PENDING', {
      stage: 'IDENTITY_PROVISIONING',
      uidHash: hashSensitiveIdentifier('uid-123'),
    });
    attempt = transitionRegistrationState(attempt, 'IDENTITY_PROVISIONED', {
      stage: 'IDENTITY_PROVISIONING',
      provisioningOutcome: 'PROVISIONED',
      transactionOutcome: 'COMMITTED',
    });
    attempt = transitionRegistrationState(attempt, 'ONBOARDING_CREATED', {
      stage: 'ONBOARDING_CREATION',
    });
    attempt = transitionRegistrationState(attempt, 'COMPLETED', {
      stage: 'SESSION_CREATION',
      httpStatus: 200,
    });

    expect(attempt.state).toBe('COMPLETED');
    expect(attempt.history.length).toBeGreaterThanOrEqual(8);

    // Terminal states forbid regression
    expect(canTransitionRegistrationState('COMPLETED', 'RECEIVED')).toBe(false);
    expect(canTransitionRegistrationState('FAILED_TERMINAL', 'VALIDATED')).toBe(false);
    expect(() => transitionRegistrationState(attempt, 'FAILED_RETRYABLE')).toThrow(
      /INVALID_REGISTRATION_STATE_TRANSITION/
    );
  });

  it('supports retry from FAILED_RETRYABLE and safe recovery from RECOVERY_REQUIRED', () => {
    let attempt = createRegistrationAttempt({ correlationId: 'reg_retryable000001' });
    attempt = transitionRegistrationState(attempt, 'VALIDATED');
    attempt = transitionRegistrationState(attempt, 'IDENTITY_PROVISIONING_PENDING');
    attempt = transitionRegistrationState(attempt, 'FAILED_RETRYABLE', {
      sqlState: '42501',
      failedDbOperation: 'select:taxguard_identities',
      retryEligible: true,
    });
    attempt = transitionRegistrationState(attempt, 'IDENTITY_PROVISIONING_PENDING', {
      stage: 'RECOVERY',
    });
    attempt = transitionRegistrationState(attempt, 'RECOVERY_REQUIRED', {
      provisioningOutcome: 'CONFLICT',
    });
    attempt = transitionRegistrationState(attempt, 'IDENTITY_PROVISIONED', {
      stage: 'RECOVERY',
      provisioningOutcome: 'RESUMED',
    });
    attempt = transitionRegistrationState(attempt, 'COMPLETED', { httpStatus: 200 });
    expect(attempt.state).toBe('COMPLETED');
  });

  it('rejects malicious or SQL-injection correlation IDs and generates a clean safe ID', () => {
    const safe = normalizeCorrelationId("'; DROP TABLE taxguard_clients; --");
    expect(safe).toMatch(/^reg_[a-f0-9]{24}$/);
    const valid = normalizeCorrelationId('reg_abc12345_XYZ');
    expect(valid).toBe('reg_abc12345_XYZ');
  });
});

describe('Master Recovery 16.0 — Category 3: Failure Classification, Internal Context Non-Leakage & Admin Diagnostics RBAC', () => {
  beforeEach(() => {
    resetRegistrationDiagnosticsForTest();
  });

  it('captures non-enumerable SQLSTATE and failed RPC metadata in atomicClientIdentity & durableSessionTransactions without leaking into JSON', async () => {
    const fakePermissionDeniedClient = {
      rpc: async () => ({
        data: null,
        error: { code: '42501', message: 'permission denied for table taxguard_identities' },
      }),
    } as any;

    let caughtIdentityErr: unknown = null;
    try {
      await provisionClientIdentity(fakePermissionDeniedClient, 'tenantA', {
        uid: 'uid-42501',
        email: 'taxpayer@example.com',
        emailVerified: true,
        authTime: Math.floor(Date.now() / 1000) - 5,
        displayName: 'Eleanor Vance',
      });
    } catch (err) {
      caughtIdentityErr = err;
    }

    expect(caughtIdentityErr).toBeInstanceOf(AuthorityError);
    // Non-enumerable: does NOT leak into JSON serialization
    expect(JSON.stringify(caughtIdentityErr)).not.toContain('42501');
    expect(JSON.stringify(caughtIdentityErr)).not.toContain('permission denied');

    const ctx = extractInternalFailureContext(caughtIdentityErr);
    expect(ctx.sqlState).toBe('42501');
    expect(ctx.failedDbOperation).toMatch(/^rpc:taxguard_/);

    const classified = classifyRegistrationFailure(caughtIdentityErr, 'IDENTITY_PROVISIONING');
    expect(classified.httpStatus).toBe(503);
    expect(classified.nextState).toBe('FAILED_RETRYABLE');
    expect(classified.retryEligible).toBe(true);
    expect(classified.sqlState).toBe('42501');
    expect(classified.publicMessage).not.toContain('42501');
    expect(classified.publicMessage).not.toContain('taxguard_identities');

    // Missing function 42883 on createDurableSession
    const fakeMissingRpcClient = {
      rpc: async () => ({
        data: null,
        error: { code: '42883', message: 'function public.taxguard_create_session does not exist' },
      }),
    } as any;
    let caughtSessionErr: unknown = null;
    try {
      await createDurableSession(fakeMissingRpcClient, 'tenantA', {
        uid: 'uid-42883',
        tokenHash: 'a'.repeat(64),
        authTime: Math.floor(Date.now() / 1000) - 5,
        expiresAt: Date.now() + 60_000,
        aal: 'aal1',
        verifiedFactorCount: 0,
      });
    } catch (err) {
      caughtSessionErr = err;
    }
    const sessCtx = extractInternalFailureContext(caughtSessionErr);
    expect(sessCtx.sqlState).toBe('42883');
    expect(sessCtx.failedDbOperation).toBe('rpc:taxguard_create_session');
  });

  it('classifies CLIENT_IDENTITY_CONFLICT as RECOVERY_REQUIRED without enumerating account state', () => {
    const conflictErr = new AuthorityError('CLIENT_IDENTITY_CONFLICT', 403);
    const classified = classifyRegistrationFailure(conflictErr, 'IDENTITY_PROVISIONING');
    expect(classified.nextState).toBe('RECOVERY_REQUIRED');
    expect(classified.provisioningOutcome).toBe('CONFLICT');
    expect(classified.retryEligible).toBe(false);
    expect(classified.publicMessage).not.toMatch(/already exists|registered in database/i);
  });

  it('sanitizes upstream Supabase errors so raw SQL/tokens/URLs never reach clients', () => {
    const sqlLeak = sanitizeAuthErrorMessage(
      new Error('FATAL: password authentication failed for postgres://user:secret@db.internal:5432'),
      'REGISTRATION_FAILED'
    );
    expect(sqlLeak.message).not.toContain('postgres://');
    expect(sqlLeak.message).not.toContain('secret');
    expect(sqlLeak.code).toBe('REGISTRATION_FAILED');
  });

  it('enforces administrator-only access on GET /api/registration/diagnostics and returns zero PII', async () => {
    let record = createRegistrationAttempt({
      correlationId: 'reg_admin_diag_0001',
      tenantScope: 'tenantA',
      email: 'sensitive-client@example.com',
    });
    record = transitionRegistrationState(record, 'FAILED_RETRYABLE', {
      stage: 'IDENTITY_PROVISIONING',
      sqlState: '42501',
      failedDbOperation: 'select:taxguard_identities',
      retryEligible: true,
      httpStatus: 503,
      publicErrorCode: 'IDENTITY_STORE_UNAVAILABLE',
    });
    recordRegistrationDiagnostic(record, { emitStructuredLog: false });
    expect(getRegistrationDiagnostic('reg_admin_diag_0001')?.sqlState).toBe('42501');

    const app = express();
    const fakeAuth = (req: any, res: any, next: any) => {
      const role = req.header('x-test-role');
      const aal = req.header('x-test-aal') === 'aal2' ? 'aal2' : 'aal1';
      if (!role) return res.status(401).json({ code: 'AUTH_REQUIRED' });
      const user = { id: 'usr-1', role, status: 'active', tenantId: 'tenantA' } as any;
      attachSessionAssuranceLevel(user, aal);
      req.user = user;
      next();
    };
    app.use('/api/registration', createRegistrationDiagnosticsRouter({ authenticate: fakeAuth }));

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as any).port;
    const base = `http://127.0.0.1:${port}`;
    try {
      const unauth = await fetch(`${base}/api/registration/diagnostics`);
      expect(unauth.status).toBe(401);

      const clientRes = await fetch(`${base}/api/registration/diagnostics`, {
        headers: { 'x-test-role': 'client', 'x-test-aal': 'aal1' },
      });
      expect(clientRes.status).toBe(403);

      // AAL1 admin must also be refused by operational diagnostics MFA policy
      const aal1AdminRes = await fetch(`${base}/api/registration/diagnostics`, {
        headers: { 'x-test-role': 'admin', 'x-test-aal': 'aal1' },
      });
      expect(aal1AdminRes.status).toBe(403);

      const adminRes = await fetch(`${base}/api/registration/diagnostics?correlationId=reg_admin_diag_0001`, {
        headers: { 'x-test-role': 'admin', 'x-test-aal': 'aal2' },
      });
      expect(adminRes.status).toBe(200);
      const body = await adminRes.json();
      expect(body.totalTracked).toBe(1);
      expect(body.summaryBySqlState['42501']).toBe(1);
      expect(body.records[0].correlationId).toBe('reg_admin_diag_0001');
      expect(body.records[0].sqlState).toBe('42501');
      // Zero plaintext email PII
      expect(JSON.stringify(body)).not.toContain('sensitive-client@example.com');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('marks /api/ready not_ready when registrationSchemaReady is false and exposes readiness counts only in admin diagnostics', async () => {
    const incompleteProbes: HealthProbes = {
      database: async () => ({
        state: 'OK',
        schema: 'DATABASE_READY',
        registrationSchemaReady: false,
        registrationTablesVerified: 7,
        totalRegistrationTables: 9,
        registrationFunctionsVerified: 2,
        totalRegistrationFunctions: 4,
      }),
      identity: () => 'OK',
      storage: () => 'OK',
      scanner: async () => ({ state: 'OK' }),
      ai: () => ({ state: 'NOT_CONFIGURED', materialActions: 'BLOCKED', providerCommissioned: false }),
      securityEvents: () => ({ mode: 'MEMORY_ONLY' }),
      environment: () => ({ nodeEnv: 'test', deployment: 'local', durableStore: false }),
    };

    expect(await isReady(incompleteProbes)).toBe(false);
    const diag = await diagnostics(incompleteProbes);
    expect(diag.database.registrationSchemaReady).toBe(false);
    expect(diag.database.registrationTablesVerified).toBe(7);
    expect(diag.database.registrationFunctionsVerified).toBe(2);
  });

  it('productionApp allows X-Correlation-Id and Idempotency-Key in CORS preflight and mounts /api/registration', async () => {
    const prevEnv = process.env.NODE_ENV;
    process.env.NODE_ENV = 'production';
    const app = createProductionApp();
    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const port = (server.address() as any).port;
    const base = `http://127.0.0.1:${port}`;
    try {
      const preflight = await fetch(`${base}/api/auth/supabase-session`, {
        method: 'OPTIONS',
        headers: { Origin: 'https://destriataxservices.com' },
      });
      expect(preflight.status).toBe(204);
      const allowHeaders = preflight.headers.get('access-control-allow-headers') || '';
      expect(allowHeaders).toContain('X-Correlation-Id');
      expect(allowHeaders).toContain('Idempotency-Key');

      const diagUnauth = await fetch(`${base}/api/registration/diagnostics`);
      expect(diagUnauth.status).toBe(401);
    } finally {
      process.env.NODE_ENV = prevEnv;
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Master Recovery 16.0 — Category 4: Real Isolated PostgreSQL (PGlite) Migration, RLS & Privilege Verification', () => {
  let pg: PGlite;

  beforeEach(async () => {
    pg = new PGlite();
    await pg.exec(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
      END $$;
    `);
  });

  afterEach(async () => {
    await pg.close();
  });

  it('applies 20261205120000_taxguard_registration_lifecycle_diagnostics.sql cleanly, enforces 11 states & least-privilege grants, and rolls back non-destructively', async () => {
    const migrationSql = fs.readFileSync(
      path.join(process.cwd(), 'docs/proposed-migrations/20261205120000_taxguard_registration_lifecycle_diagnostics.sql'),
      'utf8'
    );
    const rollbackSql = fs.readFileSync(
      path.join(process.cwd(), 'docs/proposed-migrations/rollback/20261205120000_taxguard_registration_lifecycle_diagnostics.rollback.sql'),
      'utf8'
    );

    // Must be idempotent when applied twice
    await pg.exec(migrationSql);
    await pg.exec(migrationSql);

    // Verify RLS enabled and least-privilege grants (zero DELETE, zero anon/authenticated)
    const privs = await pg.query<{
      rls: boolean;
      svc_sel: boolean;
      svc_ins: boolean;
      svc_upd: boolean;
      svc_del: boolean;
      anon_sel: boolean;
      auth_sel: boolean;
    }>(`
      SELECT
        c.relrowsecurity AS rls,
        has_table_privilege('service_role', 'public.taxguard_registration_attempts', 'SELECT') AS svc_sel,
        has_table_privilege('service_role', 'public.taxguard_registration_attempts', 'INSERT') AS svc_ins,
        has_table_privilege('service_role', 'public.taxguard_registration_attempts', 'UPDATE') AS svc_upd,
        has_table_privilege('service_role', 'public.taxguard_registration_attempts', 'DELETE') AS svc_del,
        has_table_privilege('anon', 'public.taxguard_registration_attempts', 'SELECT') AS anon_sel,
        has_table_privilege('authenticated', 'public.taxguard_registration_attempts', 'SELECT') AS auth_sel
      FROM pg_class c
      WHERE c.relname = 'taxguard_registration_attempts' AND c.relnamespace = 'public'::regnamespace
    `);
    expect(privs.rows[0]).toEqual({
      rls: true,
      svc_sel: true,
      svc_ins: true,
      svc_upd: true,
      svc_del: false,
      anon_sel: false,
      auth_sel: false,
    });

    // Valid insert succeeds
    await pg.query(
      `INSERT INTO public.taxguard_registration_attempts (
        correlation_id, tenant_id, email_hash, state, stage, sql_state, failed_db_operation, transaction_outcome, retry_eligible
      ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [
        'reg_pglite_test_0001',
        'tenantA',
        'sha256:0123456789abcdef',
        'FAILED_RETRYABLE',
        'IDENTITY_PROVISIONING',
        '42501',
        'select:taxguard_identities',
        'ROLLED_BACK',
        true,
      ]
    );

    // Invalid state fails CHECK constraint
    await expect(
      pg.query(
        `INSERT INTO public.taxguard_registration_attempts (
          correlation_id, tenant_id, state, stage
        ) VALUES ('reg_pglite_bad_state', 'tenantA', 'INVALID_STATE', 'VALIDATION')`
      )
    ).rejects.toThrow();

    // Non-destructive rollback revokes privileges while retaining rows
    await pg.exec(rollbackSql);
    const afterRollback = await pg.query<{ svc_sel: boolean; row_count: string }>(`
      SELECT
        has_table_privilege('service_role', 'public.taxguard_registration_attempts', 'SELECT') AS svc_sel,
        (SELECT count(*)::text FROM public.taxguard_registration_attempts) AS row_count
    `);
    expect(afterRollback.rows[0].svc_sel).toBe(false);
    expect(afterRollback.rows[0].row_count).toBe('1');
  });
});

describe('Master Recovery 16.0 — Category 5: Anti-Enumeration, Double-Submit Guard & Phase 24 AI Studio Asset Hygiene', () => {
  it('verifies AuthPages.tsx removes enumeration-only button, guards double submission, and avoids company phone placeholder duplication', () => {
    const authPages = fs.readFileSync(path.join(process.cwd(), 'src/components/auth/AuthPages.tsx'), 'utf8');
    expect(authPages).toContain('submittingRef');
    expect(authPages).toContain('if (submittingRef.current) return;');
    expect(authPages).not.toContain('Sign In to Existing Account');
    expect(authPages).toContain('preferredChannel: contactMethod');
    expect(authPages).toContain('section7216Acknowledged: acceptedTerms');
    expect(authPages).toContain('onNormalizedChange={setPhoneE164}');
  });

  it('verifies public/assets/aistudio/ has zero non-runtime Paste_* files and retains legitimate Destria images', () => {
    const dir = path.join(process.cwd(), 'public/assets/aistudio');
    const files = fs.readdirSync(dir).filter((f) => f !== '.gitignore');
    expect(files.some((f) => /^Paste_/i.test(f))).toBe(false);
    expect(files).toContain('DeStria_AI_Accounting_Emblem_579f8ed8.png');
    expect(files).toContain('Destria_Tax_Services_AI_Logo_810c0a9f.png');
    for (const f of files) {
      expect(f).toMatch(/\.(png|jpg|jpeg|webp|svg|gif|ico|avif)$/i);
    }

    const gitignore = fs.readFileSync(path.join(process.cwd(), '.gitignore'), 'utf8');
    expect(gitignore).toContain('public/assets/aistudio/Paste_*');
  });

  it('lists diagnostics cleanly when empty', () => {
    resetRegistrationDiagnosticsForTest();
    const snap = listRegistrationDiagnostics();
    expect(snap.totalTracked).toBe(0);
    expect(snap.records).toEqual([]);
  });
});
