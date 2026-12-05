import { randomUUID } from 'node:crypto';
import type { AuthorizedDatabaseScope, DurableTransactionRunner, DurableTransaction } from './durableTransactionContext';
import { requireActiveClientOwnership } from './durableClientOwnership';

function validateId(id: string): void {
  if (!/^[A-Za-z0-9_-]{1,128}$/.test(id)) throw new Error('INVALID_IDENTIFIER');
}

async function audit(tx: DurableTransaction, clientId: string, engagementId: string, event: 'ENGAGEMENT_CREATED' | 'TAX_YEAR_CREATED'): Promise<void> {
  const result = await tx.query(
    'INSERT INTO public.taxguard_durable_business_events (event_id,tenant_id,client_id,engagement_id,actor_uid,event_type) VALUES ($1,$2,$3,$4,$5,$6)',
    [randomUUID(), tx.scope.tenantId, clientId, engagementId, tx.scope.actorId, event],
  );
  if (result.rowCount !== 1) throw new Error('AUDIT_WRITE_FAILED');
}

/** Client-owned draft creation only. Activation and stage transitions require professional gates. */
export class DurableEngagementRepository {
  constructor(private readonly transactions: DurableTransactionRunner) {}

  async createDraft(scope: AuthorizedDatabaseScope, clientId: string) {
    validateId(clientId);
    const engagementId = randomUUID();
    return this.transactions.run(scope, async tx => {
      await requireActiveClientOwnership(tx, clientId);
      const result = await tx.query(
        'INSERT INTO public.taxguard_durable_engagements (tenant_id,client_id,engagement_id,created_by) VALUES ($1,$2,$3,$4)',
        [tx.scope.tenantId, clientId, engagementId, tx.scope.actorId],
      );
      if (result.rowCount !== 1) throw new Error('ENGAGEMENT_WRITE_FAILED');
      await audit(tx, clientId, engagementId, 'ENGAGEMENT_CREATED');
      return { engagementId, status: 'DRAFT' as const, revision: 1 };
    });
  }

  async listOwnEngagements(scope: AuthorizedDatabaseScope, clientId: string) {
    validateId(clientId);
    return this.transactions.run(scope, async tx => {
      await requireActiveClientOwnership(tx, clientId);
      const result = await tx.query<{ engagement_id: string; status: string; revision: number }>(
        'SELECT engagement_id,status,revision FROM public.taxguard_durable_engagements WHERE tenant_id=$1 AND client_id=$2 ORDER BY created_at,engagement_id',
        [tx.scope.tenantId, clientId],
      );
      return result.rows.map(row => ({ engagementId: row.engagement_id, status: row.status, revision: row.revision }));
    });
  }

  async listOwnTaxYears(scope: AuthorizedDatabaseScope, clientId: string, engagementId: string) {
    validateId(clientId); validateId(engagementId);
    return this.transactions.run(scope, async tx => {
      await requireActiveClientOwnership(tx, clientId);
      const result = await tx.query<{ tax_year: number; revision: number; active_stage: number }>(
        'SELECT tax_year,revision,active_stage FROM public.taxguard_durable_tax_years WHERE tenant_id=$1 AND client_id=$2 AND engagement_id=$3 ORDER BY tax_year',
        [tx.scope.tenantId, clientId, engagementId],
      );
      return result.rows.map(row => ({ taxYear: row.tax_year, revision: row.revision, activeStage: row.active_stage }));
    });
  }

  async createTaxYear(scope: AuthorizedDatabaseScope, clientId: string, engagementId: string, taxYear: number) {
    validateId(clientId); validateId(engagementId);
    if (!Number.isInteger(taxYear) || taxYear < 2000 || taxYear > 2200) throw new Error('INVALID_TAX_YEAR');
    return this.transactions.run(scope, async tx => {
      await requireActiveClientOwnership(tx, clientId);
      const engagement = await tx.query(
        "SELECT engagement_id FROM public.taxguard_durable_engagements WHERE tenant_id=$1 AND client_id=$2 AND engagement_id=$3 AND status='DRAFT' FOR UPDATE",
        [tx.scope.tenantId, clientId, engagementId],
      );
      if (engagement.rows.length !== 1) throw new Error('DRAFT_ENGAGEMENT_REQUIRED');
      const result = await tx.query(
        'INSERT INTO public.taxguard_durable_tax_years (tenant_id,client_id,engagement_id,tax_year) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING',
        [tx.scope.tenantId, clientId, engagementId, taxYear],
      );
      if (result.rowCount !== 1) throw new Error('TAX_YEAR_ALREADY_EXISTS');
      await audit(tx, clientId, engagementId, 'TAX_YEAR_CREATED');
      return { engagementId, taxYear, revision: 1, activeStage: 1 };
    });
  }
}
