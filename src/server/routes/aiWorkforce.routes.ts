/**
 * TaxGuard AI — AI Workforce HTTP Routes
 *
 * Traces UI → API client → API route → Auth → RBAC → WorkforceEngine → PostgreSQL → Audit record → UI.
 */

import { Router, type Request, type Response } from 'express';
import type { TaxGuardDatabase } from '../db/database';
import { requireRoles, STAFF_WORKFORCE_ROLES } from '../middleware/auth';
import {
  WorkforceError,
  executeWorkforceAgent,
  listCaseWorkforceAdvisories,
  recordWorkforceDecision,
} from '../ai/workforceEngine';

function handleWorkforceError(res: Response, err: unknown): void {
  if (err instanceof WorkforceError) {
    res.status(err.status).json({
      code: err.code,
      error: err.message,
      ...(err.details ? { details: err.details } : {}),
    });
    return;
  }
  res.status(500).json({
    code: 'AI_WORKFORCE_INTERNAL_ERROR',
    error: 'An unexpected error occurred while processing the AI workforce request.',
  });
}

export function createAiWorkforceRouter(db: TaxGuardDatabase): Router {
  const router = Router();
  const requireStaffWorkforce = requireRoles(db, STAFF_WORKFORCE_ROLES, 'AI_WORKFORCE_ROLE_DENIED');

  router.post('/agents/:id/execute', requireStaffWorkforce, async (req: Request, res: Response) => {
    try {
      const result = await executeWorkforceAgent(db, req.auth!, String(req.params.id || ''), req.body);
      res.status(result.idempotentReplay ? 200 : 201).json({
        advisory: result.advisory,
        idempotent_replay: result.idempotentReplay,
      });
    } catch (err) {
      handleWorkforceError(res, err);
    }
  });

  router.get('/cases/:caseId/advisories', requireStaffWorkforce, async (req: Request, res: Response) => {
    try {
      const taxYearRaw = req.query.tax_year ? Number(req.query.tax_year) : undefined;
      const items = await listCaseWorkforceAdvisories(db, req.auth!, String(req.params.caseId || ''), {
        tenantId: typeof req.query.tenant_id === 'string' ? req.query.tenant_id : undefined,
        clientId: typeof req.query.client_id === 'string' ? req.query.client_id : undefined,
        taxYear: Number.isInteger(taxYearRaw) ? taxYearRaw : undefined,
      });
      res.json({ items });
    } catch (err) {
      handleWorkforceError(res, err);
    }
  });

  router.post('/advisories/:id/decisions', requireStaffWorkforce, async (req: Request, res: Response) => {
    try {
      const result = await recordWorkforceDecision(db, req.auth!, String(req.params.id || ''), req.body);
      res.status(result.idempotentReplay ? 200 : 201).json({
        decision: {
          decision_id: result.decision_id,
          advisory_id: result.advisory_id,
          decision: result.decision,
          status: result.status,
          decided_by: result.decided_by,
          created_at: result.created_at,
        },
        idempotent_replay: result.idempotentReplay,
      });
    } catch (err) {
      handleWorkforceError(res, err);
    }
  });

  router.get('/a10/inspections', requireStaffWorkforce, async (req: Request, res: Response) => {
    try {
      const caseId = typeof req.query.tax_case_id === 'string' ? req.query.tax_case_id : '';
      const rows = await db.query(
        `SELECT advisory_id, tax_case_id, status, summary, findings, evidence_fingerprint, created_at
         FROM taxguard_ai_workforce_advisories
         WHERE tenant_id = $1 AND agent_id = 'A10' ${caseId ? 'AND tax_case_id = $2' : ''}
         ORDER BY created_at DESC
         LIMIT 50`,
        caseId ? [req.auth!.tenantId, caseId] : [req.auth!.tenantId]
      );
      res.json({ items: rows.rows });
    } catch (err) {
      handleWorkforceError(res, err);
    }
  });

  return router;
}
