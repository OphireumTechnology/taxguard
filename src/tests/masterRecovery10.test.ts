import { readFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import express from 'express';
import { PGlite } from '@electric-sql/pglite';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { executionOrder } from '../../scripts/migrations/migration-audit.mjs';
import {
  createLivenessHandler,
  createReadinessHandler,
  createVersionHandler,
  type HealthProbes,
} from '../server/observability/health';
import { createProductionApp } from '../server/productionApp';
import {
  evaluateSessionLock,
  formatRemainingCountdown,
  getSessionTimeoutPolicy,
} from '../utils/sessionInactivityPolicy';

const SECRET_SENTINELS = [
  'https://secret-project.supabase.co',
  'super-secret-service-role-key-999',
  'postgresql://admin:topsecret@db.internal:5432/taxguard',
];

describe('Master Recovery 10.0 — Identity store service_role grants & RLS hardening (PGlite)', () => {
  let pg: PGlite;

  beforeAll(async () => {
    pg = new PGlite();
    await pg.exec(`
      CREATE SCHEMA auth;
      CREATE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql AS $$ SELECT null::uuid $$;
      CREATE FUNCTION auth.jwt() RETURNS jsonb LANGUAGE sql AS $$ SELECT '{}'::jsonb $$;
      CREATE FUNCTION auth.role() RETURNS text LANGUAGE sql AS 'SELECT current_user::text';
      CREATE ROLE anon;
      CREATE ROLE authenticated;
      CREATE ROLE service_role;
    `);
    const order = executionOrder('.');
    for (const entry of order) {
      if (entry.kind === 'separate-proposal') continue;
      const sql = readFileSync(entry.file, 'utf8').replace(
        /CREATE\s+EXTENSION\s+IF\s+NOT\s+EXISTS\s+"[^"]+";/gi,
        ''
      );
      await pg.exec(sql);
    }
  }, 240_000);

  afterAll(async () => {
    await pg?.close();
  });

  it('grants individually audited least-privilege DML to service_role and revokes client roles', async () => {
    const expectedPrivileges: Array<{
      table: string;
      select: boolean;
      insert: boolean;
      update: boolean;
      delete: boolean;
    }> = [
      { table: 'taxguard_identities', select: true, insert: true, update: true, delete: false },
      { table: 'taxguard_members', select: true, insert: true, update: false, delete: false },
      { table: 'taxguard_sessions', select: true, insert: true, update: true, delete: false },
      { table: 'taxguard_client_id_sequence', select: true, insert: true, update: true, delete: false },
      { table: 'taxguard_users', select: true, insert: true, update: true, delete: false },
      { table: 'taxguard_registration_provisions', select: true, insert: true, update: true, delete: false },
      { table: 'taxguard_identity_verifications', select: true, insert: true, update: true, delete: false },
      { table: 'taxguard_onboarding_dossiers', select: true, insert: true, update: true, delete: false },
      { table: 'taxguard_audit_log', select: false, insert: true, update: false, delete: false },
      { table: 'ai_agents', select: true, insert: false, update: false, delete: false },
      { table: 'ai_execution_correlated_history', select: true, insert: false, update: false, delete: false },
      { table: 'ai_run_transitions', select: true, insert: true, update: false, delete: false },
      { table: 'ai_runs', select: true, insert: true, update: true, delete: false },
      // RPC-only tables managed strictly via SECURITY DEFINER functions receive zero direct service_role grants.
      { table: 'taxguard_invoices', select: false, insert: false, update: false, delete: false },
    ];

    for (const item of expectedPrivileges) {
      const { rows } = await pg.query<{
        service_select: boolean;
        service_insert: boolean;
        service_update: boolean;
        service_delete: boolean;
        anon_any: boolean;
        auth_any: boolean;
        relkind: string;
        rls_enabled: boolean;
      }>(
        `
        SELECT
          has_table_privilege('service_role', c.oid, 'SELECT') AS service_select,
          has_table_privilege('service_role', c.oid, 'INSERT') AS service_insert,
          has_table_privilege('service_role', c.oid, 'UPDATE') AS service_update,
          has_table_privilege('service_role', c.oid, 'DELETE') AS service_delete,
          (
            has_table_privilege('anon', c.oid, 'SELECT') OR
            has_table_privilege('anon', c.oid, 'INSERT') OR
            has_table_privilege('anon', c.oid, 'UPDATE') OR
            has_table_privilege('anon', c.oid, 'DELETE')
          ) AS anon_any,
          (
            has_table_privilege('authenticated', c.oid, 'SELECT') OR
            has_table_privilege('authenticated', c.oid, 'INSERT') OR
            has_table_privilege('authenticated', c.oid, 'UPDATE') OR
            has_table_privilege('authenticated', c.oid, 'DELETE')
          ) AS auth_any,
          c.relkind::text AS relkind,
          c.relrowsecurity AS rls_enabled
        FROM pg_class c
        JOIN pg_namespace n ON n.oid = c.relnamespace
        WHERE n.nspname = 'public' AND c.relname = $1
        `,
        [item.table]
      );

      expect(rows).toHaveLength(1);
      expect(rows[0], item.table).toMatchObject({
        service_select: item.select,
        service_insert: item.insert,
        service_update: item.update,
        service_delete: item.delete,
        anon_any: false,
        auth_any: false,
      });
      if (rows[0].relkind === 'r' || rows[0].relkind === 'p') {
        expect(rows[0].rls_enabled, `${item.table} RLS`).toBe(true);
      }
    }
  });

  it('preserves internal-only helper function revocation while granting service_role execution on registration RPCs', async () => {
    const { rows } = await pg.query<{
      proname: string;
      service_exec: boolean;
      anon_exec: boolean;
      auth_exec: boolean;
    }>(`
      SELECT
        p.proname,
        has_function_privilege('service_role', p.oid, 'EXECUTE') AS service_exec,
        has_function_privilege('anon', p.oid, 'EXECUTE') AS anon_exec,
        has_function_privilege('authenticated', p.oid, 'EXECUTE') AS auth_exec
      FROM pg_proc p
      JOIN pg_namespace n ON n.oid = p.pronamespace
      WHERE n.nspname = 'public'
        AND p.proname IN (
          'taxguard_provision_client_identity',
          'taxguard_register_client_with_onboarding',
          'taxguard_create_session',
          'taxguard_revoke_session',
          'taxguard_session_actor'
        )
      ORDER BY p.proname
    `);

    const byName = Object.fromEntries(rows.map(r => [r.proname, r]));
    expect(byName.taxguard_provision_client_identity).toMatchObject({ service_exec: true, anon_exec: false, auth_exec: false });
    expect(byName.taxguard_register_client_with_onboarding).toMatchObject({ service_exec: true, anon_exec: false, auth_exec: false });
    expect(byName.taxguard_create_session).toMatchObject({ service_exec: true, anon_exec: false, auth_exec: false });
    expect(byName.taxguard_revoke_session).toMatchObject({ service_exec: true, anon_exec: false, auth_exec: false });
    expect(byName.taxguard_session_actor).toMatchObject({ service_exec: false, anon_exec: false, auth_exec: false });
  });

  it('initializes the primary client ID sequence counter idempotently', async () => {
    const { rows } = await pg.query<{ id: string; current_sequence: string }>(
      `SELECT id, current_sequence::text FROM public.taxguard_client_id_sequence WHERE id = 'primary'`
    );
    expect(rows).toEqual([{ id: 'primary', current_sequence: '0' }]);
  });
});

