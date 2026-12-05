/**
 * Production Practice Store Initialization & Real Database-Backed Schema Probe
 * (Master Development 18.0 — Phase 10)
 *
 * Security & Durability Invariants:
 * - Never activates routes backed by in-memory storage in production.
 * - Never fabricates owner approval (OWNER_APPROVED_PROPOSALS stays authoritative).
 * - Refuses both protected Supabase projects (cvrlhixxczerytiocxid, yialkjanoxqrlcsbykzc)
 *   and malformed URLs outside production.
 * - Schema probe fails closed on missing functions (42883 / PGRST202), permission
 *   errors (42501), network errors, or 5-second timeout.
 */

import type { SupabaseClient } from '@supabase/supabase-js';
import type { Pool } from 'pg';
import { getSupabaseAdmin, isSupabaseServerConfigured } from '../../supabase';
import { isDevelopmentSafeDestination } from '../../../supabase/protectedDestination';
import { ROUTE_CUTOVER_CATALOG } from '../../routeCutover';
import { createPostgresPool } from '../postgresPool';
import { PostgresTransactionRunner } from '../durableTransactionContext';
import { DurableClientIdentityRepository } from '../durableClientIdentityRepository';
import { DurableEngagementRepository } from '../durableEngagementRepository';

export type SchemaProbe = (rpcName: string) => Promise<boolean>;

const SCHEMA_PROBE_TIMEOUT_MS = 5_000;
const SAFE_RPC_NAME_RE = /^taxguard_[a-z0-9_]{2,80}$/;

/**
 * PostgreSQL / PostgREST error codes that prove a sentinel RPC is MISSING or DENIED.
 * Any of these must fail closed (return false).
 */
const MISSING_OR_DENIED_CODES = new Set([
  '42883',    // undefined_function
  '42P01',    // undefined_table
  '42501',    // insufficient_privilege
  'PGRST202', // PostgREST function not found in schema cache
  'PGRST205', // PostgREST table not found in schema cache
  '08000',
  '08001',
  '08003',
  '08006',
  '57P01',
]);

/**
 * Error codes proving the RPC exists and is executable by service_role, and only
 * rejected the empty probe argument map due to expected input/parameter validation.
 */
const PROOF_OF_EXISTENCE_CODES = new Set([
  'P0001',    // PL/pgSQL RAISE EXCEPTION (expected input validation inside function)
  '22P02',    // invalid_text_representation on probe argument
  '22023',    // invalid_parameter_value
  '23502',    // not_null_violation on empty probe argument
]);

export interface ProductionPracticeStoreHandles {
  mode: 'POSTGRES_AND_SUPABASE' | 'SUPABASE_ONLY' | 'UNCONFIGURED';
  supabaseConfigured: boolean;
  postgresConfigured: boolean;
  pool: Pool | null;
  transactions: PostgresTransactionRunner | null;
  clientIdentityRepository: DurableClientIdentityRepository | null;
  engagementRepository: DurableEngagementRepository | null;
  initializedAt: string;
  close(): Promise<void>;
}

export interface RouteCutoverProbeReport {
  checkedAt: string;
  databaseConfigured: boolean;
  routes: Array<{
    key: string;
    path: string;
    requiredProposals: readonly string[];
    sentinelRpcs: readonly string[];
    verifiedRpcs: string[];
    missingRpcs: string[];
    schemaVerified: boolean;
  }>;
}

/**
 * Creates a real database-backed SchemaProbe for routeCutover.ts.
 * Executes a bounded (5s timeout) RPC existence & permission check against
 * the connected Supabase/PostgreSQL database. Always fails closed on errors.
 */
