import type { AICaseScope } from '../../../ai/types';
import { governanceDatabaseTarget } from '../governance/productionGovernance';
import { PgGovernanceDatabase, type TransactionalSql } from '../governance/SqlGovernanceStore';
import { Pool, type PoolConfig } from 'pg';
import { postgresPoolConfig } from '../../taxguard/postgresPool';
import { SqlWorkforceStore } from './sqlWorkforceStore';
import {
  WorkforceError,
  type AuthorizedDocumentEvidence,
  type KillSwitchState,
  type OcrProviderConfig,
  type SyntheticStagingPermissionConfig,
  type WorkforceActor,
  type CaseDocumentChoice,
  type PreparationFacts,
  type ReturnFacts,
  type WorkforceCaseRecord,
  type WorkforceEnvironment,
  type WorkforceStaffRole,
  type WorkforceStore,
} from './contracts';

const VALID_ROLES = new Set<WorkforceStaffRole>([
  'accountant',
  'bookkeeper',
  'reviewer',
  'senior_reviewer',
  'cpa',
  'ea',
  'operations',
  'practice_manager',
  'compliance',
  'admin',
  'super_admin',
]);

/**
 * The connections of the agents: encrypted and verified, except for a database on this computer outside production, and
 * with a limit for connecting and for every answer. Unusable settings answer "unavailable" and never show their value.
 */
export function createWorkforcePool(env: NodeJS.ProcessEnv = process.env): Pool {
  let config: PoolConfig;
  try {
    // Outside production the local database of the governance settings serves the agents too, so that both use the same one.
    const url = env.DATABASE_URL ?? (env.NODE_ENV === 'production' ? undefined : governanceDatabaseTarget(env)?.url);
    const address = new URL(url ?? ''), local = env.NODE_ENV !== 'production' && ['127.0.0.1', 'localhost', '[::1]'].includes(address.hostname);
    if (local && address.search) throw new Error('The query of a local address could lead to another computer');
    const { ssl, connectionString, ...limits } = postgresPoolConfig(local ? { ...env, DATABASE_URL: 'postgresql://local:local@localhost/local' } : env);
    config = { ...limits, connectionString: local ? url : connectionString, ssl: local ? false : ssl, max: 10, application_name: 'taxguard-workforce' };
  } catch { throw new WorkforceError('WORKFORCE_DATABASE_UNAVAILABLE', 503); }
  const pool = new Pool(config);
  // Without a listener, the loss of one idle connection would stop the whole server.
  pool.on('error', () => console.warn('AI_WORKFORCE_DATABASE_UNAVAILABLE'));
  return pool;
}

let sharedPool: Pool | null = null;
function getConfiguredPool(): Pool {
  sharedPool ??= createWorkforcePool();
  return sharedPool;
}

/** An unknown status is an error, never "satisfied". */
function collectionStatus(row: { status: string; min_documents: number; confirmed: number; refused: number; waiting: number }): string {
  if (row.status === 'WAIVED') return 'WAIVED';
  if (row.status === 'CANCELLED') return 'NOT_APPLICABLE';
  if (!['OPEN', 'SUBMITTED', 'FULFILLED'].includes(row.status)) throw new WorkforceError('INVALID_COLLECTION_MANIFEST', 409);
  if (row.confirmed >= row.min_documents) return row.status === 'FULFILLED' ? 'SATISFIED' : 'NEEDS_REVIEW';
  if (row.status === 'FULFILLED') return 'INVALID';
  if (row.waiting > 0) return 'NEEDS_REVIEW';
  return row.refused > 0 ? 'REJECTED' : 'REQUESTED';
}

/**
 * Production PostgreSQL-backed WorkforceEnvironment.
 * Fails closed with 503 WORKFORCE_DATABASE_UNAVAILABLE when DATABASE_URL is not configured.
 * Never returns mock data, never enables A10 live decision recording unless explicitly configured
 * in non-production staging with TAXGUARD_ALLOW_A10_SYNTHETIC_STAGING_DECISIONS=true.
 */
export class PgWorkforceEnvironment implements WorkforceEnvironment {
  constructor(
    private readonly db: TransactionalSql,
    private readonly resolveSession: (token: string) => Promise<{ uid: string; tenant_id: string } | null>,
  ) {}

