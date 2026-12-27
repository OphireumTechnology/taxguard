import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PGlite } from '@electric-sql/pglite';
import {
  attachInternalFailureContext,
  classifyRegistrationFailure,
  classifyRegistrationFailureCategory,
  type RegistrationFailureCategory,
} from '../server/registrationLifecycle';
import { AuthorityError } from '../server/taxguard/authority.repository';
import { sanitizeAuthErrorMessage } from '../supabase/auth';
import { ProviderReadinessRegistry } from '../server/taxguard/providerReadiness.service';
import { diagnostics, isReady, type HealthProbes } from '../server/observability/health';

const REPO_ROOT = process.cwd();

describe('Master Recovery 20.0 — 14-Category Registration Error Classifier', () => {
  it('maps every required registration failure condition to all 14 canonical Section 07 categories without leaking internals', () => {
    const directCategoryCases: Array<{
      label: string;
      input: Parameters<typeof classifyRegistrationFailureCategory>[0];
      expected: RegistrationFailureCategory;
    }> = [
      { label: 'validation failed', input: { authorityCode: 'CLIENT_IDENTITY_INPUT_INVALID' }, expected: 'VALIDATION_FAILED' },
      { label: 'auth provider unavailable', input: { providerErrorCode: 'AUTH_PROVIDER_UNAVAILABLE' }, expected: 'AUTH_PROVIDER_UNAVAILABLE' },
      { label: 'auth configuration invalid', input: { providerErrorCode: 'SIGNUP_DISABLED' }, expected: 'AUTH_CONFIGURATION_INVALID' },
      { label: 'auth rate limited', input: { providerErrorCode: 'OVER_EMAIL_SEND_RATE_LIMIT', httpStatus: 429 }, expected: 'AUTH_RATE_LIMITED' },
      { label: 'email delivery unavailable', input: { providerErrorCode: 'EMAIL_DELIVERY_UNAVAILABLE' }, expected: 'EMAIL_DELIVERY_UNAVAILABLE' },
      { label: 'email confirmation pending', input: { providerErrorCode: 'EMAIL_NOT_CONFIRMED' }, expected: 'EMAIL_CONFIRMATION_PENDING' },
      { label: 'identity store unavailable (SQLSTATE 42501)', input: { sqlState: '42501', authorityCode: 'IDENTITY_STORE_UNAVAILABLE' }, expected: 'IDENTITY_STORE_UNAVAILABLE' },
      { label: 'identity provisioning failed', input: { authorityCode: 'CLIENT_IDENTITY_CONFLICT', stage: 'IDENTITY_PROVISIONING' }, expected: 'IDENTITY_PROVISIONING_FAILED' },
      { label: 'tenant configuration invalid', input: { authorityCode: 'PRODUCTION_TENANT_REQUIRED' }, expected: 'TENANT_CONFIGURATION_INVALID' },
      { label: 'client provisioning failed (corrupt counter)', input: { authorityCode: 'CLIENT_COUNTER_CORRUPT' }, expected: 'CLIENT_PROVISIONING_FAILED' },
      { label: 'session establishment failed', input: { authorityCode: 'SESSION_STORE_UNAVAILABLE', stage: 'SESSION_CREATION' }, expected: 'SESSION_ESTABLISHMENT_FAILED' },
      { label: 'database schema incomplete (SQLSTATE 42883)', input: { sqlState: '42883' }, expected: 'DATABASE_SCHEMA_INCOMPLETE' },
      { label: 'registration temporarily unavailable', input: { httpStatus: 503 }, expected: 'REGISTRATION_TEMPORARILY_UNAVAILABLE' },
      { label: 'unexpected registration error', input: { stage: 'VALIDATION' }, expected: 'UNEXPECTED_REGISTRATION_ERROR' },
    ];

    const seen = new Set<RegistrationFailureCategory>();
    for (const c of directCategoryCases) {
      const cat = classifyRegistrationFailureCategory(c.input);
      expect(cat, c.label).toBe(c.expected);
      seen.add(cat);
    }
    expect(seen.size).toBe(14);
  });

  it('classifies SQLSTATE 42501 and 42883 AuthorityErrors cleanly with zero raw SQL or table leakage', () => {
    const permErr = attachInternalFailureContext(
      new AuthorityError('IDENTITY_STORE_UNAVAILABLE', 503),
      { sqlState: '42501', failedDbOperation: 'taxguard_tenants.select' }
    );
    const classifiedPerm = classifyRegistrationFailure(permErr, 'IDENTITY_PROVISIONING');
    expect(classifiedPerm.category).toBe('IDENTITY_STORE_UNAVAILABLE');
    expect(classifiedPerm.httpStatus).toBe(503);
    expect(classifiedPerm.sqlState).toBe('42501');
    expect(classifiedPerm.retryEligible).toBe(true);
    expect(classifiedPerm.publicMessage).not.toMatch(/taxguard_|42501|service_role|SELECT/i);

    const missingRpcErr = attachInternalFailureContext(
      new AuthorityError('IDENTITY_STORE_UNAVAILABLE', 503),
      { sqlState: '42883', failedDbOperation: 'rpc.taxguard_register_client_with_onboarding' }
    );
    const classifiedRpc = classifyRegistrationFailure(missingRpcErr, 'IDENTITY_PROVISIONING');
    expect(classifiedRpc.category).toBe('DATABASE_SCHEMA_INCOMPLETE');
    expect(classifiedRpc.httpStatus).toBe(503);
    expect(classifiedRpc.sqlState).toBe('42883');
    expect(classifiedRpc.publicMessage).not.toMatch(/taxguard_|42883|function/i);
  });

  it('maps Supabase user_repeated_signup to a neutral anti-enumeration response', () => {
    const mapped = sanitizeAuthErrorMessage({
      code: 'user_repeated_signup',
      message: 'User already registered',
      status: 200,
    });
    expect(mapped.code).toBe('REGISTRATION_FAILED');
    expect(mapped.message.toLowerCase()).toContain('if you already have an account');
    expect(mapped.message.toLowerCase()).not.toContain('already registered');
  });
});

