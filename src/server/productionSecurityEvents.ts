import type { RequestHandler } from 'express';
import { db } from './db';
import { SecurityEventRecorder, securityDenialObserver } from './securityEventRecorder';
import { productionDestinationConfirmed } from './taxguard/practice/practiceStoreConfig';
import type { SchemaReadiness, SchemaReadinessState, SchemaRequirement } from './schemaReadiness';
import type { PracticeRpcClient } from './taxguard/practice/practiceStore';

/**
 * Durable security events in production: refusals and lockouts go to the database outbox instead of only the memory
 * of one process. Closed unless the owner sets TAXGUARD_SECURITY_EVENTS=durable, SUPABASE_URL addresses exactly the
 * project named in TAXGUARD_PRODUCTION_PROJECT_REF, and the read-only schema probe finds the outbox. It records; it
 * never decides a request, and a failure to record is counted, not hidden.
 */
export const SECURITY_EVENT_REQUIREMENT: SchemaRequirement = Object.freeze({
  functions: ['taxguard_security_enqueue', 'taxguard_security_dispatch', 'taxguard_security_outbox_metrics'],
  tables: ['taxguard_security_outbox', 'taxguard_audit_log'],
  migrations: ['20261015000000', '20261015060000'],
});
type State = 'NOT_REQUESTED' | 'DESTINATION_UNCONFIRMED' | 'TENANT_REQUIRED' | 'VERIFYING' | SchemaReadinessState;

export function createProductionSecurityEvents(deps: { client: () => PracticeRpcClient; verify: (r: SchemaRequirement) => Promise<SchemaReadiness>; env?: NodeJS.ProcessEnv; dispatchMs?: number }) {
  const env = deps.env ?? process.env, tenant = (env.TAXGUARD_TENANT_ID || '').trim();
  let state: State = 'NOT_REQUESTED', missing: string[] | undefined, recorder: SecurityEventRecorder | undefined, observe: RequestHandler | undefined, timer: NodeJS.Timeout | undefined;
  const ready = (async () => {
    if (env.NODE_ENV !== 'production' || env.TAXGUARD_SECURITY_EVENTS !== 'durable') return;
    if (!/^[A-Za-z0-9_-]{1,128}$/.test(tenant)) { state = 'TENANT_REQUIRED'; return; }
    if (!productionDestinationConfirmed(env)) { state = 'DESTINATION_UNCONFIRMED'; return; }
    state = 'VERIFYING';
    const result = await deps.verify(SECURITY_EVENT_REQUIREMENT).catch((): SchemaReadiness => ({ state: 'DATABASE_UNAVAILABLE' }));
    state = result.state; missing = result.missing;
    if (state !== 'VERIFIED') return;
    const active = recorder = new SecurityEventRecorder(deps.client(), tenant, 100, 'outbox');
    observe = securityDenialObserver(active);
    db.securityEventSink = event => active.record(event);
    timer = setInterval(() => { void active.dispatch().catch(() => undefined); }, deps.dispatchMs ?? 5_000);
    timer.unref();
  })();
  const middleware: RequestHandler = (req, res, next) => observe ? observe(req, res, next) : next();
  return {
    ready, middleware,
    /** For administrators: state and counters, never the content of an event. */
    status: () => ({ state, ...(missing ? { missing } : {}), ...(recorder ? { producer: recorder.status() } : {}) }),
    stop: () => { clearInterval(timer); if (recorder) db.securityEventSink = undefined; observe = recorder = undefined; },
  };
}
