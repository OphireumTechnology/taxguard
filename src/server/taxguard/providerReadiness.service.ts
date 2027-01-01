/**
 * TaxGuard Provider Readiness Registry
 * Truthfully evaluates external provider statuses without exposing secrets.
 *
 * Tracks all 10 canonical infrastructure and service providers:
 * DATABASE, AUTHENTICATION, STORAGE, MALWARE_SCANNER, OCR, AI,
 * E_SIGNATURE, FILING, QUICKBOOKS, XERO.
 */

import {
  ProviderType,
  ProviderReadinessInfo,
  ProviderReadinessStatus,
} from './persistence.types';

export type DatabaseSchemaReadinessState =
  | 'DATABASE_UNAVAILABLE'
  | 'DATABASE_REACHABLE'
  | 'DATABASE_SCHEMA_INCOMPLETE'
  | 'DATABASE_MIGRATION_REQUIRED'
  | 'DATABASE_READY';

export interface DatabaseSchemaReadinessResult {
  state: DatabaseSchemaReadinessState;
  verifiedTablesCount: number;
  totalRequiredTables: number;
  registrationTablesVerified?: number;
  totalRegistrationTables?: number;
  registrationFunctionsVerified?: number;
  totalRegistrationFunctions?: number;
  registrationSchemaReady?: boolean;
  description: string;
  checkedAt: string;
}

const REQUIRED_CORE_TABLES = [
  'taxguard_tenants',
  'taxguard_cases',
  'taxguard_documents',
  'taxguard_durable_jobs',
  'taxguard_journal_entries',
  'taxguard_retention_policies',
] as const;

/**
 * Core tables the backend never reads directly: they are reached only through SECURITY DEFINER functions, and the
 * audited least-privilege grants (proposal 20261204120000) deliberately give service_role no direct access to them.
 * The catalog probe still requires them to exist, to have row-level security and to grant clients nothing; it does
 * not require a direct service_role SELECT, which would make readiness depend on a privilege the backend must not
 * need. (The fallback probe below cannot inspect the catalog and stays strict.)
 */
const RPC_ONLY_CORE_TABLES: ReadonlySet<string> = new Set([
  'taxguard_durable_jobs',
  'taxguard_journal_entries',
  'taxguard_retention_policies',
]);

const REQUIRED_REGISTRATION_TABLES = [
  'taxguard_identities',
  'taxguard_members',
  'taxguard_clients',
  'taxguard_sessions',
  'taxguard_client_id_sequence',
  'taxguard_users',
  'taxguard_registration_provisions',
  'taxguard_identity_verifications',
  'taxguard_onboarding_dossiers',
] as const;

const REQUIRED_REGISTRATION_RPCS: ReadonlyArray<{
  name: string;
  probeArgs: Record<string, unknown>;
  expectedProbeError: string;
}> = [
  {
    name: 'taxguard_provision_client_identity',
    probeArgs: { p_tenant: '', p_uid: '', p_email: '', p_name: '' },
    expectedProbeError: 'CLIENT_IDENTITY_INPUT_INVALID',
  },
  {
    name: 'taxguard_register_client_with_onboarding',
    probeArgs: { p_tenant: '', p_uid: '', p_email: '', p_name: '' },
    expectedProbeError: 'CLIENT_IDENTITY_INPUT_INVALID',
  },
  {
    name: 'taxguard_create_session',
    probeArgs: {
      p_tenant: '',
      p_uid: '',
      p_token_hash: '',
      p_auth_time: 0,
      p_expires_at: 0,
      p_aal: '',
      p_verified_factor_count: -1,
    },
    expectedProbeError: 'SESSION_INPUT_INVALID',
  },
  {
    name: 'taxguard_revoke_session',
    probeArgs: { p_tenant: '', p_token_hash: '' },
    expectedProbeError: 'SESSION_INPUT_INVALID',
  },
];

export class ProviderReadinessRegistry {
  private static mockOverrideStatuses?: Partial<Record<ProviderType, ProviderReadinessStatus>>;
  private static mockSchemaReadinessOverride?: DatabaseSchemaReadinessResult;

