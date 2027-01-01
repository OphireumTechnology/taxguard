/**
 * TaxGuard Master Development 18.0 — Unified Integration, Security & Durability Test Suite
 *
 * Verifies:
 * - Phase 03: Domain-separated keyed HMAC-SHA256 identifier hashing
 * - Phase 04: Real PGlite migration 20261205180000 (retention, unique idempotency index,
 *             BEFORE UPDATE transition & immutability guard trigger, non-destructive rollback)
 * - Phase 05: Hardened GET /api/registration/diagnostics (tenant isolation, anti-enumeration
 *             query filter rejection, per-admin sliding-window rate limiting, audit trail)
 * - Phase 06: Centralized dual protected-project safety guards (cvrlhixxczerytiocxid AND yialkjanoxqrlcsbykzc)
 * - Phase 10: Real database-backed SchemaProbe + Production Practice Store Initializer
 * - Phase 11: Permanent Business Operations (Filing Authority, Notice SLA, Annual Rollover, AI Workforce posture)
 * - Phase 15: Honest 8-dimension development percentages in docs/taxguard-master-traceability.json
 */

import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  createRegistrationAttempt,
  createRegistrationDiagnosticsRouter,
  hashSensitiveIdentifier,
  listDiagnosticAccessAudit,
  recordRegistrationDiagnostic,
  resetRegistrationDiagnosticsForTest,
  transitionRegistrationState,
} from '../server/registrationLifecycle';
import { attachSessionAssuranceLevel } from '../server/staffMfa';
import {
  PROTECTED_SUPABASE_PROJECT_REFS,
  containsProtectedProjectRef,
  isProtectedIdentityDestination,
  isProtectedOrMalformedDestination,
  isProtectedProjectRef,
} from '../supabase/protectedDestination';
import { validateStagingEnvironment } from '../server/config/stagingEnvironmentValidator';
import { assessStagingConfiguration } from '../server/config/stagingConfiguration';
import { validationTarget } from '../server/providerValidationTarget';
import { configuredMfaResetProvider } from '../server/mfaResetProvider';
import { postgresPoolConfig } from '../server/taxguard/postgresPool';
import {
  createDatabaseSchemaProbe,
  initializeProductionPracticeStore,
  probeAllCutoverRoutes,
} from '../server/taxguard/practice/productionPracticeStore';
import {
  AI_WORKFORCE_GOVERNANCE_POSTURE,
  evaluateFilingAuthority,
  evaluateNoticeSla,
  executeControlledAnnualRollover,
} from '../server/taxguard/permanentBusinessOperations';
import { DurableEngagementRepository } from '../server/taxguard/durableEngagementRepository';

describe('Master Development 18.0 — Phase 03: Keyed HMAC-SHA256 Diagnostics Hashing', () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('uses domain-separated keyed HMAC-SHA256 so email, uid, and idempotency digests never collide and change with key rotation', () => {
    vi.stubEnv('TAXGUARD_DIAGNOSTICS_HASH_KEY', 'key-material-alpha-0123456789abcdef');
    const emailHashA = hashSensitiveIdentifier('client@example.com', 'email');
    const uidHashA = hashSensitiveIdentifier('client@example.com', 'uid');
    const idemHashA = hashSensitiveIdentifier('client@example.com', 'idempotency');

    expect(emailHashA).toMatch(/^hmac-sha256:[a-f0-9]{16}$/);
    expect(emailHashA).not.toBe(uidHashA);
    expect(emailHashA).not.toBe(idemHashA);
    expect(uidHashA).not.toBe(idemHashA);

    // Key rotation changes digest — prevents offline rainbow-table enumeration
    vi.stubEnv('TAXGUARD_DIAGNOSTICS_HASH_KEY', 'key-material-beta-fedcba9876543210');
    const emailHashB = hashSensitiveIdentifier('client@example.com', 'email');
    expect(emailHashB).toMatch(/^hmac-sha256:[a-f0-9]{16}$/);
    expect(emailHashB).not.toBe(emailHashA);
  });
});