  async verifyActor(token: string): Promise<WorkforceActor | null> {
    if (!token || !token.trim()) return null;
    const identity = await this.resolveSession(token);
    if (!identity) return null;
    return this.db.transaction(async sql => {
      const row = (
        await sql.query<{
          uid: string;
          tenant_id: string;
          role: string;
          status: string;
          credential_verified: boolean;
        }>(
          `SELECT uid, tenant_id, role, status, credential_verified
           FROM taxguard_members
           WHERE tenant_id = $1 AND uid = $2
           LIMIT 1`,
          [identity.tenant_id, identity.uid],
        )
      ).rows[0];
      if (!row || !VALID_ROLES.has(row.role as WorkforceStaffRole)) return null;
      return {
        uid: row.uid,
        tenant_id: row.tenant_id,
        role: row.role as WorkforceStaffRole,
        status: row.status === 'active' ? 'active' : 'inactive',
        credential_verified: row.credential_verified === true,
      };
    });
  }

  async loadCase(tenantId: string, scope: AICaseScope): Promise<WorkforceCaseRecord | null> {
    return this.db.transaction(async sql => {
      const row = (
        await sql.query<any>(
          `SELECT id AS case_record_id, tenant_id, client_id, case_id AS tax_case_id,
                  tax_year, engagement_id, active_stage, status, preparer_uid, reviewer_uid, client_uid
           FROM taxguard_cases
           WHERE tenant_id = $1 AND client_id = $2 AND case_id = $3 AND tax_year = $4
           LIMIT 1`,
          [tenantId, scope.client_id, scope.tax_case_id, scope.tax_year],
        )
      ).rows[0];
      return row ?? null;
    });
  }

  /**
   * What the practice asked the client for (taxguard_doc_requests) and whether it is really there. A request counts as
   * satisfied only while enough of its linked documents are verified, clean and have a checksum: the stored status alone
   * is not trusted. Nothing here is written.
   */
  async loadCollectionManifest(record: WorkforceCaseRecord) {
    return this.db.transaction(async sql => {
      const { rows } = await sql.query<{ request_id: string | null; category: string; required: boolean; status: string;
        row_version: number; min_documents: number; confirmed: number; refused: number; waiting: number }>(
        `SELECT r.request_id, r.category, r.required, r.status, r.row_version, r.min_documents, n.confirmed, n.refused, n.waiting
         FROM taxguard_cases c
         LEFT JOIN taxguard_doc_requests r ON r.tenant_id = c.tenant_id AND r.client_id = c.client_id
           AND r.engagement_id = c.engagement_id AND r.tax_year = c.tax_year
         LEFT JOIN LATERAL (
           SELECT count(*) FILTER (WHERE d.status IN ('VERIFIED','SUPERSEDED') AND d.quarantine_status = 'CLEAN' AND d.hash ~ '^[0-9a-f]{64}$')::int AS confirmed,
                  count(*) FILTER (WHERE d.status IN ('REJECTED','REPLACEMENT_REQUESTED','REJECTED_MALWARE'))::int AS refused,
                  count(*) FILTER (WHERE d.status IN ('UPLOAD_PENDING','SCAN_PENDING','PENDING_REVIEW'))::int AS waiting
           FROM taxguard_doc_request_links l
           JOIN taxguard_documents d ON d.tenant_id = l.tenant_id AND d.client_id = l.client_id
             AND d.document_id = l.document_id AND d.version = l.version
             AND d.engagement_id = r.engagement_id AND d.tax_year = r.tax_year
           WHERE l.tenant_id = r.tenant_id AND l.client_id = r.client_id AND l.request_id = r.request_id
         ) n ON true
         WHERE c.id = $1 AND c.tenant_id = $2 AND c.client_id = $3 AND c.case_id = $4 AND c.tax_year = $5
           AND c.engagement_id = $6 AND c.active_stage = $7
         ORDER BY r.request_id LIMIT 501`,
        [record.case_record_id, record.tenant_id, record.client_id, record.tax_case_id, record.tax_year,
          record.engagement_id, record.active_stage],
      );
      // No row at all: the case moved on or changed hands since it was read. One row without a request: nothing was asked for.
      if (!rows.length) throw new WorkforceError('COLLECTION_SCOPE_MISMATCH', 409);
      if (rows.length > 500) throw new WorkforceError('INVALID_COLLECTION_MANIFEST', 409);
      const requests = rows.filter(row => row.request_id !== null);
      const requirements = requests.map(row => ({
        requirementId: `${row.category}:${row.request_id}`, engagementId: record.engagement_id, taxYear: record.tax_year,
        requirementLevel: row.required ? 'REQUIRED' : 'OPTIONAL', status: collectionStatus(row),
      }));
      return { manifestId: 'requests-' + record.case_record_id,
        manifestVersion: Math.max(1, requests.reduce((sum, row) => sum + Number(row.row_version), 0)),
        engagementId: record.engagement_id, clientId: record.client_id, taxYear: record.tax_year, requirements };
    });
  }