describe('Master Recovery 10.0 — Observability endpoints (/healthz, /api/ready, /api/version)', () => {
  let server: Server;
  let origin: string;
  let dbState: { state: 'OK' | 'UNAVAILABLE'; schema: string } = { state: 'OK', schema: 'DATABASE_READY' };
  let idState: 'OK' | 'NOT_CONFIGURED' = 'OK';

  const probes = (): HealthProbes => ({
    database: async () => dbState,
    identity: () => idState,
    storage: () => 'NOT_CONFIGURED',
    scanner: async () => ({ state: 'DISABLED' }),
    ai: () => ({ state: 'NOT_CONFIGURED', materialActions: 'BLOCKED', providerCommissioned: false }),
    securityEvents: () => ({ mode: 'MEMORY_ONLY' }),
    environment: () => ({ nodeEnv: 'test', deployment: 'unspecified', durableStore: false }),
  });

  beforeAll(async () => {
    const app = express();
    app.get('/healthz', createLivenessHandler());
    app.get('/api/ready', createReadinessHandler(probes));
    app.get('/api/version', createVersionHandler());
    server = createServer(app);
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  });

  afterAll(async () => {
    server?.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  });

  it('serves /healthz liveness with no-store cache headers', async () => {
    const res = await fetch(`${origin}/healthz`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('no-store');
    expect(await res.json()).toEqual({ status: 'alive' });
  });

  it('serves /api/ready truthfully as 200 ready or 503 not_ready without topology leaks', async () => {
    dbState = { state: 'OK', schema: 'DATABASE_READY' };
    idState = 'OK';
    const readyRes = await fetch(`${origin}/api/ready`);
    expect(readyRes.status).toBe(200);
    expect(await readyRes.json()).toEqual({ status: 'ready' });

    dbState = { state: 'UNAVAILABLE', schema: 'DATABASE_UNAVAILABLE' };
    const degradedRes = await fetch(`${origin}/api/ready`);
    expect(degradedRes.status).toBe(503);
    expect(await degradedRes.json()).toEqual({ status: 'not_ready' });
  });

  it('serves /api/version with sanitized non-secret metadata only', async () => {
    vi.stubEnv('RAILWAY_GIT_COMMIT_SHA', 'e1f1788635fcf59603900d7e6efc0e97d196213e');
    vi.stubEnv('SUPABASE_URL', SECRET_SENTINELS[0]);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', SECRET_SENTINELS[1]);
    vi.stubEnv('DATABASE_URL', SECRET_SENTINELS[2]);
    try {
      const res = await fetch(`${origin}/api/version`);
      const text = await res.text();
      expect(res.status).toBe(200);
      expect(res.headers.get('cache-control')).toBe('no-store');
      expect(JSON.parse(text)).toEqual({
        service: 'taxguard-api',
        version: '1.0.0',
        buildCommit: 'e1f1788635fc',
        nodeMajor: Number(process.versions.node.split('.')[0]),
      });
      for (const secret of SECRET_SENTINELS) {
        expect(text).not.toContain(secret);
      }
    } finally {
      vi.unstubAllEnvs();
    }
  });

  it('mounts /healthz, /api/ready, and /api/version inside createProductionApp()', async () => {
    vi.stubEnv('NODE_ENV', 'production');
    const prodServer = createServer(createProductionApp());
    await new Promise<void>(resolve => prodServer.listen(0, '127.0.0.1', resolve));
    const prodOrigin = `http://127.0.0.1:${(prodServer.address() as AddressInfo).port}`;
    try {
      const live = await fetch(`${prodOrigin}/healthz`);
      expect(live.status).toBe(200);
      expect(await live.json()).toEqual({ status: 'alive' });

      const ver = await fetch(`${prodOrigin}/api/version`);
      expect(ver.status).toBe(200);
      expect(await ver.json()).toMatchObject({ service: 'taxguard-api', version: '1.0.0' });

      const ready = await fetch(`${prodOrigin}/api/ready`);
      expect(ready.status).toBe(503);
      expect(await ready.json()).toEqual({ status: 'not_ready' });
    } finally {
      prodServer.closeAllConnections();
      await new Promise<void>(resolve => prodServer.close(() => resolve()));
      vi.unstubAllEnvs();
    }
  });
});

describe('Master Recovery 10.0 — Session inactivity lock policy (Section 20)', () => {
  it('assigns stricter idle and absolute timeouts to administrators than staff and clients', () => {
    const admin = getSessionTimeoutPolicy('super_admin');
    const staff = getSessionTimeoutPolicy('accountant');
    const client = getSessionTimeoutPolicy('client');

    expect(admin.tier).toBe('administrator');
    expect(admin.idleTimeoutMs).toBe(30 * 60_000);
    expect(admin.absoluteTimeoutMs).toBe(8 * 60 * 60_000);

    expect(staff.tier).toBe('staff');
    expect(staff.idleTimeoutMs).toBe(45 * 60_000);
    expect(staff.absoluteTimeoutMs).toBe(12 * 60 * 60_000);

    expect(client.tier).toBe('client');
    expect(client.idleTimeoutMs).toBe(60 * 60_000);
    expect(client.absoluteTimeoutMs).toBe(12 * 60 * 60_000);
  });

  it('transitions cleanly through active, warning, expired_idle, and expired_absolute', () => {
    const policy = getSessionTimeoutPolicy('admin');
    const start = 1_700_000_000_000;

    expect(
      evaluateSessionLock({ now: start + 10 * 60_000, lastActivityAt: start + 10 * 60_000, sessionStartedAt: start, policy })
    ).toMatchObject({ status: 'active' });

    expect(
      evaluateSessionLock({ now: start + 29 * 60_000, lastActivityAt: start, sessionStartedAt: start, policy })
    ).toEqual({ status: 'warning', remainingMs: 60_000 });

    expect(
      evaluateSessionLock({ now: start + 30 * 60_000, lastActivityAt: start, sessionStartedAt: start, policy })
    ).toEqual({ status: 'expired_idle', remainingMs: 0 });

    expect(
      evaluateSessionLock({
        now: start + 8 * 60 * 60_000,
        lastActivityAt: start + 8 * 60 * 60_000 - 10_000,
        sessionStartedAt: start,
        policy,
      })
    ).toEqual({ status: 'expired_absolute', remainingMs: 0 });
  });

  it('formats countdown timers safely', () => {
    expect(formatRemainingCountdown(90_000)).toBe('1:30');
    expect(formatRemainingCountdown(5_001)).toBe('0:06');
    expect(formatRemainingCountdown(0)).toBe('0:00');
  });
});