describe('Master Development 18.0 — Phase 04: Real Isolated PostgreSQL (PGlite) Authority Hardening', () => {
  it('enforces retention, unique idempotency index, transition & immutability guard trigger, and non-destructive rollback', async () => {
    const db = new PGlite();
    try {
      await db.exec(`
        DO $$
        BEGIN
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated; END IF;
          IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role; END IF;
        END $$;
      `);

      const baseSql = fs.readFileSync(
        path.join(process.cwd(), 'docs/proposed-migrations/20261205120000_taxguard_registration_lifecycle_diagnostics.sql'),
        'utf8'
      );
      const hardenSql = fs.readFileSync(
        path.join(process.cwd(), 'docs/proposed-migrations/20261205180000_taxguard_registration_attempts_authority_hardening.sql'),
        'utf8'
      );
      const rollbackSql = fs.readFileSync(
        path.join(process.cwd(), 'docs/proposed-migrations/rollback/20261205180000_taxguard_registration_attempts_authority_hardening.rollback.sql'),
        'utf8'
      );

      await db.exec(baseSql);
      await db.exec(hardenSql);
      // Idempotent re-application must succeed cleanly
      await db.exec(hardenSql);

      // Insert initial valid attempt
      await db.exec(`
        INSERT INTO public.taxguard_registration_attempts (
          correlation_id, tenant_id, idempotency_key_hash, email_hash, state, stage
        ) VALUES (
          'reg_m18_pglite_001', 'tenantA', 'hmac-sha256:aaaa1111bbbb2222', 'hmac-sha256:cccc3333dddd4444', 'RECEIVED', 'VALIDATION'
        );
      `);

      // 1. Retention column must default to ~90 days in the future
      const retRes = await db.query<{ days_ahead: number }>(`
        SELECT EXTRACT(DAY FROM (retention_until - created_at))::int AS days_ahead
        FROM public.taxguard_registration_attempts
        WHERE correlation_id = 'reg_m18_pglite_001';
      `);
      expect(retRes.rows[0].days_ahead).toBeGreaterThanOrEqual(89);

      // 2. Duplicate (tenant_id, idempotency_key_hash) must be rejected at DB level
      await expect(
        db.exec(`
          INSERT INTO public.taxguard_registration_attempts (
            correlation_id, tenant_id, idempotency_key_hash, state, stage
          ) VALUES (
            'reg_m18_pglite_002', 'tenantA', 'hmac-sha256:aaaa1111bbbb2222', 'RECEIVED', 'VALIDATION'
          );
        `)
      ).rejects.toThrow(/duplicate key|unique/i);

      // 3. Invalid transition jump RECEIVED -> COMPLETED must fail closed via trigger
      await expect(
        db.exec(`
          UPDATE public.taxguard_registration_attempts
          SET state = 'COMPLETED', updated_at = NOW() + INTERVAL '1 second'
          WHERE correlation_id = 'reg_m18_pglite_001';
        `)
      ).rejects.toThrow(/REGISTRATION_ATTEMPT_INVALID_TRANSITION/);

      // 4. Tenant immutability must be enforced on UPDATE
      await expect(
        db.exec(`
          UPDATE public.taxguard_registration_attempts
          SET tenant_id = 'tenantB', updated_at = NOW() + INTERVAL '1 second'
          WHERE correlation_id = 'reg_m18_pglite_001';
        `)
      ).rejects.toThrow(/REGISTRATION_ATTEMPT_TENANT_IMMUTABLE/);

      // 5. Valid transitions RECEIVED -> VALIDATED -> IDENTITY_PROVISIONING_PENDING -> COMPLETED must succeed
      await db.exec(`
        UPDATE public.taxguard_registration_attempts
        SET state = 'VALIDATED', updated_at = NOW() + INTERVAL '1 second'
        WHERE correlation_id = 'reg_m18_pglite_001';

        UPDATE public.taxguard_registration_attempts
        SET state = 'IDENTITY_PROVISIONING_PENDING', updated_at = NOW() + INTERVAL '2 seconds'
        WHERE correlation_id = 'reg_m18_pglite_001';

        UPDATE public.taxguard_registration_attempts
        SET state = 'COMPLETED', updated_at = NOW() + INTERVAL '3 seconds'
        WHERE correlation_id = 'reg_m18_pglite_001';
      `);

      // 6. Terminal state immutability: COMPLETED cannot be mutated back
      await expect(
        db.exec(`
          UPDATE public.taxguard_registration_attempts
          SET state = 'RECEIVED', updated_at = NOW() + INTERVAL '4 seconds'
          WHERE correlation_id = 'reg_m18_pglite_001';
        `)
      ).rejects.toThrow(/REGISTRATION_ATTEMPT_TERMINAL_IMMUTABLE/);

      // 7. Least-privilege check: service_role still has zero DELETE
      const privs = await db.query<{ can_del: boolean; anon_sel: boolean; auth_sel: boolean }>(`
        SELECT
          has_table_privilege('service_role', 'public.taxguard_registration_attempts', 'DELETE') AS can_del,
          has_table_privilege('anon', 'public.taxguard_registration_attempts', 'SELECT') AS anon_sel,
          has_table_privilege('authenticated', 'public.taxguard_registration_attempts', 'SELECT') AS auth_sel;
      `);
      expect(privs.rows[0]).toEqual({ can_del: false, anon_sel: false, auth_sel: false });

      // 8. Non-destructive rollback removes trigger while preserving all rows
      await db.exec(rollbackSql);
      const countAfter = await db.query<{ cnt: number }>(
        'SELECT COUNT(*)::int AS cnt FROM public.taxguard_registration_attempts;'
      );
      expect(countAfter.rows[0].cnt).toBe(1);
    } finally {
      await db.close();
    }
  }, 20_000);
});