  /** Read-only stage-entry, assigned member and active task evidence from an exact current case. */
  async loadTaskFacts(record: WorkforceCaseRecord, selection: import('./taskEvidence').TaskSelection): Promise<import('./taskEvidence').TaskFacts | null> {
    return this.db.transaction(async sql => {
      const available = (await sql.query<{ present: boolean }>(`SELECT to_regclass('public.taxguard_case_stage_events') IS NOT NULL
        AND to_regclass('public.taxguard_practice_tasks') IS NOT NULL AS present`, [])).rows[0]?.present;
      if (available !== true) return null;
      const { rows } = await sql.query<import('./taskEvidence').TaskFacts>(`
        WITH scoped_case AS (
          SELECT c.* FROM public.taxguard_cases c
          JOIN public.taxguard_clients cl ON cl.tenant_id=c.tenant_id AND cl.client_id=c.client_id AND cl.status='active'
          JOIN public.taxguard_engagements en ON en.tenant_id=c.tenant_id AND en.client_id=c.client_id AND en.engagement_id=c.engagement_id AND en.status='active'
          JOIN public.taxguard_tax_years y ON y.tenant_id=c.tenant_id AND y.client_id=c.client_id AND y.engagement_id=c.engagement_id AND y.tax_year=c.tax_year AND y.status='active'
          WHERE c.id=$1 AND c.tenant_id=$2 AND c.client_id=$3 AND c.case_id=$4 AND c.tax_year=$5
            AND c.engagement_id=$6 AND c.active_stage=$7 AND c.preparer_uid=$8 AND c.reviewer_uid=$9 AND c.client_uid=$10
            AND c.status='ACTIVE'
        )
        SELECT (SELECT CASE WHEN count(*)=1 THEN (jsonb_agg(jsonb_build_object('event_id',e.event_id::text,'action',e.action,
                       'from_stage',e.from_stage,'to_stage',e.to_stage)) -> 0) ELSE NULL END
                FROM public.taxguard_case_stage_events e WHERE e.tenant_id=c.tenant_id AND e.case_id=c.case_id
                 AND e.action IN ('CREATED','ADVANCED','RETURNED')
                 AND e.created_at=(SELECT max(latest.created_at) FROM public.taxguard_case_stage_events latest
                      WHERE latest.tenant_id=c.tenant_id AND latest.case_id=c.case_id AND latest.action IN ('CREATED','ADVANCED','RETURNED'))) AS event,
          COALESCE((SELECT jsonb_agg(jsonb_build_object('uid',m.uid,'case_role',a.role,'role',m.role) ORDER BY a.role)
            FROM public.taxguard_case_assignments a JOIN public.taxguard_members m ON m.tenant_id=a.tenant_id AND m.uid=a.uid
            WHERE a.tenant_id=c.tenant_id AND a.case_id=c.case_id AND a.active AND a.assigned_at<=now() AND m.status='active'
              AND ((a.role='preparer' AND a.uid=c.preparer_uid) OR (a.role='reviewer' AND a.uid=c.reviewer_uid))
              AND EXISTS (SELECT 1 FROM public.taxguard_staff_assignments s WHERE s.tenant_id=c.tenant_id AND s.client_id=c.client_id
                AND s.engagement_id=c.engagement_id AND s.tax_year=c.tax_year AND s.user_id=a.uid AND s.role=a.role
                AND s.status='ACTIVE' AND s.effective_from<=now() AND (s.effective_to IS NULL OR s.effective_to>now()))), '[]'::jsonb) AS members,
          (SELECT count(*)::int FROM public.taxguard_practice_tasks t WHERE t.tenant_id=c.tenant_id AND t.client_id=c.client_id
            AND t.case_id=c.case_id AND (t.engagement_id=c.engagement_id OR t.engagement_id IS NULL) AND (t.tax_year=c.tax_year OR t.tax_year IS NULL)
            AND t.status NOT IN ('COMPLETED','CANCELLED')
            AND (lower(btrim(regexp_replace(t.title,'[[:space:]]+',' ','g')))=lower($11::text) OR ($12::text IS NOT NULL AND upper(t.task_type)=$12::text))) AS duplicate_count
        FROM scoped_case c`, [record.case_record_id, record.tenant_id, record.client_id, record.tax_case_id, record.tax_year,
        record.engagement_id, record.active_stage, record.preparer_uid, record.reviewer_uid, record.client_uid, selection.title, selection.kind]);
      if (rows.length !== 1) throw new WorkforceError('TASK_SCOPE_CHANGED', 409);
      return rows[0];
    });
  }