describe('Master Recovery 20.0 — Read-Only Catalog Schema Readiness Probe & Separated Health Diagnostics', () => {
  const buildHealthyProbeResponse = () => ({
    history: true,
    migrations: {},
    functions: {
      taxguard_provision_client_identity: { exists: true, serviceRoleExecute: true, clientExecute: false },
      taxguard_register_client_with_onboarding: { exists: true, serviceRoleExecute: true, clientExecute: false },
      taxguard_create_session: { exists: true, serviceRoleExecute: true, clientExecute: false },
      taxguard_revoke_session: { exists: true, serviceRoleExecute: true, clientExecute: false },
    },
    tables: {
      taxguard_tenants: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_cases: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_documents: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_durable_jobs: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_journal_entries: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_retention_policies: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_identities: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_members: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_clients: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_sessions: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_client_id_sequence: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_users: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_registration_provisions: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_identity_verifications: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
      taxguard_onboarding_dossiers: { exists: true, rowLevelSecurity: true, serviceRoleSelect: true, clientAccess: false },
    },
  });

  it('reports DATABASE_READY when taxguard_schema_readiness confirms all core/registration tables, RLS, grants, zero clientAccess, and all 4 RPCs', async () => {
    const fakeClient = {
      rpc: async (name: string) => {
        if (name === 'taxguard_schema_readiness') {
          return { data: buildHealthyProbeResponse(), error: null };
        }
        return { data: null, error: { message: 'unexpected rpc' } };
      },
      from: () => ({ select: async () => ({ data: [], error: null }) }),
    };

    const readiness = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(fakeClient);
    expect(readiness.state).toBe('DATABASE_READY');
    expect(readiness.registrationSchemaReady).toBe(true);
    expect(readiness.registrationFunctionsVerified).toBe(4);
    expect(readiness.totalRegistrationFunctions).toBe(4);
  });

  it('fails closed when a required RPC is missing or clientAccess is exposed in taxguard_schema_readiness', async () => {
    const broken = buildHealthyProbeResponse();
    broken.functions.taxguard_create_session.exists = false;
    broken.tables.taxguard_identities.clientAccess = true;

    const fakeClient = {
      rpc: async () => ({ data: broken, error: null }),
      from: () => ({ select: async () => ({ data: [], error: null }) }),
    };

    const readiness = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(fakeClient);
    expect(readiness.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
    expect(readiness.registrationSchemaReady).toBe(false);
    expect(readiness.registrationFunctionsVerified).toBe(3);
    expect(readiness.registrationTablesVerified).toBe(8);
  });

  const probeWith = (payload: ReturnType<typeof buildHealthyProbeResponse>) => ({
    rpc: async () => ({ data: payload, error: null }),
    from: () => ({ select: async () => ({ data: [], error: null }) }),
  });

  it('MR32: accepts RPC-only core tables without a direct service_role SELECT (least-privilege grants)', async () => {
    const leastPrivilege = buildHealthyProbeResponse();
    for (const t of ['taxguard_durable_jobs', 'taxguard_journal_entries', 'taxguard_retention_policies'] as const) {
      leastPrivilege.tables[t].serviceRoleSelect = false;
    }
    const readiness = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(probeWith(leastPrivilege));
    expect(readiness.state).toBe('DATABASE_READY');
    expect(readiness.verifiedTablesCount).toBe(6);
  });

  it('MR32: still requires a direct service_role SELECT on core tables the backend reads', async () => {
    const broken = buildHealthyProbeResponse();
    broken.tables.taxguard_tenants.serviceRoleSelect = false;
    const readiness = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(probeWith(broken));
    expect(readiness.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
    expect(readiness.verifiedTablesCount).toBe(5);
  });

  it('MR32: an RPC-only core table that is missing, lacks RLS or grants clients access still fails closed', async () => {
    for (const mutate of [
      (p: ReturnType<typeof buildHealthyProbeResponse>) => { p.tables.taxguard_durable_jobs.exists = false; },
      (p: ReturnType<typeof buildHealthyProbeResponse>) => { p.tables.taxguard_journal_entries.rowLevelSecurity = false; },
      (p: ReturnType<typeof buildHealthyProbeResponse>) => { p.tables.taxguard_retention_policies.clientAccess = true; },
    ]) {
      const broken = buildHealthyProbeResponse();
      mutate(broken);
      const readiness = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(probeWith(broken));
      expect(readiness.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
      expect(readiness.verifiedTablesCount).toBe(5);
    }
  });

  it('exposes Section 19 separated readinessBreakdown on admin diagnostics while keeping isReady fail-closed', async () => {
    const healthyProbes: HealthProbes = {
      database: async () => ({
        state: 'OK',
        schema: 'DATABASE_READY',
        registrationSchemaReady: true,
        registrationTablesVerified: 9,
        totalRegistrationTables: 9,
        registrationFunctionsVerified: 4,
        totalRegistrationFunctions: 4,
      }),
      identity: () => 'OK',
      storage: () => 'OK',
      scanner: async () => ({ state: 'SCANNER_PROVIDER_NOT_COMMISSIONED' }),
      ai: () => ({ state: 'NOT_CONFIGURED', materialActions: 'BLOCKED', providerCommissioned: false }),
      securityEvents: () => ({ mode: 'DURABLE' }),
      environment: () => ({ nodeEnv: 'production', deployment: 'production', durableStore: true }),
    };

    expect(await isReady(healthyProbes)).toBe(true);
    const diag = await diagnostics(healthyProbes);
    expect(diag.readinessBreakdown).toMatchObject({
      process_health: 'OK',
      database_connectivity: 'OK',
      database_schema_readiness: 'DATABASE_READY',
      registration_readiness: 'READY',
      session_readiness: 'READY',
      production_release_status: 'DURABLE_STORE_ACTIVE',
    });

    const uncommissionedProbes: HealthProbes = {
      ...healthyProbes,
      database: async () => ({
        state: 'OK',
        schema: 'DATABASE_SCHEMA_INCOMPLETE',
        registrationSchemaReady: false,
        registrationTablesVerified: 5,
        totalRegistrationTables: 9,
        registrationFunctionsVerified: 0,
        totalRegistrationFunctions: 4,
      }),
    };
    expect(await isReady(uncommissionedProbes)).toBe(false);
    const brokenDiag = await diagnostics(uncommissionedProbes);
    expect(brokenDiag.readinessBreakdown.registration_readiness).toBe('NOT_READY');
    expect(brokenDiag.readinessBreakdown.session_readiness).toBe('NOT_READY');
  });
});

describe('Master Recovery 20.0 — Smallest Additive Production Registration SQL Package (Real PGlite)', () => {
  it('applies cleanly and idempotently on core schema, satisfies taxguard_schema_readiness, executes all 4 RPCs, and enforces transition guards', async () => {
    const db = new PGlite();
    await db.exec(`
      DO $$
      BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN CREATE ROLE anon NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
        IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN CREATE ROLE service_role NOLOGIN; END IF;
      END $$;
      CREATE SCHEMA IF NOT EXISTS auth;
      CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT NULL::uuid; $$;
      CREATE OR REPLACE FUNCTION auth.role() RETURNS text LANGUAGE sql STABLE AS $$ SELECT current_user::text; $$;
      CREATE OR REPLACE FUNCTION public.uuid_generate_v4() RETURNS uuid LANGUAGE sql AS $$ SELECT gen_random_uuid(); $$;
    `);

    const coreSql = readFileSync(
      path.join(REPO_ROOT, 'supabase/migrations/20260928000000_taxguard_core_schema.sql'),
      'utf8'
    ).replace(/CREATE EXTENSION IF NOT EXISTS\s+"?(?:uuid-ossp|pgcrypto)"?;/gi, '-- extension shimmed for PGlite');

    const pkgSql = readFileSync(
      path.join(REPO_ROOT, 'docs/recovery/sql/taxguard_master_recovery_20_registration_package.sql'),
      'utf8'
    );

    // 1. Apply core schema (mirrors live production baseline)
    await db.exec(coreSql);
    await db.exec(
      `INSERT INTO public.taxguard_tenants (id, name, status) VALUES ('destria-default', 'Destria Tax Services LLC', 'active') ON CONFLICT (id) DO NOTHING;`
    );

    // 2. Apply Master Recovery 20.0 smallest additive registration package
    await db.exec(pkgSql);

    // 3. Verify read-only catalog probe confirms all 5 RPCs and all 7 tables
    const probeRes = await db.query<{ probe: Record<string, any> }>(`
      SELECT public.taxguard_schema_readiness(
        ARRAY[
          'taxguard_provision_client_identity',
          'taxguard_register_client_with_onboarding',
          'taxguard_create_session',
          'taxguard_revoke_session',
          'taxguard_schema_readiness'
        ],
        ARRAY[
          'taxguard_tenants',
          'taxguard_identities',
          'taxguard_members',
          'taxguard_clients',
          'taxguard_client_id_sequence',
          'taxguard_sessions',
          'taxguard_registration_attempts'
        ],
        ARRAY[]::text[]
      ) AS probe;
    `);
    const probe = probeRes.rows[0].probe;
    for (const fn of [
      'taxguard_provision_client_identity',
      'taxguard_register_client_with_onboarding',
      'taxguard_create_session',
      'taxguard_revoke_session',
      'taxguard_schema_readiness',
    ]) {
      expect(probe.functions[fn], `RPC ${fn}`).toEqual({
        exists: true,
        serviceRoleExecute: true,
        clientExecute: false,
      });
    }
    for (const tbl of [
      'taxguard_tenants',
      'taxguard_identities',
      'taxguard_members',
      'taxguard_clients',
      'taxguard_client_id_sequence',
      'taxguard_sessions',
      'taxguard_registration_attempts',
    ]) {
      expect(probe.tables[tbl].exists, `table ${tbl} exists`).toBe(true);
      expect(probe.tables[tbl].rowLevelSecurity, `table ${tbl} RLS`).toBe(true);
      expect(probe.tables[tbl].serviceRoleSelect, `table ${tbl} sr select`).toBe(true);
      expect(probe.tables[tbl].clientAccess, `table ${tbl} clientAccess`).toBe(false);
    }

    // 4. Execute atomic registration + onboarding RPC
    const reg1 = await db.query<{ result: { clientId: string; resumed: boolean; user: { id: string; email: string } } }>(
      `SELECT public.taxguard_register_client_with_onboarding('destria-default', 'uid-client-001', 'client001@example.com', 'Jordan Mercer') AS result;`
    );
    expect(reg1.rows[0].result.clientId).toBe('001');
    expect(reg1.rows[0].result.resumed).toBe(false);

    // 5. Idempotent replay resumes same permanent clientId without incrementing counter
    const regReplay = await db.query<{ result: { clientId: string; resumed: boolean } }>(
      `SELECT public.taxguard_register_client_with_onboarding('destria-default', 'uid-client-001', 'client001@example.com', 'Jordan Mercer') AS result;`
    );
    expect(regReplay.rows[0].result.clientId).toBe('001');
    expect(regReplay.rows[0].result.resumed).toBe(true);

    // 6. Re-applying the entire SQL package is strictly idempotent and NEVER resets client ID sequence
    await db.exec(pkgSql);
    const seqAfterReapply = await db.query<{ current_sequence: string; last_issued_client_id: string }>(
      `SELECT current_sequence::text, last_issued_client_id FROM public.taxguard_client_id_sequence WHERE id = 'primary';`
    );
    expect(seqAfterReapply.rows[0].current_sequence).toBe('1');
    expect(seqAfterReapply.rows[0].last_issued_client_id).toBe('001');

    // 7. Create & revoke durable session via canonical RPCs
    const tokenHash = 'a'.repeat(64);
    const nowSec = Math.floor(Date.now() / 1000);
    const expiresMs = Date.now() + 3600_000;
    const sessCreate = await db.query<{ res: { created: boolean } }>(
      `SELECT public.taxguard_create_session('destria-default', 'uid-client-001', $1, $2, $3, 'aal1', 0) AS res;`,
      [tokenHash, nowSec, expiresMs]
    );
    expect(sessCreate.rows[0].res.created).toBe(true);

    const sessRevoke = await db.query<{ res: { revoked: boolean } }>(
      `SELECT public.taxguard_revoke_session('destria-default', $1) AS res;`,
      [tokenHash]
    );
    expect(sessRevoke.rows[0].res.revoked).toBe(true);

    // 8. Verify registration attempt transition guard & terminal immutability trigger
    await db.exec(`
      INSERT INTO public.taxguard_registration_attempts (correlation_id, tenant_id, state, stage)
      VALUES ('reg_test_corr_0001', 'destria-default', 'RECEIVED', 'VALIDATION');
      UPDATE public.taxguard_registration_attempts SET state = 'VALIDATED' WHERE correlation_id = 'reg_test_corr_0001';
      UPDATE public.taxguard_registration_attempts SET state = 'FAILED_TERMINAL' WHERE correlation_id = 'reg_test_corr_0001';
    `);
    await expect(
      db.exec(`UPDATE public.taxguard_registration_attempts SET state = 'COMPLETED' WHERE correlation_id = 'reg_test_corr_0001';`)
    ).rejects.toThrow(/REGISTRATION_ATTEMPT_TERMINAL_IMMUTABLE/);

    await db.close();
  }, 30000);
});