  /** Set testing overrides (for unit tests only) */
  static setTestingOverrides(
    overrides?: Partial<Record<ProviderType, ProviderReadinessStatus>>,
    schemaOverride?: DatabaseSchemaReadinessResult
  ) {
    this.mockOverrideStatuses = overrides;
    this.mockSchemaReadinessOverride = schemaOverride;
  }

  static getProviderStatus(type: ProviderType): ProviderReadinessInfo {
    const info = this.getConfigurationStatus(type);
    // Test evidence cannot commission a production dependency; credential presence is not a probe.
    if (process.env.NODE_ENV === 'test' && this.mockOverrideStatuses?.[type]) {
      return { ...info, verificationState: 'SYNTHETIC_TEST' };
    }
    return {
      ...info,
      isOperational: false,
      verificationState: info.status === 'CONFIGURED' ? 'CONFIGURATION_ONLY' : 'NOT_VERIFIED',
      description: info.status === 'CONFIGURED'
        ? `${type} configuration is present. Connectivity, scoped authority and operational commissioning have not been verified.`
        : info.description,
    };
  }

  private static getConfigurationStatus(type: ProviderType): ProviderReadinessInfo {
    if (type === 'MALWARE_SCANNER' && process.env.NODE_ENV === 'production') {
      return {
        provider: type,
        status: 'NOT_CONFIGURED',
        description: 'No verified production malware scanner transport is installed. Documents remain quarantined.',
        isOperational: false,
        lastChecked: new Date().toISOString(),
      };
    }

    if (process.env.NODE_ENV === 'test' && this.mockOverrideStatuses?.[type]) {
      const status = this.mockOverrideStatuses[type]!;
      return {
        provider: type,
        status,
        description: `Provider state overridden for verification: ${status}`,
        isOperational: status === 'CONFIGURED',
        lastChecked: new Date().toISOString(),
      };
    }

    switch (type) {
      case 'DATABASE': {
        const hasSupabase = Boolean(
          process.env.SUPABASE_URL &&
          process.env.SUPABASE_SERVICE_ROLE_KEY
        );
        const status: ProviderReadinessStatus = hasSupabase ? 'CONFIGURED' : 'NOT_CONFIGURED';
        return {
          provider: 'DATABASE',
          status,
          description: hasSupabase
            ? 'PostgreSQL / Supabase production database is provisioned and active.'
            : 'Production relational database is not configured.',
          isOperational: hasSupabase,
          lastChecked: new Date().toISOString(),
        };
      }

      case 'AUTHENTICATION': {
        const hasAuth = Boolean(
          process.env.SUPABASE_URL &&
          process.env.SUPABASE_SERVICE_ROLE_KEY
        );
        const status: ProviderReadinessStatus = hasAuth ? 'CONFIGURED' : 'NOT_CONFIGURED';
        return {
          provider: 'AUTHENTICATION',
          status,
          description: hasAuth
            ? 'Supabase Authentication & JWT Token Verification active.'
            : 'Production authentication provider is not configured.',
          isOperational: hasAuth,
          lastChecked: new Date().toISOString(),
        };
      }

      case 'STORAGE':
      case 'DOCUMENT_STORAGE': {
        const hasStorage = Boolean(
          process.env.SUPABASE_URL &&
          process.env.SUPABASE_SERVICE_ROLE_KEY
        );
        const status: ProviderReadinessStatus = hasStorage ? 'CONFIGURED' : 'NOT_CONFIGURED';
        return {
          provider: type,
          status,
          description: hasStorage
            ? 'Encrypted Supabase Storage vault is active.'
            : 'Production document storage vault is not configured.',
          isOperational: hasStorage,
          lastChecked: new Date().toISOString(),
        };
      }

      case 'MALWARE_SCANNER': {
        const status: ProviderReadinessStatus = 'NOT_CONFIGURED';
        return {
          provider: 'MALWARE_SCANNER',
          status,
          description: 'No verified malware scanner transport is installed. Documents remain quarantined.',
          isOperational: false,
          lastChecked: new Date().toISOString(),
        };
      }

      case 'OCR': {
        const hasOcr = Boolean(
          process.env.TAXGUARD_OCR_ENABLED === 'true' ||
          process.env.DOCUMENT_AI_PROCESSOR_ID ||
          process.env.GOOGLE_CLOUD_VISION_KEY
        );
        const status: ProviderReadinessStatus = hasOcr ? 'CONFIGURED' : 'NOT_CONFIGURED';
        return {
          provider: 'OCR',
          status,
          description: hasOcr
            ? 'High-precision document intelligence engine is active.'
            : 'Production OCR provider is not configured.',
          isOperational: hasOcr,
          lastChecked: new Date().toISOString(),
        };
      }

      case 'AI': {
        const hasAi = Boolean(
          process.env.OPENAI_API_KEY
        );
        const status: ProviderReadinessStatus = hasAi ? 'CONFIGURED' : 'NOT_CONFIGURED';
        return {
          provider: 'AI',
          status,
          description: hasAi
            ? 'Server-side reasoning model is available for advisory proposals.'
            : 'Server-side AI provider is not configured.',
          isOperational: hasAi,
          lastChecked: new Date().toISOString(),
        };
      }

      case 'E_SIGNATURE': {
        const hasSign = false;
        const status: ProviderReadinessStatus = hasSign ? 'CONFIGURED' : 'NOT_CONFIGURED';
        return {
          provider: 'E_SIGNATURE',
          status,
          description: hasSign
            ? 'Authorized e-signature provider is connected.'
            : 'No live e-signature transport is implemented. Stage 11 remains blocked even if vendor credentials are present.',
          isOperational: hasSign,
          lastChecked: new Date().toISOString(),
        };
      }

      case 'FILING': {
        const hasFiling = false;
        const status: ProviderReadinessStatus = hasFiling ? 'CONFIGURED' : 'NOT_CONFIGURED';
        return {
          provider: 'FILING',
          status,
          description: hasFiling
            ? 'Authorized IRS MeF filing transmitter is connected.'
            : 'No live filing transport is implemented. Stage 12 remains blocked even if transmitter credentials are present.',
          isOperational: hasFiling,
          lastChecked: new Date().toISOString(),
        };
      }

      case 'QUICKBOOKS': {
        const hasQbo = false;
        const status: ProviderReadinessStatus = hasQbo ? 'CONFIGURED' : 'NOT_CONFIGURED';
        return {
          provider: 'QUICKBOOKS',
          status,
          description: hasQbo
            ? 'QuickBooks Online OAuth connection credentials configured.'
            : 'No live QuickBooks transport is implemented; credentials alone do not enable synchronization.',
          isOperational: hasQbo,
          lastChecked: new Date().toISOString(),
        };
      }

      case 'XERO': {
        const hasXero = false;
        const status: ProviderReadinessStatus = hasXero ? 'CONFIGURED' : 'NOT_CONFIGURED';
        return {
          provider: 'XERO',
          status,
          description: hasXero
            ? 'Xero Accounting OAuth connection credentials configured.'
            : 'No live Xero transport is implemented; credentials alone do not enable synchronization.',
          isOperational: hasXero,
          lastChecked: new Date().toISOString(),
        };
      }
    }
  }