  async listCaseDocuments(record: WorkforceCaseRecord): Promise<readonly CaseDocumentChoice[]> {
    const eligible = `FROM taxguard_cases c
      JOIN taxguard_documents d ON d.tenant_id = c.tenant_id AND d.client_id = c.client_id AND d.tax_year = c.tax_year
        AND (d.case_id = c.case_id OR (d.case_id IS NULL AND d.engagement_id = c.engagement_id))
      WHERE c.id = $1 AND c.tenant_id = $2 AND c.client_id = $3 AND c.case_id = $4 AND c.tax_year = $5
        AND d.status IN ('VERIFIED','RELEASED') AND d.quarantine_status = 'CLEAN' AND d.hash ~ '^[0-9a-f]{64}$'`;
    const values = [record.case_record_id, record.tenant_id, record.client_id, record.tax_case_id, record.tax_year];
    for (let attempt = 1; ; attempt++) {
      try {
        return await this.db.transaction(async sql => {
          await sql.query(
            `INSERT INTO ai_evidence_sources (tenant_id, client_id, tax_case_id, tax_year, case_record_id, evidence_type,
               document_record_id, document_version, source_reference, source_hash)
             SELECT c.tenant_id, c.client_id, c.case_id, c.tax_year, c.id, 'DOCUMENT', d.id, d.version, d.document_id, d.hash ${eligible}
             ON CONFLICT (case_record_id, document_record_id, document_version) WHERE evidence_type = 'DOCUMENT' DO NOTHING`, values);
          return (await sql.query<CaseDocumentChoice>(
            `SELECT e.source_id, d.document_id, d.version AS document_version, COALESCE(d.file_name, d.document_id) AS file_name, d.category
             ${eligible.replace('WHERE c.id', "JOIN ai_evidence_sources e ON e.case_record_id = c.id AND e.document_record_id = d.id AND e.document_version = d.version WHERE c.id")}
             ORDER BY d.created_at, d.document_id, d.version LIMIT 200`, values)).rows;
        });
      } catch (error) {
        // Somebody opened the same list at the same moment. The transaction left nothing behind.
        if ((error as { code?: string })?.code !== '40001' || attempt === 3) throw error;
      }
    }
  }

  async isStaffAssigned(actor: WorkforceActor, caseRecord: WorkforceCaseRecord): Promise<boolean> {
    return this.db.transaction(async sql => {
      const caseRole =
        actor.role === 'accountant'
          ? 'preparer'
          : actor.role === 'reviewer' || actor.role === 'senior_reviewer'
            ? 'reviewer'
            : actor.role;
      const rows = (
        await sql.query<{ id: string }>(
          `SELECT a.id
           FROM taxguard_case_assignments a
           JOIN taxguard_staff_assignments s
             ON s.tenant_id = a.tenant_id AND s.user_id = a.uid
           JOIN taxguard_clients cl
             ON cl.tenant_id = s.tenant_id AND cl.client_id = s.client_id
           WHERE a.tenant_id = $1 AND a.case_id = $2 AND a.uid = $3 AND a.active AND a.assigned_at <= now()
             AND s.client_id = $4 AND s.engagement_id = $5 AND s.tax_year = $6
             AND s.role IN ($7, $8) AND s.status = 'ACTIVE'
             AND s.effective_from <= now() AND (s.effective_to IS NULL OR s.effective_to > now())
             AND cl.status = 'active'
           LIMIT 1`,
          [
            actor.tenant_id,
            caseRecord.tax_case_id,
            actor.uid,
            caseRecord.client_id,
            caseRecord.engagement_id,
            caseRecord.tax_year,
            caseRole,
            actor.role,
          ],
        )
      ).rows;
      return rows.length > 0;
    });
  }

