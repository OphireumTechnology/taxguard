/**
 * Liveness, readiness and administrator diagnostics (Phase 10).
 *
 * - GET /live  (public): the process answers. Body {status:'alive'} only.
 * - GET /ready (public): 200 {status:'ready'} or 503 {status:'not_ready'}; no dependency names,
 *   states, versions, hosts, tenants or timings, so the endpoint reveals nothing about topology.
 * - GET /diagnostics (administrators only): per-area state codes and counts for operators. Never
 *   includes URLs, connection strings, keys, secrets, tenant identifiers or row contents.
 * Probes are injected so every state, including a lost database connection, is testable offline.
 */
import { Router, type RequestHandler } from 'express';
import type { AuthenticatedRequest } from '../auth';
import {requireOperationalAdministrator} from '../operationalDiagnostics';

export type ProbeState = 'OK' | 'UNAVAILABLE' | 'NOT_CONFIGURED' | 'BLOCKED' | 'DEGRADED';
export interface HealthProbes {
  database(): Promise<{
    state: ProbeState;
    schema: string;
    registrationSchemaReady?: boolean;
    registrationTablesVerified?: number;
    totalRegistrationTables?: number;
    registrationFunctionsVerified?: number;
    totalRegistrationFunctions?: number;
  }>;
  identity(): ProbeState;
  storage(): ProbeState;
  scanner(): Promise<{ state: string; backlog?: { open: number; overdue: number; failed24h: number; pendingDocuments: number } }>;
  ai(): { state: string; materialActions: 'BLOCKED'; providerCommissioned: false };
  securityEvents(): { mode: string; recorded?: number; suppressed?: number; failed?: number; dropped?: number; pending?: number };
  /** Optional: signature / e-file work that needs a person (MR35). Absent where the contracts are not mounted. */
  filing?(): Promise<{ unconfirmedTransmissions: number; stuckSignatureRequests: number }>;
  environment(): { nodeEnv: string; deployment: string; durableStore: boolean };
}
const PROBE_TIMEOUT_MS = 3000;
async function timed<T>(probe: () => Promise<T>, fallback: T): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<T>(resolve => {
      timer = setTimeout(() => resolve(fallback), PROBE_TIMEOUT_MS);
      timer.unref();
    });
    return await Promise.race([Promise.resolve().then(probe), deadline]);
  } catch {
    return fallback;
  } finally {
    clearTimeout(timer);
  }
}

/** Readiness requires the database schema (including registration tables & RPCs) to be ready and identity configured; nothing else is disclosed. */
export async function isReady(probes: HealthProbes) {
  const db = await timed(() => probes.database(), { state: 'UNAVAILABLE' as ProbeState, schema: 'DATABASE_UNAVAILABLE' });
  const registrationOk = db.registrationSchemaReady === undefined ? true : db.registrationSchemaReady === true;
  return db.state === 'OK' && db.schema === 'DATABASE_READY' && registrationOk && probes.identity() === 'OK';
}

export async function diagnostics(probes: HealthProbes) {
  const mem = process.memoryUsage();
  const [database, scanner] = await Promise.all([timed(() => probes.database(), { state: 'UNAVAILABLE' as ProbeState, schema: 'DATABASE_UNAVAILABLE' }),
    timed(() => probes.scanner(), { state: 'UNAVAILABLE' })]);
  const filing = probes.filing ? await timed(() => probes.filing!(), null) : undefined;
  const env = probes.environment();
  const identityState = probes.identity();
  const dbReady = database.state === 'OK' && database.schema === 'DATABASE_READY';
  const registrationReady = dbReady && (database.registrationSchemaReady === undefined ? true : database.registrationSchemaReady === true) && identityState === 'OK';
  const emailConfigured = Boolean((process.env.RESEND_API_KEY || '').trim() || (process.env.SMTP_HOST || '').trim());
  return {
    process: { state: 'OK', uptimeSeconds: Math.floor(process.uptime()), rssMb: Math.round(mem.rss / 1048576), heapUsedMb: Math.round(mem.heapUsed / 1048576), nodeMajor: Number(process.versions.node.split('.')[0]) },
    environment: env,
    database: {
      state: database.state,
      migrationReadiness: database.schema,
      ...(database.registrationSchemaReady !== undefined
        ? {
            registrationSchemaReady: database.registrationSchemaReady,
            registrationTablesVerified: database.registrationTablesVerified,
            totalRegistrationTables: database.totalRegistrationTables,
            registrationFunctionsVerified: database.registrationFunctionsVerified,
            totalRegistrationFunctions: database.totalRegistrationFunctions,
          }
        : {}),
    },
    identity: { state: identityState },
    storage: { state: probes.storage() },
    scanner,
    ai: probes.ai(),
    securityEvents: probes.securityEvents(),
    ...(filing === undefined ? {} : { filing: filing ?? { state: 'UNAVAILABLE' as const } }),
    readinessBreakdown: {
      process_health: 'OK',
      database_connectivity: database.state,
      database_schema_readiness: database.schema,
      registration_readiness: registrationReady ? 'READY' : 'NOT_READY',
      session_readiness: registrationReady ? 'READY' : 'NOT_READY',
      email_configuration: emailConfigured ? 'CONFIGURED_UNVERIFIED_DELIVERY' : 'NOT_CONFIGURED',
      production_release_status: env.durableStore ? 'DURABLE_STORE_ACTIVE' : 'GATED_PENDING_OWNER_APPROVAL',
    },
    checkedAt: new Date().toISOString(),
  };
}

export function createLivenessHandler(): RequestHandler {
  return (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({ status: 'alive' });
  };
}

export function createReadinessHandler(probes: () => HealthProbes): RequestHandler {
  return async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    let ready = false;
    try { ready = await isReady(probes()); } catch { ready = false; }
    res.status(ready ? 200 : 503).json({ status: ready ? 'ready' : 'not_ready' });
  };
}

function safeBuildCommit(): string {
  const candidate = (
    process.env.RAILWAY_GIT_COMMIT_SHA ||
    process.env.GITHUB_SHA ||
    process.env.TAXGUARD_BUILD_COMMIT ||
    ''
  ).trim();
  return /^[0-9a-f]{7,40}$/i.test(candidate) ? candidate.slice(0, 12).toLowerCase() : 'local';
}

export function createVersionHandler(): RequestHandler {
  return (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    res.status(200).json({
      service: 'taxguard-api',
      version: '1.0.0',
      buildCommit: safeBuildCommit(),
      nodeMajor: Number(process.versions.node.split('.')[0]),
    });
  };
}

export function createHealthRouter(deps: { probes: () => HealthProbes; authenticate: RequestHandler }) {
  const router = Router();
  router.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); });
  router.get('/live', createLivenessHandler());
  router.get('/ready', createReadinessHandler(deps.probes));
  router.get('/diagnostics', deps.authenticate,requireOperationalAdministrator, async (_req, res) => {
    try { res.status(200).json(await diagnostics(deps.probes())); } catch { res.status(503).json({ code: 'DIAGNOSTICS_UNAVAILABLE' }); }
  });
  return router;
}