  static getAllProviderStatuses(): ProviderReadinessInfo[] {
    const providers: ProviderType[] = [
      'DATABASE',
      'AUTHENTICATION',
      'STORAGE',
      'MALWARE_SCANNER',
      'OCR',
      'AI',
      'E_SIGNATURE',
      'FILING',
      'QUICKBOOKS',
      'XERO',
    ];
    return providers.map((p) => this.getProviderStatus(p));
  }

  /**
   * Evaluates database schema readiness without leaking SQL, passwords, or connection URLs.
   * Verifies both the 6 core practice tables and the 9 critical identity/registration/session
   * tables plus the 4 canonical registration/session RPC functions when the client supports RPC.
   * Fails closed with DATABASE_SCHEMA_INCOMPLETE if any critical registration table, RPC, or
   * service_role permission is missing.
   */
  static async checkDatabaseSchemaReadiness(clientInstance?: any): Promise<DatabaseSchemaReadinessResult> {
    if (process.env.NODE_ENV === 'test' && this.mockSchemaReadinessOverride) {
      return { ...this.mockSchemaReadinessOverride };
    }

    const now = new Date().toISOString();
    const hasSupabaseConfig = Boolean(
      process.env.SUPABASE_URL &&
      process.env.SUPABASE_SERVICE_ROLE_KEY
    );

    if (!hasSupabaseConfig && !clientInstance) {
      return {
        state: 'DATABASE_UNAVAILABLE',
        verifiedTablesCount: 0,
        totalRequiredTables: REQUIRED_CORE_TABLES.length,
        registrationTablesVerified: 0,
        totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
        registrationFunctionsVerified: 0,
        totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
        registrationSchemaReady: false,
        description: 'Database connection parameters not configured in runtime environment.',
        checkedAt: now,
      };
    }

    const controller = new AbortController();
    let timeout: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<never>((_resolve, reject) => {
      timeout = setTimeout(() => {
        controller.abort();
        reject(new Error('READINESS_TIMEOUT'));
      }, 5000);
    });
    // Attach a rejection handler immediately, including while the client module resolves.
    void deadline.catch(() => undefined);
    try {
      let client = clientInstance;
      if (!client) {
        const { getSupabaseAdmin, isSupabaseServerConfigured } = await import('../supabase');
        if (!isSupabaseServerConfigured()) {
          return {
            state: 'DATABASE_UNAVAILABLE',
            verifiedTablesCount: 0,
            totalRequiredTables: REQUIRED_CORE_TABLES.length,
            registrationTablesVerified: 0,
            totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
            registrationFunctionsVerified: 0,
            totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
            registrationSchemaReady: false,
            description: 'Supabase server credentials not configured.',
            checkedAt: now,
          };
        }
        client = getSupabaseAdmin();
      }

      const isNetworkMessage = (msg: string) =>
        msg.includes('fetch failed') || msg.includes('network') || msg.includes('econnrefused') || msg.includes('etimedout');

      // Section 19: Prefer the read-only catalog probe (20261205130000_taxguard_schema_readiness_probe.sql)
      // when installed so readiness checks inspect pg_proc/pg_class privileges and RLS directly without
      // invoking write paths or accepting arbitrary exceptions.
      if (typeof client.rpc === 'function') {
        try {
          let catalogReq = client.rpc('taxguard_schema_readiness', {
            p_functions: REQUIRED_REGISTRATION_RPCS.map((f) => f.name),
            p_tables: [...REQUIRED_CORE_TABLES, ...REQUIRED_REGISTRATION_TABLES],
            p_migrations: [],
          });
          if (typeof catalogReq?.abortSignal === 'function') {
            catalogReq = catalogReq.abortSignal(controller.signal);
          }
          const catalogRes = await Promise.race([catalogReq, deadline]);
          if (!catalogRes?.error && catalogRes?.data && typeof catalogRes.data === 'object') {
            const payload = catalogRes.data as {
              functions?: Record<string, { exists?: boolean; serviceRoleExecute?: boolean; clientExecute?: boolean }>;
              tables?: Record<string, { exists?: boolean; rowLevelSecurity?: boolean; serviceRoleSelect?: boolean; clientAccess?: boolean }>;
            };
            if (payload.functions && payload.tables) {
              const tableOk = (t: string) => {
                const entry = payload.tables?.[t];
                return Boolean(
                  entry?.exists === true &&
                  entry?.rowLevelSecurity === true &&
                  (entry?.serviceRoleSelect === true || RPC_ONLY_CORE_TABLES.has(t)) &&
                  entry?.clientAccess === false
                );
              };
              const fnOk = (fnName: string) => {
                const entry = payload.functions?.[fnName];
                return Boolean(
                  entry?.exists === true &&
                  entry?.serviceRoleExecute === true &&
                  entry?.clientExecute === false
                );
              };
              const coreVerified = REQUIRED_CORE_TABLES.filter(tableOk).length;
              const regTablesVerified = REQUIRED_REGISTRATION_TABLES.filter(tableOk).length;
              const regFnsVerified = REQUIRED_REGISTRATION_RPCS.filter((f) => fnOk(f.name)).length;
              const regReady =
                regTablesVerified === REQUIRED_REGISTRATION_TABLES.length &&
                regFnsVerified === REQUIRED_REGISTRATION_RPCS.length;
              const allReady = coreVerified === REQUIRED_CORE_TABLES.length && regReady;
              return {
                state:
                  coreVerified === 0 && regTablesVerified === 0
                    ? 'DATABASE_MIGRATION_REQUIRED'
                    : allReady
                      ? 'DATABASE_READY'
                      : 'DATABASE_SCHEMA_INCOMPLETE',
                verifiedTablesCount: coreVerified,
                totalRequiredTables: REQUIRED_CORE_TABLES.length,
                registrationTablesVerified: regTablesVerified,
                totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
                registrationFunctionsVerified: regFnsVerified,
                totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
                registrationSchemaReady: regReady,
                description: allReady
                  ? 'Read-only catalog probe verified core tables, registration/identity tables, RLS, least-privilege grants, and all 4 registration/session RPCs.'
                  : `Read-only catalog probe reported incomplete schema or unsafe privileges (${coreVerified}/${REQUIRED_CORE_TABLES.length} core, ${regTablesVerified}/${REQUIRED_REGISTRATION_TABLES.length} registration tables, ${regFnsVerified}/${REQUIRED_REGISTRATION_RPCS.length} registration RPCs).`,
                checkedAt: now,
              };
            }
          }
        } catch {
          // If catalog probe is not installed or throws, fall through to strict per-table/per-RPC fallback below.
        }
      }

      const probeTable = async (table: string): Promise<'ok' | 'missing_or_denied' | 'unavailable'> => {
        try {
          let request = client
            .from(table)
            .select('*', { head: true });
          if (typeof request.abortSignal === 'function') request = request.abortSignal(controller.signal);
          const { error } = await Promise.race([request, deadline]);
          if (!error) return 'ok';
          const msg = String(error.message || '').toLowerCase();
          if (isNetworkMessage(msg)) return 'unavailable';
          return 'missing_or_denied';
        } catch (tableErr: any) {
          if (controller.signal.aborted) throw tableErr;
          const msg = String(tableErr?.message || '').toLowerCase();
          if (isNetworkMessage(msg)) return 'unavailable';
          return 'missing_or_denied';
        }
      };

      let verifiedCount = 0;
      let missingCoreTable = false;

      for (const table of REQUIRED_CORE_TABLES) {
        const outcome = await probeTable(table);
        if (outcome === 'unavailable') {
          return {
            state: 'DATABASE_UNAVAILABLE',
            verifiedTablesCount: verifiedCount,
            totalRequiredTables: REQUIRED_CORE_TABLES.length,
            registrationTablesVerified: 0,
            totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
            registrationFunctionsVerified: 0,
            totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
            registrationSchemaReady: false,
            description: 'Database server is unreachable or offline.',
            checkedAt: now,
          };
        }
        if (outcome === 'ok') {
          verifiedCount += 1;
        } else {
          missingCoreTable = true;
        }
      }

      let registrationTablesVerified = 0;
      let missingRegistrationObject = false;

      for (const table of REQUIRED_REGISTRATION_TABLES) {
        const outcome = await probeTable(table);
        if (outcome === 'unavailable') {
          return {
            state: 'DATABASE_UNAVAILABLE',
            verifiedTablesCount: verifiedCount,
            totalRequiredTables: REQUIRED_CORE_TABLES.length,
            registrationTablesVerified,
            totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
            registrationFunctionsVerified: 0,
            totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
            registrationSchemaReady: false,
            description: 'Database server is unreachable or offline.',
            checkedAt: now,
          };
        }
        if (outcome === 'ok') {
          registrationTablesVerified += 1;
        } else {
          missingRegistrationObject = true;
        }
      }

      const supportsRpcProbe = typeof client.rpc === 'function';
      let registrationFunctionsVerified = 0;

      if (!supportsRpcProbe) {
        // MR12-001: Fail closed when the database client cannot execute RPC probes.
        missingRegistrationObject = true;
      } else {
        for (const fn of REQUIRED_REGISTRATION_RPCS) {
          try {
            let rpcRequest = client.rpc(fn.name, fn.probeArgs);
            if (typeof rpcRequest?.abortSignal === 'function') {
              rpcRequest = rpcRequest.abortSignal(controller.signal);
            }
            const { error } = await Promise.race([rpcRequest, deadline]);
            const errCode = String(error?.code || '').toUpperCase();
            const errMessage = String(error?.message || '');
            // MR12-002: Only accept the exact expected P0001 input-validation error.
            // Never accept a silent null error on empty invalid input or unrelated P0001 exceptions.
            if (error && errCode === 'P0001' && errMessage.includes(fn.expectedProbeError)) {
              registrationFunctionsVerified += 1;
            } else if (error) {
              const msg = errMessage.toLowerCase();
              if (isNetworkMessage(msg)) {
                return {
                  state: 'DATABASE_UNAVAILABLE',
                  verifiedTablesCount: verifiedCount,
                  totalRequiredTables: REQUIRED_CORE_TABLES.length,
                  registrationTablesVerified,
                  totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
                  registrationFunctionsVerified,
                  totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
                  registrationSchemaReady: false,
                  description: 'Database server is unreachable or offline.',
                  checkedAt: now,
                };
              }
              missingRegistrationObject = true;
            } else {
              // Empty invalid probe args succeeded unexpectedly — RPC input validation is broken.
              missingRegistrationObject = true;
            }
          } catch (rpcErr: any) {
            if (controller.signal.aborted) throw rpcErr;
            const msg = String(rpcErr?.message || '').toLowerCase();
            if (isNetworkMessage(msg)) {
              return {
                state: 'DATABASE_UNAVAILABLE',
                verifiedTablesCount: verifiedCount,
                totalRequiredTables: REQUIRED_CORE_TABLES.length,
                registrationTablesVerified,
                totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
                registrationFunctionsVerified,
                totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
                registrationSchemaReady: false,
                description: 'Database connection failed during RPC verification.',
                checkedAt: now,
              };
            }
            missingRegistrationObject = true;
          }
        }
      }

      const registrationSchemaReady =
        !missingRegistrationObject &&
        registrationTablesVerified === REQUIRED_REGISTRATION_TABLES.length &&
        registrationFunctionsVerified === REQUIRED_REGISTRATION_RPCS.length;

      if ((missingCoreTable || missingRegistrationObject) && verifiedCount === 0 && registrationTablesVerified === 0) {
        return {
          state: 'DATABASE_MIGRATION_REQUIRED',
          verifiedTablesCount: 0,
          totalRequiredTables: REQUIRED_CORE_TABLES.length,
          registrationTablesVerified: 0,
          totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
          registrationFunctionsVerified,
          totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
          registrationSchemaReady: false,
          description: 'Database is reachable but schema migrations have not been applied.',
          checkedAt: now,
        };
      }

      if (missingCoreTable || verifiedCount < REQUIRED_CORE_TABLES.length || !registrationSchemaReady) {
        return {
          state: 'DATABASE_SCHEMA_INCOMPLETE',
          verifiedTablesCount: verifiedCount,
          totalRequiredTables: REQUIRED_CORE_TABLES.length,
          registrationTablesVerified,
          totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
          registrationFunctionsVerified,
          totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
          registrationSchemaReady: false,
          description: `Schema or permissions are incomplete. Verified ${verifiedCount}/${REQUIRED_CORE_TABLES.length} core tables, ${registrationTablesVerified}/${REQUIRED_REGISTRATION_TABLES.length} registration tables, and ${registrationFunctionsVerified}/${REQUIRED_REGISTRATION_RPCS.length} registration functions.`,
          checkedAt: now,
        };
      }

      return {
        state: 'DATABASE_READY',
        verifiedTablesCount: verifiedCount,
        totalRequiredTables: REQUIRED_CORE_TABLES.length,
        registrationTablesVerified,
        totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
        registrationFunctionsVerified,
        totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
        registrationSchemaReady: true,
        description: 'Core practice tables, critical registration/identity tables, and canonical registration/session RPCs are reachable.',
        checkedAt: now,
      };
    } catch {
      return {
        state: 'DATABASE_UNAVAILABLE',
        verifiedTablesCount: 0,
        totalRequiredTables: REQUIRED_CORE_TABLES.length,
        registrationTablesVerified: 0,
        totalRegistrationTables: REQUIRED_REGISTRATION_TABLES.length,
        registrationFunctionsVerified: 0,
        totalRegistrationFunctions: REQUIRED_REGISTRATION_RPCS.length,
        registrationSchemaReady: false,
        description: 'Database readiness check encountered an unexpected connectivity issue.',
        checkedAt: now,
      };
    } finally {
      if (timeout !== undefined) clearTimeout(timeout);
      controller.abort();
    }
  }
}