  /** Counts only. A table that a database does not have yet answers null, never 0: unknown is not "nothing open". */
  async loadPreparationFacts(record: WorkforceCaseRecord, withReturns = false): Promise<PreparationFacts> {
    return this.db.transaction(async sql => {
      const there = (await sql.query<{ points: boolean; runs: boolean }>(
        `SELECT to_regclass('public.taxguard_case_exceptions') IS NOT NULL AS points, to_regclass('public.taxguard_tax_calc_runs') IS NOT NULL AS runs`, [])).rows[0];
      const count = async (text: string) => Number((await sql.query<{ n: number }>(text, [record.tenant_id, record.tax_case_id])).rows[0].n);
      const facts: PreparationFacts = {
        open_points: there?.points ? await count(`SELECT count(*)::int AS n FROM public.taxguard_case_exceptions WHERE tenant_id = $1 AND case_id = $2 AND status <> 'CLOSED'`) : null,
        approved_calculations: there?.runs ? await count(`SELECT count(*)::int AS n FROM public.taxguard_tax_calc_runs WHERE tenant_id = $1 AND case_id = $2 AND status = 'REVIEW_APPROVED'`) : null,
      };
      if (!withReturns) return facts;
      // The functions of the database itself decide what is still current, so this check and the release gate cannot differ.
      const kept = (await sql.query<{ diagnostics: boolean; returns: boolean; signatures: boolean }>(
        `SELECT to_regclass('public.taxguard_case_diagnostics') IS NOT NULL AS diagnostics,
                to_regprocedure('public.taxguard_tax_return_signature_status(text,uuid)') IS NOT NULL AS returns,
                to_regprocedure('public.taxguard_external_attested_ids(text,uuid,text,integer)') IS NOT NULL AS signatures`, [])).rows[0];
      const serious = kept?.diagnostics ? await count(
        `SELECT count(*)::int AS n FROM public.taxguard_case_diagnostics d WHERE d.tenant_id = $1 AND d.case_id = $2 AND d.status <> 'CLEARED' AND d.severity IN ('BLOCKING','ERROR')` +
        (kept.returns ? ` AND (d.affected_type <> 'RETURN_VERSION' OR EXISTS (SELECT 1 FROM public.taxguard_tax_return_versions v
          WHERE v.tenant_id = d.tenant_id AND v.return_version_id::text = d.affected_id AND v.status <> 'SUPERSEDED'))` : '')) : null;
      if (!kept?.returns) return { ...facts, serious_diagnostics: serious, returns: null };
      const row = (await sql.query<ReturnFacts>(
        `WITH r AS (
           SELECT v.tenant_id, v.status, public.taxguard_tax_return_readiness_eval(v.tenant_id, v.return_version_id) AS ready,
                  public.taxguard_tax_return_final_status(v.tenant_id, v.return_version_id) AS final,
                  public.taxguard_tax_return_signature_status(v.tenant_id, v.return_version_id) AS package
           FROM public.taxguard_tax_return_versions v WHERE v.tenant_id = $1 AND v.case_id = $2 AND v.status <> 'SUPERSEDED')
         SELECT count(*)::int AS current, (count(*) FILTER (WHERE status = 'APPROVED'))::int AS approved,
                (count(*) FILTER (WHERE (ready->>'ready')::boolean))::int AS quality_passed,
                (count(*) FILTER (WHERE (final->>'current')::boolean AND final->'decision'->>'outcome' = 'AUTHORIZED'))::int AS authorized,
                (count(*) FILTER (WHERE (package->>'current')::boolean))::int AS released,
                ${kept.signatures ? `(count(*) FILTER (WHERE (package->>'current')::boolean AND (SELECT c.enabled AND cardinality(public.taxguard_external_attested_ids(
                  r.tenant_id, (package->'package'->>'packageId')::uuid, c.provider_id, c.config_version)) >= jsonb_array_length(package->'package'->'signerUids')
                  FROM public.taxguard_external_commission(r.tenant_id, 'SIGNATURE') c)))::int` : 'NULL::int'} AS signed
         FROM r`, [record.tenant_id, record.tax_case_id])).rows[0];
      return { ...facts, serious_diagnostics: serious, returns: { current: row.current, approved: row.approved, quality_passed: row.quality_passed,
        authorized: row.authorized, released: row.released, signed: row.signed } };
    });
  }

