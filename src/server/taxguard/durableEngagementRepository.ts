import { randomUUID } from 'node:crypto';
import type { AuthorizedDatabaseScope, DurableTransactionRunner, DurableTransaction } from './durableTransactionContext';
import { requireActiveClientOwnership } from './durableClientOwnership';

/**
 * Client-owned engagement and tax-year operations over the canonical business authority:
 * public.taxguard_engagements, public.taxguard_tax_years and public.taxguard_audit_log (core schema
 * 20260928000000, extended by practice management 20261012250000 with created_by and version).
 *
 * Practice staff manage the same rows through PracticeStore and the taxguard_practice_* functions; this
 * repository adds the client's own draft creation and reads without a second engagement or tax-year store.
 * Activation, status transitions and stage movement stay with the professional gates.
 */
const IDENTIFIER = /^[A-Za-z0-9_-]{1,128}$/;
// Every operation here only reads and writes this database, so a concurrent update may be repeated.
const CONFLICT_RETRY = { conflictRetries: 4 } as const;
const MIN_TAX_YEAR = 2000;
const MAX_TAX_YEAR = 2100; // the same bounds taxguard_practice_create_engagement and _add_tax_year enforce

function validateId(id: string): void {
  if (typeof id !== 'string' || !IDENTIFIER.test(id)) throw new Error('INVALID_IDENTIFIER');
}

function validateTaxYear(taxYear: number): void {
  if (!Number.isInteger(taxYear) || taxYear < MIN_TAX_YEAR || taxYear > MAX_TAX_YEAR) throw new Error('INVALID_TAX_YEAR');
}

type ClientEngagementAuditAction = 'CLIENT_ENGAGEMENT_DRAFT_CREATED' | 'CLIENT_TAX_YEAR_ADDED';

/** Same row shape taxguard_practice_audit writes, inside the caller's transaction so it commits or rolls back with the change. */
async function audit(tx: DurableTransaction, clientId: string, action: ClientEngagementAuditAction, metadata: Record<string, unknown>): Promise<void> {
  const result = await tx.query(
    `INSERT INTO public.taxguard_audit_log (tenant_id, action, actor_uid, actor_role, metadata)
     VALUES ($1, $2, $3, 'client', jsonb_build_object('clientId', $4::text) || $5::jsonb)`,
    [tx.scope.tenantId, action, tx.scope.actorId, clientId, JSON.stringify(metadata)],
  );
  if (result.rowCount !== 1) throw new Error('AUDIT_WRITE_FAILED');
}

export interface ClientEngagementSummary {
  engagementId: string;
  status: string;
  version: number;
}

export interface ClientTaxYearSummary {
  taxYear: number;
  status: string;
  /** Stage of the active case for this year, or null before a case exists. */
  activeStage: number | null;
}

export class DurableEngagementRepository {
  constructor(private readonly transactions: DurableTransactionRunner) {}

  /** Creates a draft tax-preparation engagement owned by the signed-in client. */
  async createDraft(scope: AuthorizedDatabaseScope, clientId: string): Promise<ClientEngagementSummary> {
    validateId(clientId);
    const engagementId = randomUUID();
    return this.transactions.run(scope, async tx => {
      await requireActiveClientOwnership(tx, clientId);
      const result = await tx.query<{ status: string; version: number }>(
        `INSERT INTO public.taxguard_engagements (tenant_id, client_id, engagement_id, title, type, status, created_by)
         VALUES ($1, $2, $3, 'Tax preparation', 'tax_preparation', 'draft', $4)
         RETURNING status, version`,
        [tx.scope.tenantId, clientId, engagementId, tx.scope.actorId],
      );
      if (result.rowCount !== 1) throw new Error('ENGAGEMENT_WRITE_FAILED');
      await audit(tx, clientId, 'CLIENT_ENGAGEMENT_DRAFT_CREATED', { engagementId, type: 'tax_preparation' });
      return { engagementId, status: result.rows[0].status, version: result.rows[0].version };
    }, CONFLICT_RETRY);
  }

  async listOwnEngagements(scope: AuthorizedDatabaseScope, clientId: string): Promise<ClientEngagementSummary[]> {
    validateId(clientId);
    return this.transactions.run(scope, async tx => {
      await requireActiveClientOwnership(tx, clientId);
      const result = await tx.query<{ engagement_id: string; status: string; version: number }>(
        `SELECT engagement_id, status, version FROM public.taxguard_engagements
         WHERE tenant_id = $1 AND client_id = $2 ORDER BY created_at, engagement_id`,
        [tx.scope.tenantId, clientId],
      );
      return result.rows.map(row => ({ engagementId: row.engagement_id, status: row.status, version: row.version }));
    }, CONFLICT_RETRY);
  }

  async listOwnTaxYears(scope: AuthorizedDatabaseScope, clientId: string, engagementId: string): Promise<ClientTaxYearSummary[]> {
    validateId(clientId); validateId(engagementId);
    return this.transactions.run(scope, async tx => {
      await requireActiveClientOwnership(tx, clientId);
      const result = await tx.query<{ tax_year: number; status: string; active_stage: number | null }>(
        `SELECT y.tax_year, y.status,
                (SELECT c.active_stage FROM public.taxguard_cases c
                  WHERE c.tenant_id = y.tenant_id AND c.client_id = y.client_id AND c.engagement_id = y.engagement_id
                    AND c.tax_year = y.tax_year AND c.status = 'ACTIVE'
                  ORDER BY c.created_at DESC LIMIT 1) AS active_stage
         FROM public.taxguard_tax_years y
         WHERE y.tenant_id = $1 AND y.client_id = $2 AND y.engagement_id = $3
         ORDER BY y.tax_year`,
        [tx.scope.tenantId, clientId, engagementId],
      );
      return result.rows.map(row => ({ taxYear: row.tax_year, status: row.status, activeStage: row.active_stage }));
    }, CONFLICT_RETRY);
  }

  /** Adds a tax year to one of the client's own draft engagements. The canonical unique key prevents duplicates. */
  async createTaxYear(scope: AuthorizedDatabaseScope, clientId: string, engagementId: string, taxYear: number): Promise<ClientTaxYearSummary & { engagementId: string }> {
    validateId(clientId); validateId(engagementId); validateTaxYear(taxYear);
    return this.transactions.run(scope, async tx => {
      await requireActiveClientOwnership(tx, clientId);
      const engagement = await tx.query(
        `SELECT engagement_id FROM public.taxguard_engagements
         WHERE tenant_id = $1 AND client_id = $2 AND engagement_id = $3 AND status = 'draft' FOR UPDATE`,
        [tx.scope.tenantId, clientId, engagementId],
      );
      if (engagement.rows.length !== 1) throw new Error('DRAFT_ENGAGEMENT_REQUIRED');
      const result = await tx.query(
        `INSERT INTO public.taxguard_tax_years (tenant_id, client_id, engagement_id, tax_year, status)
         VALUES ($1, $2, $3, $4, 'active') ON CONFLICT (tenant_id, client_id, engagement_id, tax_year) DO NOTHING`,
        [tx.scope.tenantId, clientId, engagementId, taxYear],
      );
      if (result.rowCount !== 1) throw new Error('TAX_YEAR_ALREADY_EXISTS');
      await audit(tx, clientId, 'CLIENT_TAX_YEAR_ADDED', { engagementId, taxYear });
      return { engagementId, taxYear, status: 'active', activeStage: null };
    }, CONFLICT_RETRY);
  }
}
