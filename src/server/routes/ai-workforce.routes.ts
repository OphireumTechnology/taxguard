import { listPracticeAgentResults } from '../ai/workforce/practiceResults';
import { previewA11Evidence, submitA11Snapshot } from '../ai/workforce/a11EvidenceDraft';
import { Router, type NextFunction, type Response } from 'express';
import type { AuthenticatedRequest } from '../auth';
import type { AgentId } from '../../ai/types';
import { buildWorkforceMatrix, workforceMatrixTotals } from '../../ai/workforceMatrix';
import { WorkforceDispatcher } from '../ai/workforce/WorkforceDispatcher';
import { A10DuplicateWorkflowService } from '../ai/workforce/a10DuplicateWorkflow';
import { createProductionWorkforceRuntime } from '../ai/workforce/productionWorkforceEnvironment';
import { listAuthorizedCaseDocuments } from '../ai/workforce/caseDocuments';
import { validateScope } from '../ai/workforce/authority';
import { WorkforceError, type WorkforceEnvironment, type WorkforceStore } from '../ai/workforce/contracts';

export type WorkforceAuthMiddleware = (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => void | Promise<void>;

export interface AiWorkforceRouterDeps {
  getRuntime?: () => { env: WorkforceEnvironment; store: WorkforceStore };
  authenticate?: WorkforceAuthMiddleware;
}

/**
 * Resolves a TaxGuard session token through the same durable session authority as authenticateToken
 * (SupabaseDurableSessions.verify: identity, active membership, staff MFA proof, ownership and grants).
 * The workforce environment then re-reads the member row for the role. Any failure resolves to no actor.
 */
export async function resolveWorkforceSession(token: string): Promise<{ uid: string; tenant_id: string } | null> {
  try {
    const { SupabaseDurableSessions } = await import('../supabase-db');
    const user = await new SupabaseDurableSessions().verify(token);
    if (!user || typeof user.id !== 'string' || !user.id || typeof user.tenantId !== 'string' || !user.tenantId) return null;
    return { uid: user.id, tenant_id: user.tenantId };
  } catch {
    return null;
  }
}

function defaultRuntimeFactory(): { env: WorkforceEnvironment; store: WorkforceStore } {
  // Previously `async () => null`, which made every production workforce request fail actor verification.
  return createProductionWorkforceRuntime(resolveWorkforceSession);
}

const defaultAuthMiddleware: WorkforceAuthMiddleware = async (req, res, next) => {
  try {
    const authMod = await import('../auth');
    await authMod.authenticateToken(req, res, next);
  } catch {
    res.status(401).json({
      code: 'WORKFORCE_AUTH_REQUIRED',
      human_review_required: true,
      authoritative_mutation: false,
      external_submission_allowed: false,
    });
  }
};

function sendError(res: Response, error: unknown): void {
  if (error instanceof WorkforceError) {
    res.status(error.status).json({
      code: error.code,
      details: error.details ?? undefined,
      human_review_required: true,
      authoritative_mutation: false,
      external_submission_allowed: false,
    });
    return;
  }
  res.status(503).json({
    code: 'AI_WORKFORCE_UNAVAILABLE',
    human_review_required: true,
    authoritative_mutation: false,
    external_submission_allowed: false,
  });
}

function bearerToken(req: AuthenticatedRequest): string {
  if (typeof req.token === 'string' && req.token.trim()) return req.token.trim();
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const sessionHeader = req.headers['x-session-token'];
  if (typeof sessionHeader === 'string' && sessionHeader.trim()) return sessionHeader.trim();
  return '';
}

/**
 * Express router for TaxGuard's 61-Agent Application Workforce (A00–A60).
 *
 * Mounted at `/api/ai-workforce`:
 * - GET  /matrix                          — 61-row per-agent matrix + aggregate lifecycle totals
 * - POST /agents/:agentId/execute         — Execute bounded domain agent advisory (A00–A60; A39 fail-closed)
 * - POST /a10/jobs                        — Stage Three A10 duplicate check job submission (idempotent)
 * - POST /a10/jobs/:jobId/process         — Stage Three A10 worker processing
 * - POST /case-documents                 — Checked documents of a case that an agent may read
 * - GET  /cases/:caseId/advisories        — Case-scoped advisories + live stale-evidence inspection
 * - POST /advisories/:advisoryId/decisions — Human review decision bound to advisory + evidence version
 */
export function createAiWorkforceRouter(deps: AiWorkforceRouterDeps = {}) {
  const router = Router();
  const auth = deps.authenticate ?? defaultAuthMiddleware;
  const resolveRuntime = deps.getRuntime ?? defaultRuntimeFactory;

  router.use((_req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    next();
  });

  router.get('/matrix', auth, (_req: AuthenticatedRequest, res) => {
    const rows = buildWorkforceMatrix();
    res.json({
      rows,
      totals: workforceMatrixTotals(rows),
    });
  });

  router.post('/agents/:agentId/execute', auth, async (req: AuthenticatedRequest, res) => {
    try {
      const { env, store } = resolveRuntime();
      const dispatcher = new WorkforceDispatcher(env, store);
      const advisory = await dispatcher.executeAgent(bearerToken(req), {
        request_id: req.body?.request_id,
        idempotency_key: req.body?.idempotency_key,
        agent_id: req.params.agentId as any,
        scope: req.body?.scope,
        workflow_stage: req.body?.workflow_stage,
        evidence_source_ids: req.body?.evidence_source_ids === undefined ? [] : req.body.evidence_source_ids,
        payload: req.body?.payload ?? {},
      });
      res.status(201).json({ advisory });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/a11/snapshots', auth, async (req: AuthenticatedRequest, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const { env, store } = resolveRuntime();
      const receipt = await submitA11Snapshot(env, store, bearerToken(req), req.user?.tenantId, req.body);
      res.status(201).json(receipt);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/a11/preview', auth, async (req: AuthenticatedRequest, res) => {
    res.set('Cache-Control', 'no-store');
    try {
      const { env } = resolveRuntime();
      res.json(await previewA11Evidence(env, bearerToken(req), req.user?.tenantId, req.body));
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/a10/jobs', auth, async (req: AuthenticatedRequest, res) => {
    try {
      const { env, store } = resolveRuntime();
      const a10 = new A10DuplicateWorkflowService(env, store);
      const result = await a10.submitDuplicateCheckJob(bearerToken(req), {
        request_id: req.body?.request_id,
        idempotency_key: req.body?.idempotency_key,
        scope: req.body?.scope,
        evidence_source_ids: Array.isArray(req.body?.evidence_source_ids) ? req.body.evidence_source_ids : [],
      });
      res.status(result.created ? 201 : 200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/a10/jobs/:jobId/process', auth, async (req: AuthenticatedRequest, res) => {
    try {
      const { env, store } = resolveRuntime();
      const a10 = new A10DuplicateWorkflowService(env, store);
      const tenantId = req.body?.tenant_id === undefined ? req.user?.tenantId : req.body.tenant_id;
      if (typeof tenantId !== 'string' || !tenantId.trim()) {
        throw new WorkforceError('WORKFORCE_INVALID_PROCESS_TENANT', 400);
      }
      const result = await a10.processDuplicateCheckJob(bearerToken(req), tenantId, req.params.jobId);
      res.status(200).json(result);
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/case-documents', auth, async (req: AuthenticatedRequest, res) => {
    try {
      res.json({ items: await listAuthorizedCaseDocuments(resolveRuntime().env, bearerToken(req), req.body?.scope) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get('/practice-results', auth, async (req: AuthenticatedRequest, res) => {
    try {
      const { env, store } = resolveRuntime();
      res.json({ items: await listPracticeAgentResults(env, store, bearerToken(req)) });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.get('/cases/:caseId/advisories', auth, async (req: AuthenticatedRequest, res) => {
    try {
      const { env, store } = resolveRuntime();
      const { tenant_id: tenantId = req.user?.tenantId, client_id: clientId, tax_year: taxYear } = req.query;
      if (typeof tenantId !== 'string' || typeof clientId !== 'string' ||
          typeof taxYear !== 'string' || !/^[0-9]{4}$/.test(taxYear)) {
        throw new WorkforceError('WORKFORCE_INVALID_CASE_SCOPE_QUERY', 400);
      }
      const scope = validateScope({
        tenant_id: tenantId,
        client_id: clientId,
        tax_case_id: req.params.caseId,
        tax_year: Number(taxYear),
      });
      const requestedAgent = req.query.agent_id;
      if (requestedAgent !== undefined &&
          (typeof requestedAgent !== 'string' || !/^A(?:[0-5][0-9]|60)$/.test(requestedAgent))) {
        throw new WorkforceError('WORKFORCE_INVALID_AGENT_FILTER', 400);
      }
      const agentFilter = requestedAgent as AgentId | undefined;
      if (agentFilter === 'A10') {
        const a10 = new A10DuplicateWorkflowService(env, store);
        const items = await a10.getCaseDuplicateAdvisories(bearerToken(req), scope);
        res.json({ items });
        return;
      }
      const actor = await env.verifyActor(bearerToken(req));
      if (!actor || actor.status !== 'active' || actor.tenant_id !== scope.tenant_id) {
        throw new WorkforceError('WORKFORCE_AUTH_REQUIRED', 401);
      }
      const caseRecord = await env.loadCase(actor.tenant_id, scope);
      if (!caseRecord || !(await env.isStaffAssigned(actor, caseRecord))) {
        throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
      }
      if (caseRecord.tenant_id !== scope.tenant_id || caseRecord.client_id !== scope.client_id ||
          caseRecord.tax_case_id !== scope.tax_case_id || caseRecord.tax_year !== scope.tax_year) {
        throw new WorkforceError('WORKFORCE_CASE_SCOPE_MISMATCH', 403);
      }
      const advisories = await store.listCaseAdvisories(actor.tenant_id, scope.tax_case_id, agentFilter);
      const items = advisories.filter(advisory =>
        advisory.scope.tenant_id === actor.tenant_id &&
        advisory.scope.client_id === scope.client_id &&
        advisory.scope.tax_case_id === scope.tax_case_id &&
        advisory.scope.tax_year === scope.tax_year &&
        (!agentFilter || advisory.agent_id === agentFilter)
      );
      res.json({ items });
    } catch (error) {
      sendError(res, error);
    }
  });

  router.post('/advisories/:advisoryId/decisions', auth, async (req: AuthenticatedRequest, res) => {
    try {
      const { env, store } = resolveRuntime();
      const agentId = req.body?.agent_id;
      const request = {
        request_id: req.body?.request_id,
        advisory_id: req.params.advisoryId,
        scope: req.body?.scope,
        expected_evidence_fingerprint: req.body?.expected_evidence_fingerprint,
        decision: req.body?.decision,
        rationale: req.body?.rationale,
      };
      const record =
        agentId === 'A10'
          ? await new A10DuplicateWorkflowService(env, store).recordDuplicateDecision(bearerToken(req), request)
          : await new WorkforceDispatcher(env, store).recordHumanDecision(bearerToken(req), request);
      res.status(201).json({ decision: record });
    } catch (error) {
      sendError(res, error);
    }
  });

  return router;
}
