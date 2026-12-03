/**
 * TaxGuard AI — Durable PostgreSQL Database Adapter
 *
 * Uses `pg.Pool` when `DATABASE_URL` is configured (hosted PostgreSQL / Supabase),
 * and `@electric-sql/pglite` (embedded PostgreSQL) with durable on-disk storage in
 * local development or isolated in-memory PostgreSQL for deterministic test suites.
 *
 * All queries are strictly parameterized ($1, $2, ...). All critical mutations run
 * inside explicit SQL transactions and write append-only audit records.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Pool, type PoolClient } from 'pg';
import { PGlite } from '@electric-sql/pglite';

export interface QueryResultRow {
  [key: string]: any;
}

export interface QueryResult<T extends QueryResultRow = QueryResultRow> {
  rows: T[];
  rowCount: number;
}

export interface SqlExecutor {
  query<T extends QueryResultRow = QueryResultRow>(sql: string, params?: unknown[]): Promise<QueryResult<T>>;
}

export interface TaxGuardDatabase extends SqlExecutor {
  readonly driver: 'pg' | 'pglite';
  readonly durable: boolean;
  withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const SCHEMA_STATEMENTS: readonly string[] = [
  `CREATE TABLE IF NOT EXISTS taxguard_users (
    id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    email TEXT NOT NULL UNIQUE,
    name TEXT NOT NULL,
    role TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'active',
    password_hash TEXT,
    mfa_enabled BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_sessions (
    session_id TEXT PRIMARY KEY,
    token_hash TEXT NOT NULL UNIQUE,
    user_id TEXT NOT NULL REFERENCES taxguard_users(id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL,
    role TEXT NOT NULL,
    mfa_verified BOOLEAN NOT NULL DEFAULT FALSE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    expires_at TIMESTAMPTZ NOT NULL,
    revoked_at TIMESTAMPTZ
  )`,

  `CREATE INDEX IF NOT EXISTS idx_taxguard_sessions_token_hash ON taxguard_sessions(token_hash)`,

  `CREATE TABLE IF NOT EXISTS taxguard_cases (
    case_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    engagement_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL,
    active_stage INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    version INTEGER NOT NULL DEFAULT 1,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_case_assignments (
    assignment_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    case_id TEXT NOT NULL REFERENCES taxguard_cases(case_id) ON DELETE CASCADE,
    user_id TEXT NOT NULL REFERENCES taxguard_users(id) ON DELETE CASCADE,
    assignment_role TEXT NOT NULL,
    active BOOLEAN NOT NULL DEFAULT TRUE,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    revoked_at TIMESTAMPTZ
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_consultation_requests (
    reference TEXT PRIMARY KEY,
    idempotency_key TEXT UNIQUE,
    full_name TEXT NOT NULL,
    email TEXT NOT NULL,
    phone TEXT,
    preferred_contact TEXT NOT NULL,
    topic TEXT NOT NULL,
    mode_preference TEXT NOT NULL,
    preferred_windows JSONB NOT NULL DEFAULT '[]'::jsonb,
    timezone TEXT NOT NULL DEFAULT 'UTC',
    message TEXT,
    consent_version TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'NEW',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_ai_kill_switches (
    switch_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    scope TEXT NOT NULL CHECK (scope IN ('GLOBAL', 'AGENT', 'MODEL', 'TOOL', 'WORKFLOW')),
    target TEXT NOT NULL,
    enabled BOOLEAN NOT NULL DEFAULT TRUE,
    reason TEXT NOT NULL,
    activated_by TEXT NOT NULL,
    activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_ai_kill_switches_tenant ON taxguard_ai_kill_switches(tenant_id, scope, target)`,

  `CREATE TABLE IF NOT EXISTS taxguard_ai_workforce_advisories (
    advisory_id TEXT PRIMARY KEY,
    request_id TEXT NOT NULL UNIQUE,
    tenant_id TEXT NOT NULL,
    client_id TEXT NOT NULL,
    tax_case_id TEXT NOT NULL,
    tax_year INTEGER NOT NULL,
    agent_id TEXT NOT NULL,
    agent_name TEXT NOT NULL,
    batch_id TEXT NOT NULL,
    workflow_stage INTEGER NOT NULL,
    status TEXT NOT NULL DEFAULT 'REVIEW_REQUIRED',
    risk_level TEXT NOT NULL DEFAULT 'MATERIAL',
    required_reviewer_role TEXT NOT NULL,
    permitted_decisions JSONB NOT NULL DEFAULT '[]'::jsonb,
    summary TEXT NOT NULL,
    findings JSONB NOT NULL DEFAULT '[]'::jsonb,
    authority_citations JSONB NOT NULL DEFAULT '[]'::jsonb,
    evidence_fingerprint TEXT NOT NULL,
    requested_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_ai_advisories_scope ON taxguard_ai_workforce_advisories(tenant_id, tax_case_id, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS taxguard_ai_workforce_decisions (
    decision_id TEXT PRIMARY KEY,
    request_id TEXT NOT NULL UNIQUE,
    advisory_id TEXT NOT NULL REFERENCES taxguard_ai_workforce_advisories(advisory_id) ON DELETE CASCADE,
    tenant_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    decision TEXT NOT NULL,
    rationale TEXT NOT NULL,
    expected_evidence_fingerprint TEXT NOT NULL,
    decided_by TEXT NOT NULL,
    decided_by_role TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_ai_governance_decisions (
    decision_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    agent_id TEXT NOT NULL,
    outcome TEXT NOT NULL CHECK (outcome IN ('ADVISORY_ALLOWED', 'REVIEW_REQUIRED', 'DENIED')),
    reason_code TEXT NOT NULL,
    action_state TEXT NOT NULL,
    actor_uid TEXT NOT NULL,
    tax_case_id TEXT,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE TABLE IF NOT EXISTS taxguard_ai_security_events (
    event_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    severity TEXT NOT NULL CHECK (severity IN ('LOW', 'MATERIAL', 'HIGH', 'CRITICAL')),
    agent_id TEXT,
    actor_uid TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_ai_sec_events_tenant ON taxguard_ai_security_events(tenant_id, created_at DESC)`,

  `CREATE TABLE IF NOT EXISTS taxguard_audit_events (
    audit_id TEXT PRIMARY KEY,
    tenant_id TEXT NOT NULL,
    actor_uid TEXT NOT NULL,
    actor_role TEXT NOT NULL,
    action TEXT NOT NULL,
    resource_type TEXT NOT NULL,
    resource_id TEXT NOT NULL,
    outcome TEXT NOT NULL,
    details JSONB NOT NULL DEFAULT '{}'::jsonb,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`,

  `CREATE INDEX IF NOT EXISTS idx_audit_events_tenant ON taxguard_audit_events(tenant_id, created_at DESC)`,
];

async function initializeSchema(executor: SqlExecutor): Promise<void> {
  for (const stmt of SCHEMA_STATEMENTS) {
    await executor.query(stmt);
  }
}

export async function createTaxGuardDatabase(options?: {
  databaseUrl?: string;
  pgliteDataDir?: string;
  inMemory?: boolean;
}): Promise<TaxGuardDatabase> {
  const databaseUrl = options?.databaseUrl ?? process.env.DATABASE_URL;

  if (databaseUrl && !options?.inMemory) {
    const pool = new Pool({ connectionString: databaseUrl });
    const db: TaxGuardDatabase = {
      driver: 'pg',
      durable: true,
      async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
        const result = await pool.query<T>(sql, params);
        return { rows: result.rows, rowCount: result.rowCount ?? result.rows.length };
      },
      async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
        const client: PoolClient = await pool.connect();
        try {
          await client.query('BEGIN');
          const tx: SqlExecutor = {
            async query<R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
              const r = await client.query<R>(sql, params);
              return { rows: r.rows, rowCount: r.rowCount ?? r.rows.length };
            },
          };
          const out = await fn(tx);
          await client.query('COMMIT');
          return out;
        } catch (err) {
          await client.query('ROLLBACK');
          throw err;
        } finally {
          client.release();
        }
      },
      async close() {
        await pool.end();
      },
    };
    await initializeSchema(db);
    return db;
  }

  let pglite: PGlite;
  let durable = false;
  if (options?.inMemory) {
    pglite = new PGlite();
  } else {
    const dataDir = options?.pgliteDataDir ?? path.resolve(process.cwd(), '.taxguard-data', 'pgdata');
    fs.mkdirSync(path.dirname(dataDir), { recursive: true });
    pglite = new PGlite(dataDir);
    durable = true;
  }

  await pglite.waitReady;

  const db: TaxGuardDatabase = {
    driver: 'pglite',
    durable,
    async query<T extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<QueryResult<T>> {
      const result = await pglite.query<T>(sql, params);
      return { rows: result.rows, rowCount: result.affectedRows ?? result.rows.length };
    },
    async withTransaction<T>(fn: (tx: SqlExecutor) => Promise<T>): Promise<T> {
      return pglite.transaction(async (pgTx) => {
        const tx: SqlExecutor = {
          async query<R extends QueryResultRow = QueryResultRow>(sql: string, params: unknown[] = []): Promise<QueryResult<R>> {
            const r = await pgTx.query<R>(sql, params);
            return { rows: r.rows, rowCount: r.affectedRows ?? r.rows.length };
          },
        };
        return fn(tx);
      });
    },
    async close() {
      await pglite.close();
    },
  };

  await initializeSchema(db);
  return db;
}

export async function recordAuditEvent(
  executor: SqlExecutor,
  entry: {
    tenantId: string;
    actorUid: string;
    actorRole: string;
    action: string;
    resourceType: string;
    resourceId: string;
    outcome: 'SUCCESS' | 'DENIED' | 'FAILED';
    details?: Record<string, unknown>;
  }
): Promise<string> {
  const auditId = `aud_${crypto.randomUUID()}`;
  await executor.query(
    `INSERT INTO taxguard_audit_events (
      audit_id, tenant_id, actor_uid, actor_role, action, resource_type, resource_id, outcome, details
    ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9::jsonb)`,
    [
      auditId,
      entry.tenantId,
      entry.actorUid,
      entry.actorRole,
      entry.action,
      entry.resourceType,
      entry.resourceId,
      entry.outcome,
      JSON.stringify(entry.details ?? {}),
    ]
  );
  return auditId;
}

export async function recordAiSecurityEvent(
  executor: SqlExecutor,
  entry: {
    tenantId: string;
    eventType:
      | 'AUTHORIZATION_DENIAL'
      | 'PERMISSION_VIOLATION'
      | 'CROSS_CLIENT_ATTEMPT'
      | 'CROSS_TENANT_ATTEMPT'
      | 'TOOL_DENIAL'
      | 'POLICY_VIOLATION'
      | 'PROMPT_INJECTION'
      | 'KILL_SWITCH'
      | 'MODEL_VIOLATION'
      | 'HUMAN_APPROVAL_VIOLATION';
    severity: 'LOW' | 'MATERIAL' | 'HIGH' | 'CRITICAL';
    agentId?: string | null;
    actorUid: string;
    details?: Record<string, unknown>;
  }
): Promise<string> {
  const eventId = `sec_${crypto.randomUUID()}`;
  await executor.query(
    `INSERT INTO taxguard_ai_security_events (
      event_id, tenant_id, event_type, severity, agent_id, actor_uid, details
    ) VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb)`,
    [
      eventId,
      entry.tenantId,
      entry.eventType,
      entry.severity,
      entry.agentId ?? null,
      entry.actorUid,
      JSON.stringify(entry.details ?? {}),
    ]
  );
  return eventId;
}