export function createDatabaseSchemaProbe(
  getClient: () => SupabaseClient | null = () =>
    isSupabaseServerConfigured() ? getSupabaseAdmin() : null
): SchemaProbe {
  return async (rpcName: string): Promise<boolean> => {
    if (!SAFE_RPC_NAME_RE.test(rpcName)) return false;
    const client = getClient();
    if (!client || typeof client.rpc !== 'function') return false;

    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeoutPromise = new Promise<{ error: { code: string; message: string } }>((resolve) => {
        timer = setTimeout(() => {
          controller.abort();
          resolve({ error: { code: '08006', message: 'schema probe timeout' } });
        }, SCHEMA_PROBE_TIMEOUT_MS);
      });

      let request: any = client.rpc(rpcName, {});
      if (typeof request?.abortSignal === 'function') {
        request = request.abortSignal(controller.signal);
      }

      const result = await Promise.race([request, timeoutPromise]);
      const error = result?.error;

      if (!error) {
        // Function exists, is executable by service_role, and succeeded with default/no args.
        return true;
      }

      const code = String(error.code || '').toUpperCase();
      const message = String(error.message || '').toLowerCase();

      if (MISSING_OR_DENIED_CODES.has(code)) return false;
      if (
        message.includes('could not find the function') ||
        message.includes('does not exist') ||
        message.includes('permission denied') ||
        message.includes('schema cache') ||
        message.includes('fetch failed') ||
        message.includes('econnrefused') ||
        message.includes('timeout')
      ) {
        return false;
      }

      if (PROOF_OF_EXISTENCE_CODES.has(code)) {
        return true;
      }

      // Unknown error code: fail closed.
      return false;
    } catch {
      return false;
    } finally {
      if (timer !== undefined) clearTimeout(timer);
      controller.abort();
    }
  };
}

/**
 * Runs the real database-backed schema probe across all 17 catalogued cutover routes
 * to produce an evidence-backed readiness report without modifying OWNER_APPROVED_PROPOSALS.
 */
export async function probeAllCutoverRoutes(
  probe: SchemaProbe = createDatabaseSchemaProbe()
): Promise<RouteCutoverProbeReport> {
  const databaseConfigured = isSupabaseServerConfigured();
  const routes: RouteCutoverProbeReport['routes'] = [];

  for (const entry of ROUTE_CUTOVER_CATALOG) {
    const verifiedRpcs: string[] = [];
    const missingRpcs: string[] = [];
    for (const rpc of entry.sentinelRpcs) {
      const ok = await probe(rpc).catch(() => false);
      if (ok) verifiedRpcs.push(rpc);
      else missingRpcs.push(rpc);
    }
    routes.push({
      key: entry.key,
      path: entry.path,
      requiredProposals: entry.proposals,
      sentinelRpcs: entry.sentinelRpcs,
      verifiedRpcs,
      missingRpcs,
      schemaVerified: missingRpcs.length === 0 && verifiedRpcs.length === entry.sentinelRpcs.length,
    });
  }

  return {
    checkedAt: new Date().toISOString(),
    databaseConfigured,
    routes,
  };
}

/**
 * Genuine production practice store initializer.
 * Validates destination safety, connects canonical PostgreSQL repositories when
 * DATABASE_URL is configured, and fails closed outside production on protected targets.
 */
export function initializeProductionPracticeStore(
  env: NodeJS.ProcessEnv = process.env
): ProductionPracticeStoreHandles {
  const now = new Date().toISOString();
  const isProd = env.NODE_ENV === 'production';
  const supabaseUrl = env.SUPABASE_URL || '';
  const supabaseConfigured =
    isSupabaseServerConfigured() && (isProd || isDevelopmentSafeDestination(supabaseUrl));

  let pool: Pool | null = null;
  let transactions: PostgresTransactionRunner | null = null;
  let clientIdentityRepository: DurableClientIdentityRepository | null = null;
  let engagementRepository: DurableEngagementRepository | null = null;

  if (env.DATABASE_URL?.trim()) {
    // postgresPoolConfig enforces verified TLS, bounded connections, and
    // refuses protected production databases outside NODE_ENV=production.
    pool = createPostgresPool(env);
    transactions = new PostgresTransactionRunner(pool);
    clientIdentityRepository = new DurableClientIdentityRepository(transactions);
    engagementRepository = new DurableEngagementRepository(transactions);
  }

  const mode =
    pool && supabaseConfigured
      ? 'POSTGRES_AND_SUPABASE'
      : supabaseConfigured
        ? 'SUPABASE_ONLY'
        : 'UNCONFIGURED';

  return {
    mode,
    supabaseConfigured,
    postgresConfigured: Boolean(pool),
    pool,
    transactions,
    clientIdentityRepository,
    engagementRepository,
    initializedAt: now,
    async close() {
      if (pool) {
        await pool.end();
      }
    },
  };
}
