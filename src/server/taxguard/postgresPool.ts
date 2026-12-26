import { Pool } from 'pg';
import type { PoolConfig } from 'pg';
import { isProtectedIdentityDestination } from '../../supabase/protectedDestination';

function integer(raw: string | undefined, fallback: number, maximum: number): number {
  if (raw === undefined) return fallback;
  if (!/^[0-9]+$/.test(raw)) throw new Error('Invalid database pool configuration');
  const value = Number(raw);
  if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new Error('Invalid database pool configuration');
  return value;
}

/**
 * Server-only configuration; never log the connection string.
 *
 * The driver lets the query of an address override host, encryption and certificate check. So one selector is taken,
 * sslmode=require or verify-full, and it is cut off: the certificate is always verified, with the own authority if one is set.
 */
export function postgresPoolConfig(env: NodeJS.ProcessEnv): PoolConfig {
  const connectionString = env.DATABASE_URL;
  if (!connectionString) throw new Error('DATABASE_URL is required');
  let url: URL;
  try { url = new URL(connectionString); } catch { throw new Error('Invalid database URL'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username || !url.password || url.pathname.length < 2 || !['', '?sslmode=require', '?sslmode=verify-full'].includes(url.search) || url.hash) {
    throw new Error('Invalid database URL; use a PostgreSQL URL without query overrides');
  }
  if (env.NODE_ENV !== 'production' && isProtectedIdentityDestination(connectionString)) {
    throw new Error('PROTECTED_PRODUCTION_DATABASE_REFUSED');
  }
  url.search = '';
  return {
    connectionString: url.toString(),
    ssl: { rejectUnauthorized: true, ...(env.DB_CA_CERT ? { ca: env.DB_CA_CERT } : {}) },
    max: integer(env.DB_POOL_MAX, 5, 30),
    connectionTimeoutMillis: integer(env.DB_CONNECTION_TIMEOUT_MS, 5000, 30000),
    idleTimeoutMillis: 30000,
    statement_timeout: 10000,
    // The server stops a slow statement itself; this one is for a server that no longer answers at all.
    query_timeout: integer(env.DB_QUERY_TIMEOUT_MS, 15000, 60000),
    application_name: 'taxguard-durable',
  };
}

/** Explicit ownership lets the server close the pool during graceful shutdown. */
export function createPostgresPool(env: NodeJS.ProcessEnv = process.env): Pool {
  const pool = new Pool(postgresPoolConfig(env));
  pool.on('error', () => {
    // Avoid emitting credentials, SQL or taxpayer data from driver errors.
    console.error('TaxGuard PostgreSQL idle connection failed');
  });
  return pool;
}