  async loadEvidence(
    tenantId: string,
    scope: AICaseScope,
    sourceIds: readonly string[],
  ): Promise<readonly AuthorizedDocumentEvidence[]> {
    if (sourceIds.length === 0) return [];
    return this.db.transaction(async sql => {
      const rows = (
        await sql.query<any>(
          `SELECT e.source_id, e.document_record_id, d.version AS document_version,
                  d.hash AS source_hash, d.status AS document_status, d.quarantine_status,
                  d.tenant_id, d.client_id, c.case_id AS tax_case_id, d.tax_year
           FROM ai_evidence_sources e
           JOIN taxguard_documents d ON d.id = e.document_record_id
           JOIN taxguard_cases c ON c.id = e.case_record_id AND c.tenant_id = e.tenant_id AND c.case_id = e.tax_case_id
           WHERE e.source_id = ANY($1::uuid[])
             AND e.tenant_id = $2 AND e.client_id = $3 AND e.tax_case_id = $4 AND e.tax_year = $5
             AND d.tenant_id = e.tenant_id AND d.client_id = e.client_id
             AND (d.case_id = c.case_id OR (d.case_id IS NULL AND d.engagement_id = c.engagement_id)) AND d.tax_year = e.tax_year
           ORDER BY e.source_id LIMIT 50`,
          [sourceIds, tenantId, scope.client_id, scope.tax_case_id, scope.tax_year],
        )
      ).rows;
      return rows;
    });
  }

  async getKillSwitches(tenantId: string): Promise<KillSwitchState> {
    return this.db.transaction(async sql => {
      const rows = (
        await sql.query<{ scope: string; agent_id: string | null; tool_id: string | null; workflow_stage: number | null }>(
          `SELECT scope, agent_id, tool_id, workflow_stage
           FROM ai_kill_switches
           WHERE tenant_id = $1 AND enabled = true`,
          [tenantId],
        )
      ).rows;
      return {
        global_stop: rows.some(r => r.scope === 'GLOBAL'),
        stopped_agents: rows.filter(r => r.scope === 'AGENT' && r.agent_id).map(r => r.agent_id as any),
        stopped_stages: rows.filter(r => r.scope === 'WORKFLOW' && r.workflow_stage !== null).map(r => Number(r.workflow_stage)),
        stopped_tools: rows.filter(r => r.scope === 'TOOL' && r.tool_id).map(r => String(r.tool_id)),
      };
    });
  }

  getOcrProviderConfig(): OcrProviderConfig {
    const providerId = process.env.TAXGUARD_APPROVED_OCR_PROVIDER_ID?.trim() || null;
    const lineageSigning = process.env.TAXGUARD_OCR_LINEAGE_SIGNING === 'true';
    return {
      configured: Boolean(providerId && lineageSigning),
      approved_provider_id: providerId,
      provider_version: process.env.TAXGUARD_APPROVED_OCR_PROVIDER_VERSION?.trim() || null,
      lineage_signing_enabled: lineageSigning,
    };
  }

  getSyntheticStagingConfig(): SyntheticStagingPermissionConfig {
    // Never allow synthetic staging override in production runtime.
    const allowed =
      process.env.NODE_ENV !== 'production' &&
      process.env.TAXGUARD_ALLOW_A10_SYNTHETIC_STAGING_DECISIONS === 'true';
    return {
      allow_a10_synthetic_staging_decisions: allowed,
    };
  }

  isLlmGatewayConfigured(): boolean {
    return Boolean(process.env.GEMINI_API_KEY?.trim() || process.env.OPENAI_API_KEY?.trim());
  }
}

export function createProductionWorkforceRuntime(
  resolveSession: (token: string) => Promise<{ uid: string; tenant_id: string } | null>,
): { env: WorkforceEnvironment; store: WorkforceStore } {
  const db = new PgGovernanceDatabase(getConfiguredPool());
  return {
    env: new PgWorkforceEnvironment(db, resolveSession),
    store: new SqlWorkforceStore(db),
  };
}