describe('Master Development 18.0 — Phase 05: Hardened Administrative Diagnostics', () => {
  beforeEach(() => {
    resetRegistrationDiagnosticsForTest();
  });

  it('enforces tenant isolation, rejects anti-enumeration PII filters, applies rate limits, and records audit events', async () => {
    let recA = createRegistrationAttempt({
      correlationId: 'reg_tenant_a_0001',
      tenantScope: 'tenantA',
      email: 'alice@example.com',
    });
    recA = transitionRegistrationState(recA, 'FAILED_RETRYABLE', {
      stage: 'IDENTITY_PROVISIONING',
      sqlState: '42501',
    });
    recordRegistrationDiagnostic(recA, { emitStructuredLog: false });

    let recB = createRegistrationAttempt({
      correlationId: 'reg_tenant_b_0002',
      tenantScope: 'tenantB',
      email: 'bob@example.com',
    });
    recB = transitionRegistrationState(recB, 'FAILED_RETRYABLE', {
      stage: 'IDENTITY_PROVISIONING',
      sqlState: '42883',
    });
    recordRegistrationDiagnostic(recB, { emitStructuredLog: false });

    const app = express();
    const fakeAuth = (req: any, res: any, next: any) => {
      const tenantId = req.header('x-test-tenant') || 'tenantA';
      const user = { id: 'admin-1', role: 'admin', status: 'active', tenantId } as any;
      attachSessionAssuranceLevel(user, 'aal2');
      req.user = user;
      next();
    };
    app.use('/api/registration', createRegistrationDiagnosticsRouter({ authenticate: fakeAuth, maxRequestsPerMinute: 3 }));

    const server = await new Promise<http.Server>((resolve) => {
      const s = app.listen(0, '127.0.0.1', () => resolve(s));
    });
    const base = `http://127.0.0.1:${(server.address() as any).port}`;

    try {
      // 1. Tenant isolation: tenantA admin cannot read tenantB correlationId
      const crossTenant = await fetch(`${base}/api/registration/diagnostics?correlationId=reg_tenant_b_0002`, {
        headers: { 'x-test-tenant': 'tenantA' },
      });
      expect(crossTenant.status).toBe(200);
      const crossBody = await crossTenant.json();
      expect(crossBody.tenantScope).toBe('tenantA');
      expect(crossBody.records).toEqual([]);
      expect(crossBody.totalTracked).toBe(1);

      // 2. Anti-enumeration filter guard: email / emailHash / phone queries must be rejected
      const badFilter = await fetch(`${base}/api/registration/diagnostics?email=alice@example.com`, {
        headers: { 'x-test-tenant': 'tenantA' },
      });
      expect(badFilter.status).toBe(400);
      expect((await badFilter.json()).code).toBe('INVALID_DIAGNOSTIC_FILTER');

      // 3. Valid own-tenant read succeeds
      const ownRead = await fetch(`${base}/api/registration/diagnostics?correlationId=reg_tenant_a_0001`, {
        headers: { 'x-test-tenant': 'tenantA' },
      });
      expect(ownRead.status).toBe(200);
      const ownBody = await ownRead.json();
      expect(ownBody.records).toHaveLength(1);
      expect(ownBody.records[0].correlationId).toBe('reg_tenant_a_0001');

      // 4. 4th request within window triggers per-admin rate limit (maxRequestsPerMinute = 3)
      const limited = await fetch(`${base}/api/registration/diagnostics`, {
        headers: { 'x-test-tenant': 'tenantA' },
      });
      expect(limited.status).toBe(429);
      expect(limited.headers.get('retry-after')).toBeTruthy();
      expect((await limited.json()).code).toBe('DIAGNOSTICS_RATE_LIMITED');

      // 5. Audit log recorded all 4 outcomes with zero PII
      const audit = listDiagnosticAccessAudit('tenantA');
      expect(audit.map((a) => a.outcome)).toEqual(['RATE_LIMITED', 'ALLOWED', 'INVALID_FILTER', 'ALLOWED']);
      expect(JSON.stringify(audit)).not.toContain('alice@example.com');
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

describe('Master Development 18.0 — Phase 06: Dual Protected Production Project Safety Guards', () => {
  it.each(PROTECTED_SUPABASE_PROJECT_REFS)(
    'protects Supabase project ref %s across centralized destination, staging, MFA validation, and Postgres pool guards',
    (ref) => {
      expect(isProtectedProjectRef(ref)).toBe(true);
      expect(containsProtectedProjectRef(`https://${ref}.supabase.co`)).toBe(true);
      expect(isProtectedIdentityDestination(`https://${ref}.supabase.co`)).toBe(true);
      expect(isProtectedIdentityDestination(`postgresql://postgres.${ref}:x@aws-0-us-east-1.pooler.supabase.com:6543/postgres`)).toBe(true);
      expect(isProtectedOrMalformedDestination(`https://${ref}.supabase.co`)).toBe(true);
      expect(isProtectedOrMalformedDestination('not-a-valid-url')).toBe(true);

      // Staging configuration assessment refuses both protected refs
      const cfg = assessStagingConfiguration({
        NODE_ENV: 'production',
        TAXGUARD_TENANT_ID: 'staging',
        SUPABASE_URL: `https://${ref}.supabase.co`,
        SUPABASE_ANON_KEY: 'anon-key',
        SUPABASE_SERVICE_ROLE_KEY: 'service-key',
      });
      expect(cfg.issues.some((i) => i.code === 'PROTECTED_PRODUCTION_PROJECT_REFUSED')).toBe(true);

      // Staging environment validator refuses both protected refs
      const val = validateStagingEnvironment({
        SUPABASE_URL: `https://${ref}.supabase.co`,
        DATABASE_URL: `postgresql://postgres:x@db.${ref}.supabase.co:5432/postgres?sslmode=require`,
      });
      expect(val.issues.some((i) => i.field === 'SUPABASE_URL' && i.code === 'PROTECTED_PRODUCTION_PROJECT_REFUSED')).toBe(true);
      expect(val.issues.some((i) => i.field === 'DATABASE_URL' && i.code === 'PROTECTED_PRODUCTION_PROJECT_REFUSED')).toBe(true);

      // Provider MFA validation target refuses both protected refs
      const target = validationTarget({
        NODE_ENV: 'test',
        TAXGUARD_VALIDATION_CONFIRM: 'non-production',
        TAXGUARD_VALIDATION_SUPABASE_URL: `https://${ref}.supabase.co`,
        TAXGUARD_VALIDATION_SERVICE_ROLE_KEY: 'srv',
        TAXGUARD_VALIDATION_ANON_KEY: 'anon',
      });
      expect(target).toEqual({ ok: false, reason: 'REFUSED_PROTECTED_PROJECT' });

      // MFA reset provider refuses both protected refs
      expect(
        configuredMfaResetProvider({
          NODE_ENV: 'development',
          TAXGUARD_MFA_RESET_PROVIDER: 'supabase-admin',
          SUPABASE_URL: `https://${ref}.supabase.co`,
          SUPABASE_SERVICE_ROLE_KEY: 'srv',
        })
      ).toBeNull();

      // Direct PostgreSQL pool refuses both protected refs outside production
      expect(() =>
        postgresPoolConfig({
          NODE_ENV: 'development',
          DATABASE_URL: `postgresql://postgres:secret@db.${ref}.supabase.co:5432/postgres`,
        })
      ).toThrow('PROTECTED_PRODUCTION_DATABASE_REFUSED');
    }
  );
});

describe('Master Development 18.0 — Phase 10: Real Database-Backed Schema Probe & Practice Store Initializer', () => {
  it('fails closed on missing functions (42883/PGRST202), permission denial (42501), or null client, and verifies on proof of existence', async () => {
    const nullProbe = createDatabaseSchemaProbe(() => null);
    expect(await nullProbe('taxguard_onb_get')).toBe(false);

    // Invalid RPC names fail closed
    let profileChanges = true;
    const mockClient = {
      rpc: vi.fn(async (name: string) => {
        if (name === 'taxguard_onb_get' || (profileChanges && name === 'taxguard_profile_change_queue')) return { data: null, error: { code: 'P0001', message: 'tenant required' } };
        if (name === 'taxguard_doc_list') return { data: [], error: null };
        if (name === 'taxguard_bill_list') return { data: null, error: { code: '42501', message: 'permission denied' } };
        return { data: null, error: { code: '42883', message: 'function does not exist' } };
      }),
    } as any;

    const probe = createDatabaseSchemaProbe(() => mockClient);
    expect(await probe('bad_rpc; DROP TABLE x')).toBe(false);
    expect(await probe('taxguard_onb_get')).toBe(true);
    expect(await probe('taxguard_doc_list')).toBe(true);
    expect(await probe('taxguard_bill_list')).toBe(false);
    expect(await probe('taxguard_missing_fn')).toBe(false);

    const report = await probeAllCutoverRoutes(probe);
    const stageOne = report.routes.find((r) => r.key === 'stage-one');
    const billing = report.routes.find((r) => r.key === 'billing');
    expect(stageOne?.schemaVerified).toBe(true);
    expect(billing?.schemaVerified).toBe(false);
    // A database that has only the older of the two proposals does not open the address.
    profileChanges = false;
    expect((await probeAllCutoverRoutes(probe)).routes.find((r) => r.key === 'stage-one')?.schemaVerified).toBe(false);
  });

  it('initializes practice store handles cleanly without connecting to protected projects outside production', async () => {
    const handles = initializeProductionPracticeStore({
      NODE_ENV: 'test',
      SUPABASE_URL: 'https://yialkjanoxqrlcsbykzc.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'synthetic',
    });
    expect(handles.supabaseConfigured).toBe(false);
    expect(handles.postgresConfigured).toBe(false);
    expect(handles.mode).toBe('UNCONFIGURED');
    await handles.close();
  });
});

describe('Master Development 18.0 — Phase 11: Permanent Business Operations & Governance', () => {
  it('blocks regulated filing transmission until e-filing commissioning, reviewer approval, and taxpayer signature all hold', () => {
    const blocked = evaluateFilingAuthority({
      actorRole: 'accountant',
      returnStatus: 'FINAL_AUTHORIZED',
      independentReviewerApproved: true,
      taxpayerSignaturePackageVerified: true,
      efilingCommissioned: false,
    });
    expect(blocked.permitted).toBe(false);
    expect(blocked.transmissionPermitted).toBe(false);
    expect(blocked.status).toBe('BLOCKED_REGULATORY_COMMISSIONING');

    const ready = evaluateFilingAuthority({
      actorRole: 'reviewer',
      returnStatus: 'FINAL_AUTHORIZED',
      independentReviewerApproved: true,
      taxpayerSignaturePackageVerified: true,
      efilingCommissioned: true,
    });
    expect(ready.permitted).toBe(true);
    expect(ready.transmissionPermitted).toBe(true);
  });

  it('classifies notice SLA deadlines deterministically and enforces fresh consent on annual rollover', async () => {
    expect(
      evaluateNoticeSla({ noticeId: 'n1', dueDateIso: '2026-12-20T00:00:00Z', nowIso: '2026-12-05T00:00:00Z' }).status
    ).toBe('ON_TRACK');
    expect(
      evaluateNoticeSla({ noticeId: 'n2', dueDateIso: '2026-12-08T00:00:00Z', nowIso: '2026-12-05T00:00:00Z' }).status
    ).toBe('DUE_SOON');
    expect(
      evaluateNoticeSla({ noticeId: 'n3', dueDateIso: '2026-12-03T00:00:00Z', nowIso: '2026-12-05T00:00:00Z' }).status
    ).toBe('OVERDUE');
    expect(
      evaluateNoticeSla({ noticeId: 'n4', dueDateIso: '2026-11-25T00:00:00Z', nowIso: '2026-12-05T00:00:00Z' }).status
    ).toBe('ESCALATED');

    const mockRepo = {
      listOwnTaxYears: vi.fn(async () => [{ taxYear: 2025, revision: 1, activeStage: 18 }]),
      createTaxYear: vi.fn(async (_s: any, _c: string, engagementId: string, taxYear: number) => ({
        engagementId,
        taxYear,
        revision: 1,
        activeStage: 1,
      })),
    } as unknown as DurableEngagementRepository;

    const scope = { tenantId: 'tenantA', actorId: 'uid-1', actorRole: 'client' } as any;
    await expect(
      executeControlledAnnualRollover(mockRepo, {
        scope,
        clientId: 'cl-1',
        engagementId: 'eng-1',
        priorTaxYear: 2025,
        targetTaxYear: 2026,
        freshConsentConfirmed: false,
        priorFactsExplicitlyReviewed: true,
      })
    ).rejects.toThrow('FRESH_ANNUAL_CONSENT_REQUIRED');

    const rolled = await executeControlledAnnualRollover(mockRepo, {
      scope,
      clientId: 'cl-1',
      engagementId: 'eng-1',
      priorTaxYear: 2025,
      targetTaxYear: 2026,
      freshConsentConfirmed: true,
      priorFactsExplicitlyReviewed: true,
    });
    expect(rolled.taxYear).toBe(2026);
    expect(rolled.priorConsentPromoted).toBe(false);
    expect(AI_WORKFORCE_GOVERNANCE_POSTURE.priorityOperationalAgents).toEqual(['A00', 'A10', 'A34']);
    expect(AI_WORKFORCE_GOVERNANCE_POSTURE.reservedAgents).toEqual(['A39']);
    expect(AI_WORKFORCE_GOVERNANCE_POSTURE.materialActionsPermitted).toBe(false);
  });
});

describe('Master Development 18.0 — Phase 15: Honest Multi-Dimensional Traceability Percentages', () => {
  it('records separate, uninflated percentages across all 8 required enterprise dimensions', () => {
    const matrix = JSON.parse(
      fs.readFileSync(path.join(process.cwd(), 'docs/taxguard-master-traceability.json'), 'utf8')
    );
    const dims = matrix.development_dimensions;
    expect(dims).toBeDefined();
    expect(dims.source_implementation.denominator).toBe(230);
    expect(dims.permanent_database_implementation.denominator).toBeGreaterThanOrEqual(128);
    expect(dims.api_integration.percent).toBeLessThan(50);
    expect(dims.frontend_integration.denominator).toBeGreaterThan(0);
    expect(dims.automated_validation.denominator).toBe(230);
    expect(dims.browser_acceptance.percent).toBe(0);
    expect(dims.production_commissioning.percent).toBe(0);
    expect(dims.professional_and_regulatory_acceptance.percent).toBe(0);
  });
});
