import type { AICaseScope } from '../../../ai/types';
import { validateBillingSnapshot, type RecordedBillingSnapshot, type RecordedInvoice, type RecordedInvoiceLine } from './a47RecordedBilling';
import { validatePaymentSnapshot, type RecordedPaymentSnapshot, type RecordedPaymentInvoice, type RecordedPaymentRow } from './a48RecordedPayments';
import { validateArchiveSnapshot, type RecordedArchiveSnapshot } from './a49RecordedArchive';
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
  /** Read-only, single-statement billing projection. Never infer a tax year from an invoice date. */
  async loadBillingFacts(record: WorkforceCaseRecord, invoiceId: string | null): Promise<RecordedBillingSnapshot | null> {
    return this.db.transaction(async sql => {
      const availability = (await sql.query<{ available: boolean }>(
        "SELECT to_regclass('public.taxguard_invoices') IS NOT NULL AND to_regclass('public.taxguard_invoice_lines') IS NOT NULL AS available", [])).rows[0];
      if (!availability?.available) return null;
      const row = (await sql.query<{
        engagement_status: string; engagement_revision: string; year_count: number; matching_year: boolean;
        invoices: RecordedInvoice[]; selected_lines: (RecordedInvoiceLine & { line_tenant: string | null })[];
      }>(
        `WITH scoped AS (
          SELECT c.tenant_id, c.client_id, c.engagement_id, e.status AS engagement_status,
                 to_char(e.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS engagement_revision,
                 (SELECT count(*)::int FROM taxguard_tax_years y
                   WHERE y.tenant_id=c.tenant_id AND y.client_id=c.client_id AND y.engagement_id=c.engagement_id) AS year_count,
                 EXISTS (SELECT 1 FROM taxguard_tax_years y
                   WHERE y.tenant_id=c.tenant_id AND y.client_id=c.client_id AND y.engagement_id=c.engagement_id AND y.tax_year=c.tax_year) AS matching_year
          FROM taxguard_cases c JOIN taxguard_engagements e ON e.tenant_id=c.tenant_id AND e.client_id=c.client_id AND e.engagement_id=c.engagement_id
          WHERE c.id=$1 AND c.tenant_id=$2 AND c.client_id=$3 AND c.case_id=$4 AND c.tax_year=$5
            AND c.engagement_id=$6 AND c.active_stage=$7 AND c.status=$8
            AND c.preparer_uid=$9 AND c.reviewer_uid=$10 AND c.client_uid=$11
        ), invoices AS (
          SELECT i.id AS invoice_id, i.status, i.currency, (i.subtotal*100)::bigint AS subtotal_cents,
            (i.total*100)::bigint AS total_cents,
            to_char(i.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS revision
          FROM scoped s JOIN taxguard_invoices i ON i.tenant_id=s.tenant_id AND i.client_id=s.client_id AND i.engagement_id=s.engagement_id
          WHERE s.year_count=1 AND s.matching_year ORDER BY i.id LIMIT 201
        ), lines AS (
          SELECT l.id::text AS line_id, l.service_code, (l.amount*100)::bigint AS amount_cents,
                 to_jsonb(l)->>'tenant_id' AS line_tenant
          FROM invoices i JOIN taxguard_invoice_lines l ON l.invoice_id=i.invoice_id
          WHERE i.invoice_id=$12 ORDER BY l.id LIMIT 201
        )
        SELECT s.engagement_status, s.engagement_revision, s.year_count, s.matching_year,
          COALESCE((SELECT jsonb_agg(i ORDER BY i.invoice_id) FROM invoices i), '[]'::jsonb) AS invoices,
          COALESCE((SELECT jsonb_agg(l ORDER BY l.line_id) FROM lines l), '[]'::jsonb) AS selected_lines
        FROM scoped s`,
        [record.case_record_id, record.tenant_id, record.client_id, record.tax_case_id, record.tax_year,
          record.engagement_id, record.active_stage, record.status, record.preparer_uid, record.reviewer_uid,
          record.client_uid, invoiceId])).rows[0];
      if (!row) throw new WorkforceError('BILLING_RECORDED_SCOPE_CHANGED', 409);
      if (row.selected_lines.some(l => l.line_tenant !== null && l.line_tenant !== record.tenant_id))
        throw new WorkforceError('BILLING_RECORDED_EVIDENCE_INVALID', 409);
      return validateBillingSnapshot({
        case_record_id: record.case_record_id, tenant_id: record.tenant_id, client_id: record.client_id,
        tax_case_id: record.tax_case_id, tax_year: record.tax_year, engagement_id: record.engagement_id,
        active_stage: record.active_stage, case_status: record.status, engagement_status: row.engagement_status,
        engagement_revision: row.engagement_revision, year_count: row.year_count, matching_year: row.matching_year,
        invoices: row.invoices, selected_invoice_id: invoiceId,
        selected_lines: row.selected_lines.map(l => ({ line_id: l.line_id, service_code: l.service_code, amount_cents: l.amount_cents })),
      }, record, invoiceId);
    });
  }

  /** Single selected invoice, exact case and engagement year, plus bounded payment ledger. No provider identifiers or reasons. */
  async loadPaymentFacts(record: WorkforceCaseRecord, invoiceId: string): Promise<RecordedPaymentSnapshot | null> {
    return this.db.transaction(async sql => {
      const available = (await sql.query<{ available: boolean }>(
        `SELECT to_regclass('public.taxguard_invoices') IS NOT NULL
           AND EXISTS (SELECT 1 FROM pg_attribute WHERE attrelid=to_regclass('public.taxguard_invoice_payments')
             AND attname='refunded_amount' AND NOT attisdropped) AS available`, [])).rows[0];
      // Core-only schemas lack the refunded amount. Do not silently assume zero refunds.
      if (!available?.available) return null;
      const row = (await sql.query<{
        engagement_revision: string; year_count: number; matching_year: boolean;
        invoice: RecordedPaymentInvoice | null; payments: RecordedPaymentRow[];
      }>(
        `WITH scoped AS (
          SELECT c.tenant_id, c.client_id, c.engagement_id,
                 to_char(e.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS engagement_revision,
                 (SELECT count(*)::int FROM taxguard_tax_years y
                   WHERE y.tenant_id=c.tenant_id AND y.client_id=c.client_id AND y.engagement_id=c.engagement_id) AS year_count,
                 EXISTS (SELECT 1 FROM taxguard_tax_years y
                   WHERE y.tenant_id=c.tenant_id AND y.client_id=c.client_id AND y.engagement_id=c.engagement_id AND y.tax_year=c.tax_year) AS matching_year
          FROM taxguard_cases c JOIN taxguard_engagements e ON e.tenant_id=c.tenant_id AND e.client_id=c.client_id AND e.engagement_id=c.engagement_id
          WHERE c.id=$1 AND c.tenant_id=$2 AND c.client_id=$3 AND c.case_id=$4 AND c.tax_year=$5
            AND c.engagement_id=$6 AND c.active_stage=$7 AND c.status=$8
            AND c.preparer_uid=$9 AND c.reviewer_uid=$10 AND c.client_uid=$11
        ), invoice AS (
          SELECT i.id AS invoice_id, i.status, i.currency, (i.total*100)::bigint AS total_cents,
            (i.amount_paid*100)::bigint AS paid_cents, (i.balance_due*100)::bigint AS balance_cents,
            to_char(i.updated_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS revision
          FROM scoped s JOIN taxguard_invoices i ON i.tenant_id=s.tenant_id AND i.client_id=s.client_id AND i.engagement_id=s.engagement_id
          WHERE s.year_count=1 AND s.matching_year AND i.id=$12
        ), payments AS (
          SELECT p.id AS payment_id, p.status, (p.amount*100)::bigint AS amount_cents,
             (p.refunded_amount*100)::bigint AS refunded_cents,
             to_char(p.created_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"') AS created_at
          FROM invoice i JOIN taxguard_invoice_payments p ON p.invoice_id=i.invoice_id
            AND p.tenant_id=$2 AND p.client_id=$3
          ORDER BY p.id LIMIT 501
        )
        SELECT s.engagement_revision, s.year_count, s.matching_year,
          (SELECT to_jsonb(i) FROM invoice i) AS invoice,
          COALESCE((SELECT jsonb_agg(p ORDER BY p.payment_id) FROM payments p), '[]'::jsonb) AS payments
        FROM scoped s`,
        [record.case_record_id, record.tenant_id, record.client_id, record.tax_case_id, record.tax_year,
          record.engagement_id, record.active_stage, record.status, record.preparer_uid, record.reviewer_uid, record.client_uid, invoiceId])).rows[0];
      if (!row) throw new WorkforceError('PAYMENT_RECORDED_SCOPE_CHANGED', 409);
      return validatePaymentSnapshot({
        tenant_id:record.tenant_id, client_id:record.client_id, tax_case_id:record.tax_case_id, tax_year:record.tax_year,
        case_record_id:record.case_record_id, engagement_id:record.engagement_id, active_stage:record.active_stage,
        case_status:record.status, engagement_revision:row.engagement_revision, year_count:row.year_count,
        matching_year:row.matching_year, selected_invoice_id:invoiceId, invoice:row.invoice, payments:row.payments,
      }, record, invoiceId);
    });
  }

  /** A49 reads the existing seal and actual current case facts in one statement. No archive, hold, or retention writes. */
  async loadArchiveFacts(record: WorkforceCaseRecord, actor: WorkforceActor): Promise<RecordedArchiveSnapshot | null> {
    if (actor.tenant_id!==record.tenant_id || actor.status!=='active' || actor.session_revoked)
      throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED',403);
    return this.db.transaction(async sql => {
      const available = (await sql.query<{available:boolean}>(
        `SELECT to_regclass('public.taxguard_case_file_seals') IS NOT NULL
          AND to_regprocedure('public.taxguard_case_file_check(text,text,text,uuid)') IS NOT NULL
          AND to_regclass('public.taxguard_case_exceptions') IS NOT NULL
          AND to_regclass('public.taxguard_case_workpapers') IS NOT NULL
          AND to_regprocedure('public.taxguard_case_workpaper_list(text,text,text)') IS NOT NULL
          AND to_regclass('public.taxguard_tax_return_versions') IS NOT NULL
          AND to_regclass('public.taxguard_b2t_workpapers') IS NOT NULL AS available`, [])).rows[0];
      if (!available?.available) return null;
      type Facts = Omit<RecordedArchiveSnapshot,'tenant_id'|'client_id'|'tax_case_id'|'tax_year'|'case_record_id'|'engagement_id'|'active_stage'|'case_status'>;
      const row = (await sql.query<Facts>(
        `WITH scoped AS (
          SELECT c.tenant_id,c.client_id,c.case_id,c.tax_year,c.engagement_id
          FROM public.taxguard_cases c
          WHERE c.id=$1 AND c.tenant_id=$2 AND c.client_id=$3 AND c.case_id=$4 AND c.tax_year=$5 AND c.engagement_id=$6
            AND c.active_stage=$7 AND c.status=$8 AND c.preparer_uid=$9 AND c.reviewer_uid=$10 AND c.client_uid=$11
            AND NOT EXISTS (SELECT 1 FROM public.taxguard_documents x WHERE x.tenant_id=c.tenant_id AND x.case_id=c.case_id
              AND (x.client_id IS DISTINCT FROM c.client_id OR x.tax_year IS DISTINCT FROM c.tax_year
                OR (x.engagement_id IS NOT NULL AND x.engagement_id<>c.engagement_id)))
            AND NOT EXISTS (SELECT 1 FROM public.taxguard_case_workpapers x WHERE x.tenant_id=c.tenant_id AND x.case_id=c.case_id
              AND (x.client_id IS DISTINCT FROM c.client_id OR x.tax_year IS DISTINCT FROM c.tax_year))
            AND NOT EXISTS (SELECT 1 FROM public.taxguard_b2t_workpapers x WHERE x.tenant_id=c.tenant_id AND x.case_id=c.case_id
              AND (x.client_id IS DISTINCT FROM c.client_id OR x.tax_year IS DISTINCT FROM c.tax_year))
            AND NOT EXISTS (SELECT 1 FROM public.taxguard_tax_return_versions x WHERE x.tenant_id=c.tenant_id AND x.case_id=c.case_id
              AND (x.client_id IS DISTINCT FROM c.client_id OR x.tax_year IS DISTINCT FROM c.tax_year OR x.engagement_id IS DISTINCT FROM c.engagement_id))
        ), live_items AS (
          -- Only canonical file metadata, never private helper calls or extracted workpaper contents.
          SELECT 'DOCUMENT' AS kind,d.document_id::text AS id,d.version,d.hash::text AS sha
            FROM scoped s JOIN public.taxguard_documents d ON d.tenant_id=s.tenant_id AND d.client_id=s.client_id AND d.case_id=s.case_id AND d.tax_year=s.tax_year
            WHERE d.quarantine_status='CLEAN'
          UNION ALL SELECT 'WORKPAPER',w.workpaper_id::text,1,w.snapshot_sha256::text
            FROM scoped s JOIN public.taxguard_b2t_workpapers w ON w.tenant_id=s.tenant_id AND w.client_id=s.client_id AND w.case_id=s.case_id AND w.tax_year=s.tax_year
          UNION ALL SELECT 'CASE_WORKPAPER',w.workpaper_id::text,w.version,w.content_sha256::text
            FROM scoped s JOIN public.taxguard_case_workpapers w ON w.tenant_id=s.tenant_id AND w.client_id=s.client_id AND w.case_id=s.case_id AND w.tax_year=s.tax_year
            WHERE w.reviewed_by IS NOT NULL
          UNION ALL SELECT 'RETURN_VERSION',v.return_version_id::text,v.version,v.forms_sha256::text
            FROM scoped s JOIN public.taxguard_tax_return_versions v ON v.tenant_id=s.tenant_id AND v.client_id=s.client_id AND v.case_id=s.case_id AND v.tax_year=s.tax_year AND v.engagement_id=s.engagement_id
        ), live AS (
          SELECT s.*, (SELECT COALESCE(jsonb_agg(jsonb_build_object('kind',kind,'id',id,'version',version,'sha256',sha) ORDER BY kind,id COLLATE "C",version),'[]'::jsonb)
            FROM live_items) AS items FROM scoped s
        ), seal AS (
          SELECT s.seal_id::text AS seal_id,s.seal_no,s.contents_sha256::text AS recorded_sha256,
            encode(sha256(convert_to(s.contents::text,'UTF8')),'hex') AS recomputed_sha256,
            s.item_count,jsonb_array_length(s.contents) AS actual_item_count,
            public.taxguard_case_file_check(c.tenant_id,c.case_id,$12,s.seal_id) AS checked
          FROM scoped c JOIN public.taxguard_case_file_seals s ON s.tenant_id=c.tenant_id AND s.case_id=c.case_id
          ORDER BY s.seal_no DESC LIMIT 1
        ), papers AS (
          SELECT x->>'workpaperId' AS workpaper_id,(x->>'version')::int AS version,x->>'status' AS status,jsonb_array_length(x->'stale') AS stale
          FROM scoped c CROSS JOIN LATERAL jsonb_array_elements(public.taxguard_case_workpaper_list(c.tenant_id,$12,c.case_id)) x
          WHERE x->>'status'<>'SUPERSEDED'
        ), return_rows AS (
          SELECT v.return_version_id,v.version,v.status FROM scoped c JOIN public.taxguard_tax_return_versions v ON v.tenant_id=c.tenant_id AND v.case_id=c.case_id
            AND v.client_id=c.client_id AND v.tax_year=c.tax_year AND v.engagement_id=c.engagement_id
          WHERE v.status<>'SUPERSEDED'
        ), points AS (
          SELECT p.exception_id,p.version,p.status FROM scoped c JOIN public.taxguard_case_exceptions p
            ON p.tenant_id=c.tenant_id AND p.case_id=c.case_id WHERE p.status<>'CLOSED'
        )
        SELECT (SELECT to_jsonb(s)-'checked' FROM seal s) AS seal,
          COALESCE((SELECT checked->>'intact'='true' AND checked->'changed'='[]'::jsonb AND checked->'missing'='[]'::jsonb AND checked->'added'='[]'::jsonb FROM seal),false) AS canonical_check_matches,
          encode(sha256(convert_to(jsonb_build_object(
            'points',COALESCE((SELECT jsonb_agg(p ORDER BY p.exception_id) FROM points p),'[]'::jsonb),
            'papers',COALESCE((SELECT jsonb_agg(p ORDER BY p.workpaper_id) FROM papers p),'[]'::jsonb),
            'returns',COALESCE((SELECT jsonb_agg(v ORDER BY v.return_version_id) FROM return_rows v),'[]'::jsonb)
          )::text,'UTF8')),'hex') AS case_facts_sha256,
          encode(sha256(convert_to(l.items::text,'UTF8')),'hex') AS live_sha256,
          jsonb_array_length(l.items) AS live_item_count,
          (SELECT count(*)::int FROM jsonb_array_elements(l.items) x
            WHERE COALESCE(x->>'sha256','') !~ '^[a-f0-9]{64}$' OR COALESCE(x->>'id','')='' OR COALESCE(x->>'kind','')='') AS invalid_live_items,
          (SELECT count(*)::int FROM points) AS open_points,
          (SELECT count(*)::int FROM papers) AS current_workpapers,
          (SELECT count(*)::int FROM papers WHERE status<>'APPROVED') AS unapproved_workpapers,
          (SELECT count(*)::int FROM papers WHERE stale>0) AS stale_workpapers,
          (SELECT count(*)::int FROM return_rows) AS current_returns,
          (SELECT count(*)::int FROM return_rows WHERE status='APPROVED') AS approved_returns
        FROM live l`,
        [record.case_record_id,record.tenant_id,record.client_id,record.tax_case_id,record.tax_year,record.engagement_id,
          record.active_stage,record.status,record.preparer_uid,record.reviewer_uid,record.client_uid,actor.uid])).rows[0];
      if (!row) throw new WorkforceError('ARCHIVE_RECORDED_SCOPE_CHANGED',409);
      return validateArchiveSnapshot({...row,tenant_id:record.tenant_id,client_id:record.client_id,tax_case_id:record.tax_case_id,
        tax_year:record.tax_year,case_record_id:record.case_record_id,engagement_id:record.engagement_id,
        active_stage:record.active_stage,case_status:record.status},record);
    });
  }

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
