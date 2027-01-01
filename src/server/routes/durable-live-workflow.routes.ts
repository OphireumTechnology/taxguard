import { Router, type RequestHandler } from 'express';
import { authenticateToken, type AuthenticatedRequest } from '../auth';
import { PostgresTransactionRunner, type DurableTransactionRunner } from '../taxguard/durableTransactionContext';
import { requireActiveClientOwnership } from '../taxguard/durableClientOwnership';
import { createPostgresPool } from '../taxguard/postgresPool';

let productionTransactions: DurableTransactionRunner | undefined;

export function createDurableLiveWorkflowRouter(deps: {
  authenticate?: RequestHandler;
  transactions?: DurableTransactionRunner;
} = {}, mount: 'bundle' | 'reads' | 'all' = 'all') {
  const router = Router();

  const read: RequestHandler = async (req: AuthenticatedRequest, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const actor = req.user;
    if (actor?.role !== 'client' || actor.status !== 'active' ||
        !actor.tenantId || !actor.clientId || !actor.id ||
        (process.env.NODE_ENV === 'production' && actor.tenantId !== process.env.TAXGUARD_TENANT_ID)) {
      return res.status(403).json({ code: 'CLIENT_ACCESS_DENIED' });
    }
    const rawYear = req.query.taxYear;
    const taxYear = typeof rawYear === 'string' && /^\d{4}$/.test(rawYear) ? Number(rawYear) : 0;
    if (taxYear < 2000 || taxYear > 2200) return res.status(400).json({ code: 'INVALID_TAX_YEAR' });

    try {
      const transactions = deps.transactions ?? (productionTransactions ??= new PostgresTransactionRunner(createPostgresPool()));
      const { clientId, tenantId, id: actorId } = actor;
      const result = await transactions.run({ tenantId, actorId }, async tx => {
        await requireActiveClientOwnership(tx, clientId);
        const cases = await tx.query<{
          case_id: string; engagement_id: string; active_stage: number; revision: number;
          status: string; created_at: Date; updated_at: Date;
        }>(
          `SELECT c.case_id, c.engagement_id, c.active_stage, c.version AS revision, c.status, c.created_at, c.updated_at
             FROM public.taxguard_cases c
             JOIN public.taxguard_engagements e USING (tenant_id, client_id, engagement_id)
             JOIN public.taxguard_tax_years y USING (tenant_id, client_id, engagement_id, tax_year)
            WHERE c.tenant_id = $1 AND c.client_id = $2 AND c.client_uid = $3 AND c.tax_year = $4
              AND e.status = 'active' AND y.status = 'active' AND c.status IN ('ACTIVE', 'ON_HOLD')
            LIMIT 2`,
          [tenantId, clientId, actorId, taxYear],
        );
        if (!cases.rows.length) return null;
        if (cases.rows.length !== 1) throw new Error('AMBIGUOUS_WORKFLOW');
        const row = cases.rows[0];
        if (row.status === 'ON_HOLD') throw new Error('LIVE_WORKFLOW_ON_HOLD');
        const states = await tx.query<{ stage_number: number; status: string; approved_at: Date | null }>(
          `SELECT stage_number, status, approved_at FROM public.taxguard_stage_states
            WHERE tenant_id = $1 AND case_id = $2 AND stage_number BETWEEN 1 AND 3 ORDER BY stage_number`,
          [tenantId, row.case_id],
        );
        const stages = states.rows.map(({ stage_number: stage, status, approved_at }) => ({
          stage, status, ...(status === 'COMPLETED' && approved_at ? { completedAt: approved_at } : {}),
        }));
        const [stage1, stage2, stage3] = stages;
        if (stages.length !== 3 ||
            !stages.every((stage, index) => stage.stage === index + 1 &&
              ['LOCKED', 'IN_PROGRESS', 'READY_FOR_REVIEW', 'COMPLETED'].includes(stage.status)) ||
            !Number.isSafeInteger(row.revision) || row.revision < 1 ||
            !Number.isInteger(row.active_stage) || row.active_stage < 1 || row.active_stage > 18) {
          throw new Error('INVALID_WORKFLOW_STATE');
        }
        const common = { clientId, taxYear, revision: row.revision, activeStage: row.active_stage,
          externalSubmissionEnabled: false };
        const active = row.status === 'ACTIVE';
        const workflow = { ...common, environment: 'live', stage1, stage2, stage3,
          createdAt: row.created_at, updatedAt: row.updated_at };
        const eligibility = { ...common,
          eligibility: {
            stage1: active && stage1.status !== 'LOCKED',
            stage2: active && stage1.status === 'COMPLETED' && stage2.status !== 'LOCKED',
            stage3: active && stage1.status === 'COMPLETED' && stage2.status === 'COMPLETED' && stage3.status !== 'LOCKED',
          },
          status: { stage1: stage1.status, stage2: stage2.status, stage3: stage3.status },
        };
        return { environment: 'live', tenantId, clientId, taxYear, engagementId: row.engagement_id,
          caseId: row.case_id, activeStage: row.active_stage, resumed: true, workflow, eligibility };
      }, { conflictRetries: 4 });
      if (!result) return res.status(404).json({ code: 'LIVE_WORKFLOW_NOT_FOUND' });
      if (req.path === '/state') return res.json({ workflow: result.workflow });
      if (req.path === '/eligibility') return res.json(result.eligibility);
      return res.json(result);
    } catch (error) {
      if (error instanceof Error && error.message === 'CLIENT_ACCESS_DENIED') {
        return res.status(403).json({ code: 'CLIENT_ACCESS_DENIED' });
      }
      if (error instanceof Error && error.message === 'LIVE_WORKFLOW_ON_HOLD') {
        return res.status(409).json({ code: 'LIVE_WORKFLOW_ON_HOLD' });
      }
      return res.status(503).json({ code: 'LIVE_WORKFLOW_UNAVAILABLE' });
    }
  };

  const authenticate = deps.authenticate ?? authenticateToken;
  if (mount !== 'reads') router.get('/workflow', authenticate, read);
  if (mount !== 'bundle') {
    router.get('/state', authenticate, read);
    router.get('/eligibility', authenticate, read);
  }
  return router;
}
