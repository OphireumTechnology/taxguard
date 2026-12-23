import { isSupabaseServerConfigured } from '../../supabase';
import { isDevelopmentSafeDestination, supabaseProjectRefOf } from '../../../supabase/protectedDestination';
import { ROUTE_CUTOVER_CATALOG } from '../../routeCutover';
import type { SchemaReadiness, SchemaReadinessState, SchemaRequirement } from '../../schemaReadiness';

/**
 * Durable practice store configuration.
 *
 * Development: the durable practice routers answer only when TAXGUARD_PRACTICE_STORE=durable points at a
 * non-production project (never a protected project: src/supabase/protectedDestination.ts).
 *
 * Production (Master Development 17.5, Phase 03): closed unless ALL of these hold:
 *   1. TAXGUARD_PRACTICE_STORE=durable and TAXGUARD_PRODUCTION_PRACTICE_STORE=owner-activated (explicit owner decision);
 *   2. the service-role database is configured and SUPABASE_URL addresses exactly the project named in
 *      TAXGUARD_PRODUCTION_PROJECT_REF (verified destination);
 *   3. activateProductionPracticeStore() has verified, through the read-only schema probe, every practice function
 *      (service-role EXECUTE only), every practice table (row-level security, no client access) and every
 *      practice proposal version in the migration history.
 * Any failure keeps it closed with a fixed diagnostic state. Opening the store does not mount any router: each
 * router still needs the owner-approved route cutover (src/server/routeCutover.ts).
 */
export type PracticeStoreActivationState = 'NOT_REQUESTED' | 'DESTINATION_UNCONFIRMED' | 'VERIFYING' | SchemaReadinessState;
export interface PracticeStoreActivation { state: PracticeStoreActivationState; missing?: string[] }

const PRACTICE_FUNCTIONS = [
  'taxguard_dash_my_work', 'taxguard_dash_practice_summary', 'taxguard_dash_workload',
  'taxguard_practice_add_deadline', 'taxguard_practice_add_note', 'taxguard_practice_add_tax_year', 'taxguard_practice_assign',
  'taxguard_practice_client_detail', 'taxguard_practice_create_engagement', 'taxguard_practice_create_task',
  'taxguard_practice_deadline_escalations', 'taxguard_practice_list_clients', 'taxguard_practice_reassign_task',
  'taxguard_practice_resolve_deadline', 'taxguard_practice_search', 'taxguard_practice_set_client_status',
  'taxguard_practice_set_client_type', 'taxguard_practice_set_engagement_status', 'taxguard_practice_set_task_status',
  'taxguard_practice_unassign',
] as const;
const PRACTICE_TABLES = ['taxguard_tenants', 'taxguard_members', 'taxguard_clients', 'taxguard_engagements', 'taxguard_tax_years', 'taxguard_audit_log'] as const;

export const PRACTICE_STORE_REQUIREMENT: SchemaRequirement = Object.freeze({
  functions: PRACTICE_FUNCTIONS,
  tables: PRACTICE_TABLES,
  migrations: ROUTE_CUTOVER_CATALOG.find(r => r.key === 'practice')!.proposals,
});

let activation: PracticeStoreActivation = { state: 'NOT_REQUESTED' };

export function productionPracticeStoreRequested(env: NodeJS.ProcessEnv = process.env): boolean {
  return env.NODE_ENV === 'production' && env.TAXGUARD_PRACTICE_STORE === 'durable' && env.TAXGUARD_PRODUCTION_PRACTICE_STORE === 'owner-activated';
}

/** The production destination is confirmed only when SUPABASE_URL names exactly the owner-declared project. */
export function productionDestinationConfirmed(env: NodeJS.ProcessEnv = process.env): boolean {
  const staging = env.TAXGUARD_DEPLOYMENT_ENVIRONMENT === 'staging';
  const declared = (staging ? env.TAXGUARD_STAGING_PROJECT_REF : env.TAXGUARD_PRODUCTION_PROJECT_REF) || '';
  if (!/^[a-z0-9]{20}$/.test(declared) || !isSupabaseServerConfigured()) return false;
  if (staging && (!/^[a-z0-9]{20}$/.test(env.TAXGUARD_PRODUCTION_PROJECT_REF ?? '') ||
    declared === env.TAXGUARD_PRODUCTION_PROJECT_REF || !isDevelopmentSafeDestination(env.SUPABASE_URL))) return false;
  return supabaseProjectRefOf(env.SUPABASE_URL) === declared;
}

/**
 * Verifies the production practice store once. Never creates or changes records: the verifier only reads the
 * system catalogs. Concurrent calls share one verification.
 */
let inFlight: Promise<PracticeStoreActivation> | null = null;
export function activateProductionPracticeStore(verify: (req: SchemaRequirement) => Promise<SchemaReadiness>, env: NodeJS.ProcessEnv = process.env): Promise<PracticeStoreActivation> {
  if (!productionPracticeStoreRequested(env)) return Promise.resolve(activation = { state: 'NOT_REQUESTED' });
  if (!productionDestinationConfirmed(env)) return Promise.resolve(activation = { state: 'DESTINATION_UNCONFIRMED' });
  if (inFlight) return inFlight;
  activation = { state: 'VERIFYING' };
  inFlight = verify(PRACTICE_STORE_REQUIREMENT)
    .catch((): SchemaReadiness => ({ state: 'DATABASE_UNAVAILABLE' }))
    .then(r => (activation = r.missing ? { state: r.state, missing: r.missing } : { state: r.state }))
    .finally(() => { inFlight = null; });
  return inFlight;
}

export function practiceStoreActivation(): PracticeStoreActivation { return activation; }

/** Test seam only. */
export function resetPracticeStoreActivationForTesting(): void { activation = { state: 'NOT_REQUESTED' }; inFlight = null; }

export function practiceStoreConfigured(): boolean {
  if (process.env.NODE_ENV === 'production') {
    return productionPracticeStoreRequested() && productionDestinationConfirmed() && activation.state === 'VERIFIED';
  }
  if (process.env.TAXGUARD_PRACTICE_STORE !== 'durable' || !isSupabaseServerConfigured()) return false;
  return isDevelopmentSafeDestination(process.env.SUPABASE_URL);
}

/** Enable Stage 01 independently after its production database prerequisites are verified. */
export function onboardingStoreConfigured(): boolean {
  return practiceStoreConfigured() ||
    (process.env.NODE_ENV === 'production' && process.env.TAXGUARD_STAGE_ONE_STORE === 'durable' && isSupabaseServerConfigured());
}
