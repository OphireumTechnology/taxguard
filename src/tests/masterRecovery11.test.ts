/**
 * TaxGuard Master Recovery 11.0 — Regression Verification Suite
 *
 * Covers:
 * 1. Phase 18: Production readiness fail-closed verification for all 9 registration/identity tables
 *    and 4 canonical registration/session RPC functions (preventing false HTTP 200 readiness).
 * 2. Phase 06: Administrator-controlled existing account reconciliation (read-only preview,
 *    conflict refusal, idempotent repair, non-PII response, cross-tenant refusal, RBAC enforcement).
 * 3. Sections 4 & 8: Static safety invariants of the targeted non-destructive production SQL
 *    defect repair package, rollback script, and post-repair verification SQL.
 */

import fs from 'fs';
import http from 'http';
import path from 'path';
import express from 'express';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ProviderReadinessRegistry } from '../server/taxguard/providerReadiness.service';
import { createHealthRouter, createReadinessHandler } from '../server/observability/health';
import {
  authRouter,
  setAccountReconciliationClientForTest,
} from '../server/routes/auth.routes';
import { createSession, revokeSession } from '../server/auth';
import { db } from '../server/db';

async function withServer<T>(
  app: express.Express,
  fn: (baseUrl: string) => Promise<T>
): Promise<T> {
  const server = http.createServer(app);
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  const addr = server.address();
  const port = typeof addr === 'object' && addr ? addr.port : 0;
  try {
    return await fn(`http://127.0.0.1:${port}`);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}

const REPO_ROOT = path.resolve(__dirname, '../..');
const REPAIR_SQL_PATH = path.join(
  REPO_ROOT,
  'docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql'
);
const ROLLBACK_SQL_PATH = path.join(
  REPO_ROOT,
  'docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.rollback.sql'
);
const VERIFY_SQL_PATH = path.join(
  REPO_ROOT,
  'docs/recovery/sql/taxguard_master_recovery_11_production_verification.sql'
);

const ALL_9_PRODUCTION_DEFECT_OBJECTS = {
  permissionDeniedTables: ['taxguard_client_id_sequence', 'taxguard_users'],
  missingTables: [
    'taxguard_registration_provisions',
    'taxguard_identity_verifications',
    'taxguard_onboarding_dossiers',
  ],
  missingFunctions: [
    'taxguard_provision_client_identity',
    'taxguard_register_client_with_onboarding',
    'taxguard_create_session',
    'taxguard_revoke_session',
  ],
};

function makeFakeSupabaseProbeClient(opts?: {
  deniedTables?: string[];
  missingTables?: string[];
  missingRpcs?: string[];
  deniedRpcs?: string[];
}) {
  const deniedTables = new Set(opts?.deniedTables ?? []);
  const missingTables = new Set(opts?.missingTables ?? []);
  const missingRpcs = new Set(opts?.missingRpcs ?? []);
  const deniedRpcs = new Set(opts?.deniedRpcs ?? []);

  return {
    from(table: string) {
      return {
        select(_cols: string, _cfg: { head: boolean }) {
          if (deniedTables.has(table)) {
            return Promise.resolve({
              error: { code: '42501', message: `permission denied for table ${table}` },
            });
          }
          if (missingTables.has(table)) {
            return Promise.resolve({
              error: {
                code: 'PGRST205',
                message: `Could not find the table 'public.${table}' in the schema cache`,
              },
            });
          }
          return Promise.resolve({ error: null });
        },
      };
    },
    rpc(fn: string, _args: Record<string, unknown>) {
      if (missingRpcs.has(fn)) {
        return Promise.resolve({
          data: null,
          error: {
            code: 'PGRST202',
            message: `Could not find the function public.${fn} in the schema cache`,
          },
        });
      }
      if (deniedRpcs.has(fn)) {
        return Promise.resolve({
          data: null,
          error: { code: '42501', message: `permission denied for function ${fn}` },
        });
      }
      const expectedMsg =
        fn === 'taxguard_create_session' || fn === 'taxguard_revoke_session'
          ? 'SESSION_INPUT_INVALID'
          : 'CLIENT_IDENTITY_INPUT_INVALID';
      return Promise.resolve({
        data: null,
        error: { code: 'P0001', message: expectedMsg },
      });
    },
  };
}

function makeInMemoryReconciliationClient(seed: {
  identities: any[];
  members: any[];
  clients: any[];
  users: any[];
  provisions: any[];
  dossiers: any[];
}) {
  const tables: Record<string, any[]> = {
    taxguard_identities: [...seed.identities],
    taxguard_members: [...seed.members],
    taxguard_clients: [...seed.clients],
    taxguard_users: [...seed.users],
    taxguard_registration_provisions: [...seed.provisions],
    taxguard_onboarding_dossiers: [...seed.dossiers],
    taxguard_audit_log: [],
  };
  let seq = 5;

  return {
    tables,
    from(table: string) {
      return {
        select(_cols: string) {
          const filters: Array<(r: any) => boolean> = [];
          let orderByCol: string | null = null;
          let orderAsc = true;
          const runFilter = () => {
            const rows = (tables[table] ?? []).filter((r) => filters.every((f) => f(r)));
            if (orderByCol) {
              const col = orderByCol;
              rows.sort((a, b) => {
                const av = String(a?.[col] ?? '');
                const bv = String(b?.[col] ?? '');
                return orderAsc ? av.localeCompare(bv) : bv.localeCompare(av);
              });
            }
            return rows;
          };
          const chain: any = {
            eq(col: string, val: any) {
              filters.push((r) => r[col] === val);
              return chain;
            },
            in(col: string, vals: any[]) {
              const set = new Set(vals);
              filters.push((r) => set.has(r[col]));
              return chain;
            },
            order(col: string, opts?: { ascending?: boolean }) {
              orderByCol = col;
              orderAsc = opts?.ascending !== false;
              return chain;
            },
            range(from: number, to: number) {
              const rows = runFilter().slice(from, to + 1);
              return Promise.resolve({ data: rows, error: null });
            },
            limit(n: number) {
              const rows = runFilter().slice(0, n);
              return Promise.resolve({ data: rows, error: null });
            },
            then(resolve: any, reject: any) {
              return Promise.resolve({ data: runFilter(), error: null }).then(resolve, reject);
            },
          };
          return chain;
        },
        upsert(row: any, _opts?: any) {
          const list = tables[table] ?? [];
          if (table === 'taxguard_users' && list.some((r) => r.id === row.id)) {
            return Promise.resolve({ error: null });
          }
          if (table === 'taxguard_registration_provisions' && list.some((r) => r.user_id === row.user_id)) {
            return Promise.resolve({ error: null });
          }
          if (
            table === 'taxguard_onboarding_dossiers' &&
            list.some((r) => r.tenant_id === row.tenant_id && r.client_id === row.client_id)
          ) {
            return Promise.resolve({ error: null });
          }
          list.push(row);
          return Promise.resolve({ error: null });
        },
        insert(row: any) {
          tables[table]?.push(row);
          return Promise.resolve({ error: null });
        },
      };
    },
    rpc(name: string, args: any) {
      if (name === 'taxguard_register_client_with_onboarding') {
        seq += 1;
        const clientId = String(seq).padStart(3, '0');
        tables.taxguard_identities.push({
          uid: args.p_uid,
          tenant_id: args.p_tenant,
          user_data: {
            id: args.p_uid,
            tenantId: args.p_tenant,
            email: args.p_email,
            name: args.p_name,
            role: 'client',
            status: 'active',
            clientId,
            onboardingStatus: 'NOT_STARTED',
          },
        });
        tables.taxguard_members.push({
          tenant_id: args.p_tenant,
          uid: args.p_uid,
          role: 'client',
          status: 'active',
          client_id: clientId,
        });
        tables.taxguard_clients.push({
          tenant_id: args.p_tenant,
          client_id: clientId,
          owner_uid: args.p_uid,
          name: args.p_name,
          email: args.p_email,
          status: 'active',
        });
        return Promise.resolve({ data: { clientId, resumed: false }, error: null });
      }
      return Promise.resolve({ data: null, error: { code: 'PGRST202', message: 'not found' } });
    },
  };
}

describe('Master Recovery 11.0 — Phase 18 Production Readiness Fail-Closed Verification', () => {
  afterEach(() => {
    ProviderReadinessRegistry.setTestingOverrides(undefined);
    vi.unstubAllEnvs();
  });

  it('refuses DATABASE_READY when the exact 9 confirmed production P0 defects exist', async () => {
    const client = makeFakeSupabaseProbeClient({
      deniedTables: ALL_9_PRODUCTION_DEFECT_OBJECTS.permissionDeniedTables,
      missingTables: ALL_9_PRODUCTION_DEFECT_OBJECTS.missingTables,
      missingRpcs: ALL_9_PRODUCTION_DEFECT_OBJECTS.missingFunctions,
    });

    const result = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(client);
    expect(result.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
    expect(result.verifiedTablesCount).toBe(6);
    expect(result.registrationTablesVerified).toBe(4);
    expect(result.totalRegistrationTables).toBe(9);
    expect(result.registrationFunctionsVerified).toBe(0);
    expect(result.totalRegistrationFunctions).toBe(4);
    expect(result.registrationSchemaReady).toBe(false);
    // Must never leak raw table names or SQL in readiness output
    expect(result.description).not.toContain('taxguard_');
  });

  it.each(ALL_9_PRODUCTION_DEFECT_OBJECTS.permissionDeniedTables)(
    'fails closed when %s lacks service_role permission (42501)',
    async (table) => {
      const client = makeFakeSupabaseProbeClient({ deniedTables: [table] });
      const result = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(client);
      expect(result.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
      expect(result.registrationSchemaReady).toBe(false);
    }
  );

  it.each(ALL_9_PRODUCTION_DEFECT_OBJECTS.missingTables)(
    'fails closed when %s is missing from schema cache (PGRST205)',
    async (table) => {
      const client = makeFakeSupabaseProbeClient({ missingTables: [table] });
      const result = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(client);
      expect(result.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
      expect(result.registrationSchemaReady).toBe(false);
    }
  );

  it.each(ALL_9_PRODUCTION_DEFECT_OBJECTS.missingFunctions)(
    'fails closed when canonical RPC %s is missing (PGRST202)',
    async (fn) => {
      const client = makeFakeSupabaseProbeClient({ missingRpcs: [fn] });
      const result = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(client);
      expect(result.state).toBe('DATABASE_SCHEMA_INCOMPLETE');
      expect(result.registrationFunctionsVerified).toBe(3);
      expect(result.registrationSchemaReady).toBe(false);
    }
  );

  it('returns DATABASE_READY only when all 6 core tables, 9 registration tables, and 4 RPCs verify cleanly', async () => {
    const client = makeFakeSupabaseProbeClient();
    const result = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(client);
    expect(result.state).toBe('DATABASE_READY');
    expect(result.verifiedTablesCount).toBe(6);
    expect(result.registrationTablesVerified).toBe(9);
    expect(result.registrationFunctionsVerified).toBe(4);
    expect(result.registrationSchemaReady).toBe(true);
  });

  it('/api/ready returns HTTP 503 not_ready when registration tables or functions are missing', async () => {
    const brokenClient = makeFakeSupabaseProbeClient({
      missingTables: ['taxguard_registration_provisions'],
      missingRpcs: ['taxguard_provision_client_identity'],
    });
    const app = express();
    const probes = () => ({
      async database() {
        const r = await ProviderReadinessRegistry.checkDatabaseSchemaReadiness(brokenClient);
        return { state: r.state === 'DATABASE_UNAVAILABLE' ? ('UNAVAILABLE' as const) : ('OK' as const), schema: r.state };
      },
      identity: () => 'OK' as const,
      storage: () => 'OK' as const,
      scanner: async () => ({ state: 'DISABLED' }),
      ai: () => ({ state: 'NOT_CONFIGURED' as const, materialActions: 'BLOCKED' as const, providerCommissioned: false as const }),
      securityEvents: () => ({ mode: 'DURABLE' as const, queued: 0, dropped: 0 }),
      environment: () => ({ nodeEnv: 'production' as const, deployment: 'production', durableStore: true }),
    });
    app.get('/api/ready', createReadinessHandler(probes));
    app.use('/api/health', createHealthRouter({ probes, authenticate: (_req, _res, next) => next() }));

    await withServer(app, async (base) => {
      const readyRes = await fetch(`${base}/api/ready`);
      expect(readyRes.status).toBe(503);
      expect(await readyRes.json()).toEqual({ status: 'not_ready' });

      const healthReadyRes = await fetch(`${base}/api/health/ready`);
      expect(healthReadyRes.status).toBe(503);
      expect(await healthReadyRes.json()).toEqual({ status: 'not_ready' });
    });
  });
});

describe('Master Recovery 11.0 — Phase 06 Administrator Account Reconciliation', () => {
  const createdTokens: string[] = [];

  afterEach(() => {
    setAccountReconciliationClientForTest(null);
    vi.unstubAllEnvs();
    for (const token of createdTokens.splice(0)) {
      revokeSession(token);
    }
    db.users.delete('mr11-admin');
    db.users.delete('mr11-client');
  });

  function buildAppWithTokens() {
    vi.stubEnv('NODE_ENV', 'test');
    db.users.set('mr11-admin', {
      id: 'mr11-admin',
      tenantId: 'tenantA',
      email: 'admin-mr11@destriataxservices.com',
      name: 'Master Recovery Admin',
      role: 'super_administrator',
      status: 'active',
      isVerified: true,
      mfaEnabled: true,
      createdAt: new Date().toISOString(),
    });
    db.users.set('mr11-client', {
      id: 'mr11-client',
      tenantId: 'tenantA',
      email: 'client-mr11@example.test',
      name: 'Client User',
      role: 'client',
      status: 'active',
      clientId: '001',
      isVerified: true,
      createdAt: new Date().toISOString(),
    });
    const adminToken = createSession('mr11-admin', 'super_administrator', true);
    const clientToken = createSession('mr11-client', 'client', false);
    createdTokens.push(adminToken, clientToken);

    const app = express();
    app.use(express.json());
    app.use('/api/auth', authRouter);
    return { app, adminToken, clientToken };
  }

  it('denies non-administrator roles and cross-tenant reconciliation requests', async () => {
    const { app, adminToken, clientToken } = buildAppWithTokens();
    setAccountReconciliationClientForTest(
      makeInMemoryReconciliationClient({
        identities: [],
        members: [],
        clients: [],
        users: [],
        provisions: [],
        dossiers: [],
      })
    );

    await withServer(app, async (base) => {
      const clientAttempt = await fetch(`${base}/api/auth/admin/reconcile-accounts/preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${clientToken}`,
        },
        body: JSON.stringify({}),
      });
      expect(clientAttempt.status).toBe(403);

      const crossTenantAttempt = await fetch(`${base}/api/auth/admin/reconcile-accounts/preview`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${adminToken}`,
        },
        body: JSON.stringify({ tenantId: 'tenantB' }),
      });
      expect(crossTenantAttempt.status).toBe(403);
      const crossBody = await crossTenantAttempt.json();
      expect(crossBody.code).toBe('TENANT_SCOPE_DENIED');
    });
  });

  it('previews conflicts and repairable accounts without mutating data or leaking PII, then executes idempotently', async () => {
    const { app, adminToken } = buildAppWithTokens();
    const fakeDb = makeInMemoryReconciliationClient({
      identities: [
        // 1. Repairable client (valid triple, missing taxguard_users / provisions / dossiers)
        {
          uid: 'uid-repairable-001',
          tenant_id: 'tenantA',
          user_data: {
            id: 'uid-repairable-001',
            tenantId: 'tenantA',
            email: 'repairable.client@example.test',
            name: 'Repairable Client',
            role: 'client',
            status: 'active',
            clientId: '004',
            onboardingStatus: 'NOT_STARTED',
          },
        },
        // 2. Conflicting client (clientId mismatch between identity and client row)
        {
          uid: 'uid-conflict-002',
          tenant_id: 'tenantA',
          user_data: {
            id: 'uid-conflict-002',
            tenantId: 'tenantA',
            email: 'conflict.client@example.test',
            name: 'Conflict Client',
            role: 'client',
            status: 'active',
            clientId: '005',
            onboardingStatus: 'NOT_STARTED',
          },
        },
      ],
      members: [
        { tenant_id: 'tenantA', uid: 'uid-repairable-001', role: 'client', status: 'active', client_id: '004' },
        { tenant_id: 'tenantA', uid: 'uid-conflict-002', role: 'client', status: 'active', client_id: '005' },
      ],
      clients: [
        {
          tenant_id: 'tenantA',
          client_id: '004',
          owner_uid: 'uid-repairable-001',
          name: 'Repairable Client',
          email: 'repairable.client@example.test',
          status: 'active',
        },
        {
          tenant_id: 'tenantA',
          client_id: '999',
          owner_uid: 'uid-conflict-002',
          name: 'Conflict Client',
          email: 'conflict.client@example.test',
          status: 'active',
        },
      ],
      users: [],
      provisions: [],
      dossiers: [],
    });

    setAccountReconciliationClientForTest(fakeDb);

    await withServer(app, async (base) => {
      const postJson = (urlPath: string, body: unknown) =>
        fetch(`${base}${urlPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${adminToken}`,
          },
          body: JSON.stringify(body),
        });

      // 1. Read-only preview
      const previewRes = await postJson('/api/auth/admin/reconcile-accounts/preview', {
        unprovisionedVerifiedAccounts: [
          {
            uid: 'uid-unprov-003',
            email: 'new.verified@example.test',
            name: 'Verified Client',
            emailVerified: true,
          },
        ],
      });
      const previewBody = await previewRes.json();

      expect(previewRes.status).toBe(200);
      expect(previewBody.mode).toBe('PREVIEW');
      expect(previewBody.inspectedCount).toBe(3);
      expect(previewBody.repairableCount).toBe(2);
      expect(previewBody.conflictCount).toBe(1);
      expect(previewBody.repairedCount).toBe(0);
      // Strict non-PII response check
      const rawPreview = JSON.stringify(previewBody);
      expect(rawPreview).not.toContain('repairable.client@example.test');
      expect(rawPreview).not.toContain('conflict.client@example.test');
      expect(rawPreview).not.toContain('new.verified@example.test');
      // Preview must not have mutated any user/provision/dossier tables
      expect(fakeDb.tables.taxguard_users).toHaveLength(0);
      expect(fakeDb.tables.taxguard_registration_provisions).toHaveLength(0);
      expect(fakeDb.tables.taxguard_onboarding_dossiers).toHaveLength(0);

      // 2. Execution without confirmExecution fails closed
      const unconfirmed = await postJson('/api/auth/admin/reconcile-accounts/execute', {
        reason: 'Commissioning repair after schema upgrade',
      });
      expect(unconfirmed.status).toBe(400);
      expect((await unconfirmed.json()).code).toBe('RECONCILIATION_CONFIRMATION_REQUIRED');

      // 3. Confirmed execution repairs non-conflicting records and skips conflicts
      const execRes = await postJson('/api/auth/admin/reconcile-accounts/execute', {
        confirmExecution: true,
        reason: 'Master Recovery 11.0 post-migration account reconciliation',
        unprovisionedVerifiedAccounts: [
          {
            uid: 'uid-unprov-003',
            email: 'new.verified@example.test',
            name: 'Verified Client',
            emailVerified: true,
          },
        ],
      });
      const execBody = await execRes.json();

      expect(execRes.status).toBe(200);
      expect(execBody.mode).toBe('EXECUTE');
      expect(execBody.repairedCount).toBe(2);
      expect(execBody.conflictCount).toBe(1);

      // Existing clientId '004' strictly preserved; new client allocated sequentially '006'
      const repairedItem = execBody.items.find((i: any) => i.uid === 'uid-repairable-001');
      expect(repairedItem).toMatchObject({ clientId: '004', actionTaken: 'REPAIRED_ARTIFACTS' });
      const provisionedItem = execBody.items.find((i: any) => i.uid === 'uid-unprov-003');
      expect(provisionedItem).toMatchObject({ clientId: '006', actionTaken: 'PROVISIONED_CLIENT' });
      const conflictItem = execBody.items.find((i: any) => i.uid === 'uid-conflict-002');
      expect(conflictItem).toMatchObject({
        classification: 'CONFLICT_MANUAL_REVIEW_REQUIRED',
        actionTaken: 'SKIPPED_CONFLICT',
      });

      // 4. Repeat execution is strictly idempotent (zero additional writes, zero duplicate rows)
      const repeatRes = await postJson('/api/auth/admin/reconcile-accounts/execute', {
        confirmExecution: true,
        reason: 'Idempotent repeat verification after reconciliation',
      });
      const repeatBody = await repeatRes.json();
      expect(repeatRes.status).toBe(200);
      expect(repeatBody.repairedCount).toBe(0);
      expect(repeatBody.consistentCount).toBe(2);
      expect(repeatBody.conflictCount).toBe(1);
      expect(fakeDb.tables.taxguard_registration_provisions).toHaveLength(2);
      expect(fakeDb.tables.taxguard_onboarding_dossiers).toHaveLength(2);
      expect(fakeDb.tables.taxguard_audit_log.length).toBeGreaterThanOrEqual(3);
    });
  });
});

describe('Master Recovery 11.0 — Production Defect Repair SQL Safety Invariants', () => {
  it('repair SQL is strictly non-destructive, idempotent, least-privilege, and preserves client ID sequence', () => {
    const repairSql = fs.readFileSync(REPAIR_SQL_PATH, 'utf8');
    const rollbackSql = fs.readFileSync(ROLLBACK_SQL_PATH, 'utf8');
    const verifySql = fs.readFileSync(VERIFY_SQL_PATH, 'utf8');

    const stripComments = (sql: string) =>
      sql
        .split('\n')
        .filter((line) => !line.trim().startsWith('--'))
        .join('\n');

    const repairCode = stripComments(repairSql);
    const rollbackCode = stripComments(rollbackSql);

    // Non-destructive guardrails
    expect(repairCode).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(repairCode).not.toMatch(/\bTRUNCATE\b/i);
    expect(repairCode).not.toMatch(/\bDELETE\s+FROM\b/i);
    expect(rollbackCode).not.toMatch(/\bDROP\s+TABLE\b/i);
    expect(rollbackCode).not.toMatch(/\bTRUNCATE\b/i);
    expect(rollbackCode).not.toMatch(/\bDELETE\s+FROM\b/i);

    // Zero DELETE grants to service_role
    expect(repairCode).not.toMatch(/GRANT\s+[^;]*\bDELETE\b[^;]*TO\s+service_role/i);

    // All 9 confirmed P0 defect targets explicitly addressed
    for (const target of [
      'taxguard_client_id_sequence',
      'taxguard_users',
      'taxguard_registration_provisions',
      'taxguard_identity_verifications',
      'taxguard_onboarding_dossiers',
      'taxguard_provision_client_identity',
      'taxguard_register_client_with_onboarding',
      'taxguard_create_session',
      'taxguard_revoke_session',
    ]) {
      expect(repairSql).toContain(target);
      expect(verifySql).toContain(target);
    }

    // All SECURITY DEFINER functions pin search_path
    const secDefCount = (repairCode.match(/SECURITY DEFINER/g) ?? []).length;
    const pinnedCount = (repairCode.match(/SET search_path = pg_catalog, public, pg_temp/g) ?? []).length;
    expect(secDefCount).toBe(5);
    expect(pinnedCount).toBe(5);

    // Monotonic client ID sequence sync guard (only moves forward)
    expect(repairSql).toContain('m.high_water > s.current_sequence');
  });
});
