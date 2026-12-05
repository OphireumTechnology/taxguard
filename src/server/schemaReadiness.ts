/**
 * Database-backed schema readiness (Master Development 17.5, Phase 04).
 *
 * Calls the read-only catalog function public.taxguard_schema_readiness (proposal 20261205130000) and classifies
 * the answer. Never creates or changes a record. Results carry fixed state codes and public object names only:
 * no SQL, row data, connection details or upstream error messages.
 */
export type SchemaReadinessState =
  | 'MISSING_CONFIGURATION' // no durable database client is configured
  | 'DATABASE_UNAVAILABLE' // the database did not answer (network, timeout, unexpected error)
  | 'SCHEMA_PROBE_NOT_INSTALLED' // proposal 20261205130000 is not applied: readiness cannot be verified
  | 'PERMISSION_DENIED' // the service role cannot run the probe or a required function
  | 'SCHEMA_INCOMPLETE' // a required function or table does not exist
  | 'UNSAFE_PRIVILEGES' // a required table lacks row-level security, or a client role can reach it directly
  | 'MISSING_MIGRATION' // a required migration version is not recorded in the migration history
  | 'OWNER_APPROVAL_MISSING' // set by the cutover gate when a required proposal is not owner-approved
  | 'VERIFIED';

export interface SchemaRequirement {
  functions: readonly string[];
  tables?: readonly string[];
  /** Migration or proposal versions (14 digits) that must be recorded in supabase_migrations.schema_migrations. */
  migrations?: readonly string[];
}

export interface SchemaReadiness { state: SchemaReadinessState; missing?: string[] }

export interface ReadinessRpcClient {
  rpc(name: string, args: Record<string, unknown>): PromiseLike<{ data: unknown; error: { code?: string; message?: string } | null }>;
}

const IDENT = /^[a-z_][a-z0-9_]{0,62}$/;
const VERSION = /^\d{14}$/;
export const SCHEMA_PROBE_FUNCTION = 'taxguard_schema_readiness';

function boundedTimeout(ms: number | undefined): number {
  return Number.isInteger(ms) && ms! >= 100 && ms! <= 15000 ? ms! : 5000;
}

function invalidRequirement(req: SchemaRequirement): boolean {
  const names = [...req.functions, ...(req.tables ?? [])];
  return names.length + (req.migrations?.length ?? 0) > 400 || names.some(n => !IDENT.test(n)) || (req.migrations ?? []).some(v => !VERSION.test(v));
}

type FunctionFacts = { exists?: boolean; serviceRoleExecute?: boolean; clientExecute?: boolean };
type TableFacts = { exists?: boolean; rowLevelSecurity?: boolean; clientAccess?: boolean };
type ProbeAnswer = { functions?: Record<string, FunctionFacts>; tables?: Record<string, TableFacts>; migrations?: Record<string, boolean>; history?: boolean };

/** Pure classification of a probe answer against a requirement. Exported for unit tests. */
export function classifyReadiness(req: SchemaRequirement, answer: ProbeAnswer): SchemaReadiness {
  const fns = answer.functions ?? {}, tables = answer.tables ?? {}, migs = answer.migrations ?? {};
  const absent = [
    ...req.functions.filter(f => fns[f]?.exists !== true),
    ...(req.tables ?? []).filter(t => tables[t]?.exists !== true),
  ];
  if (absent.length) return { state: 'SCHEMA_INCOMPLETE', missing: absent };
  const denied = req.functions.filter(f => fns[f]?.serviceRoleExecute !== true);
  if (denied.length) return { state: 'PERMISSION_DENIED', missing: denied };
  const unsafe = [
    ...req.functions.filter(f => fns[f]?.clientExecute !== false),
    ...(req.tables ?? []).filter(t => tables[t]?.rowLevelSecurity !== true || tables[t]?.clientAccess !== false),
  ];
  if (unsafe.length) return { state: 'UNSAFE_PRIVILEGES', missing: unsafe };
  const versions = req.migrations ?? [];
  if (versions.length) {
    if (answer.history !== true) return { state: 'MISSING_MIGRATION', missing: [...versions] };
    const unrecorded = versions.filter(v => migs[v] !== true);
    if (unrecorded.length) return { state: 'MISSING_MIGRATION', missing: unrecorded };
  }
  return { state: 'VERIFIED' };
}

/** Verifies one requirement with a bounded timeout. Fails closed on every error. */
export async function verifySchemaReadiness(client: ReadinessRpcClient | null, req: SchemaRequirement, options: { timeoutMs?: number } = {}): Promise<SchemaReadiness> {
  if (invalidRequirement(req)) throw new Error('SCHEMA_REQUIREMENT_INVALID');
  if (!client) return { state: 'MISSING_CONFIGURATION' };
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const call = Promise.resolve(client.rpc(SCHEMA_PROBE_FUNCTION, {
      p_functions: [...req.functions], p_tables: [...(req.tables ?? [])], p_migrations: [...(req.migrations ?? [])],
    }));
    const timeout = new Promise<'TIMEOUT'>(resolve => { timer = setTimeout(() => resolve('TIMEOUT'), boundedTimeout(options.timeoutMs)); });
    const result = await Promise.race([call, timeout]);
    if (result === 'TIMEOUT') return { state: 'DATABASE_UNAVAILABLE' };
    const { data, error } = result;
    if (error) {
      const code = String(error.code ?? '');
      // PostgREST PGRST202 / PostgreSQL 42883: the function does not exist (the proposal is not applied).
      if (code === 'PGRST202' || code === '42883') return { state: 'SCHEMA_PROBE_NOT_INSTALLED' };
      if (code === '42501') return { state: 'PERMISSION_DENIED', missing: [SCHEMA_PROBE_FUNCTION] };
      return { state: 'DATABASE_UNAVAILABLE' };
    }
    if (!data || typeof data !== 'object') return { state: 'DATABASE_UNAVAILABLE' };
    return classifyReadiness(req, data as ProbeAnswer);
  } catch {
    return { state: 'DATABASE_UNAVAILABLE' };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
