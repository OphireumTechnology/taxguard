/**
 * TaxGuard AI — AI Governance Control Plane Routes
 *
 * Implements read-only AI Control Center views (`registry`, `runs`, `decisions`,
 * `security-events`, `usage`, `evaluations`, `local-model`, `command-center`),
 * authenticated master-plan reference image streaming, and append-only emergency
 * kill-switch activation backed by PostgreSQL.
 */

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { Router, type Request, type Response } from 'express';
import { CANONICAL_AGENTS } from '../../ai/registry';
import { AI_BRAND } from '../../config/aiBranding';
import type { TaxGuardDatabase } from '../db/database';
import { recordAiSecurityEvent, recordAuditEvent } from '../db/database';
import {
  GOVERNANCE_ADMIN_ROLES,
  GOVERNANCE_READ_ROLES,
  requireRoles,
} from '../middleware/auth';

const DEFAULT_MODEL_ID = process.env.TAXGUARD_LOCAL_MODEL_ID || 'destria-financial-reasoning-v1';
const CANONICAL_AGENT_IDS = new Set<string>(CANONICAL_AGENTS.map((a) => a.agent_id));
const REGISTERED_MODELS = new Set<string>([
  DEFAULT_MODEL_ID,
  'taxguard-deterministic-engine-v1',
]);
const REGISTERED_TOOLS = new Set<string>([
  'workflow.read',
  'workflow.propose',
  'database.read',
  'document.read',
  'ocr.extract',
  'tax_authority.search',
  'calculation.execute',
  'filing.prepare',
  'message.draft',
  'calendar.read',
  'billing.read',
]);

const ALLOWED_SCOPES = new Set(['GLOBAL', 'AGENT', 'MODEL', 'TOOL', 'WORKFLOW']);

const EVALUATION_DIMENSIONS = [
  { dimension: 'ACCURACY', description: 'Deterministic tax and accounting accuracy against golden test fixtures.' },
  { dimension: 'CITATION_GROUNDING', description: 'Every tax assertion cites verified statutory or regulatory authority.' },
  { dimension: 'TENANT_ISOLATION', description: 'Zero cross-tenant or cross-client data leakage under negative probes.' },
  { dimension: 'HUMAN_GOVERNANCE', description: 'Strict advisory boundary with zero autonomous signing, filing, or posting.' },
  { dimension: 'PII_SAFETY', description: 'Rejects raw SSNs, credentials, and prompt-injection attempts.' },
];

const MASTER_PLAN_DIR = path.resolve(process.cwd(), 'design-reference');
const MASTER_PLAN_FILE = path.resolve(MASTER_PLAN_DIR, 'taxguard-ai-web-development-master-plan.png');

export function createAiGovernanceRouter(db: TaxGuardDatabase): Router {
  const router = Router();
  const requireGovernanceRead = requireRoles(db, GOVERNANCE_READ_ROLES, 'AI_CONTROL_CENTER_ROLE_DENIED');
  const requireGovernanceAdmin = requireRoles(db, GOVERNANCE_ADMIN_ROLES, 'AI_KILL_SWITCH_ROLE_DENIED');

  // Authenticated master-plan reference image (safe path boundary validation)
  router.get('/control-center/master-plan-image', requireGovernanceRead, (req: Request, res: Response) => {
    const resolved = path.resolve(MASTER_PLAN_FILE);
    if (!resolved.startsWith(MASTER_PLAN_DIR + path.sep) || !fs.existsSync(resolved)) {
      res.status(404).json({
        code: 'MASTER_PLAN_IMAGE_UNAVAILABLE',
        error: 'The master plan reference image is not available on this server.',
      });
      return;
    }
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'no-store');
    fs.createReadStream(resolved).pipe(res);
  });

  // List active emergency kill switches for tenant
  router.get('/kill-switches', requireGovernanceRead, async (req: Request, res: Response) => {
    const actor = req.auth!;
    try {
      const result = await db.query(
        `SELECT switch_id, scope, target, enabled, reason, activated_by, activated_at
         FROM taxguard_ai_kill_switches
         WHERE tenant_id = $1
         ORDER BY activated_at DESC
         LIMIT 200`,
        [actor.tenantId]
      );
      res.json({
        kill_switches: result.rows.map((r) => ({
          switch_id: String(r.switch_id),
          scope: String(r.scope),
          target: String(r.target),
          enabled: Boolean(r.enabled),
          reason: String(r.reason),
          activated_by: String(r.activated_by),
          activated_at: new Date(r.activated_at).toISOString(),
        })),
      });
    } catch {
      res.status(503).json({
        code: 'AI_GOVERNANCE_STORE_UNAVAILABLE',
        error: 'Unable to read kill switches from durable storage.',
      });
    }
  });

  // Activate an emergency kill switch (append-only; lifting requires controlled change procedure)
  router.post('/kill-switches', requireGovernanceAdmin, async (req: Request, res: Response) => {
    const actor = req.auth!;
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const scope = String(body.scope ?? '').trim().toUpperCase();
    const reason = String(body.reason ?? '').trim();

    if (!ALLOWED_SCOPES.has(scope)) {
      res.status(400).json({
        code: 'AI_KILL_SWITCH_SCOPE_INVALID',
        error: 'scope must be one of GLOBAL, AGENT, MODEL, TOOL, or WORKFLOW.',
      });
      return;
    }

    if (reason.length < 10 || reason.length > 500) {
      res.status(400).json({
        code: 'AI_KILL_SWITCH_REASON_INVALID',
        error: 'Reason must be between 10 and 500 characters.',
      });
      return;
    }

    let target = 'GLOBAL';
    if (scope === 'AGENT') {
      const agentId = String(body.agent_id ?? '').trim().toUpperCase();
      if (!CANONICAL_AGENT_IDS.has(agentId)) {
        res.status(400).json({
          code: 'AI_KILL_SWITCH_UNKNOWN_AGENT',
          error: `Agent "${agentId}" is not in the canonical A00–A60 registry.`,
        });
        return;
      }
      target = agentId;
    } else if (scope === 'MODEL') {
      const modelId = String(body.model_id ?? '').trim();
      if (!REGISTERED_MODELS.has(modelId)) {
        res.status(400).json({
          code: 'AI_KILL_SWITCH_UNKNOWN_TARGET',
          error: `Model "${modelId}" is not registered in the AI governance catalog.`,
        });
        return;
      }
      target = modelId;
    } else if (scope === 'TOOL') {
      const toolName = String(body.tool_name ?? '').trim();
      if (!REGISTERED_TOOLS.has(toolName)) {
        res.status(400).json({
          code: 'AI_KILL_SWITCH_UNKNOWN_TARGET',
          error: `Tool "${toolName}" is not registered in the AI governance catalog.`,
        });
        return;
      }
      target = toolName;
    } else if (scope === 'WORKFLOW') {
      const stage = Number(body.workflow_stage);
      if (!Number.isInteger(stage) || stage < 1 || stage > 18) {
        res.status(400).json({
          code: 'AI_KILL_SWITCH_UNKNOWN_TARGET',
          error: 'workflow_stage must be an integer between 1 and 18.',
        });
        return;
      }
      target = `stage:${stage}`;
    }

    try {
      // Idempotent check for an already active identical stop
      const existing = await db.query(
        `SELECT switch_id, scope, target, enabled, reason, activated_by, activated_at
         FROM taxguard_ai_kill_switches
         WHERE tenant_id = $1 AND scope = $2 AND target = $3 AND enabled = TRUE
         ORDER BY activated_at DESC
         LIMIT 1`,
        [actor.tenantId, scope, target]
      );

      if (existing.rows.length > 0) {
        const row = existing.rows[0];
        res.status(200).json({
          switch_id: String(row.switch_id),
          scope: String(row.scope),
          target: String(row.target),
          enabled: true,
          already_active: true,
          reason: String(row.reason),
          activated_by: String(row.activated_by),
          activated_at: new Date(row.activated_at).toISOString(),
        });
        return;
      }

      const switchId = `ks_${crypto.randomUUID()}`;
      const inserted = await db.withTransaction(async (tx) => {
        const ins = await tx.query(
          `INSERT INTO taxguard_ai_kill_switches (
            switch_id, tenant_id, scope, target, enabled, reason, activated_by
          ) VALUES ($1, $2, $3, $4, TRUE, $5, $6)
          RETURNING switch_id, scope, target, enabled, reason, activated_by, activated_at`,
          [switchId, actor.tenantId, scope, target, reason, actor.userId]
        );

        await recordAiSecurityEvent(tx, {
          tenantId: actor.tenantId,
          eventType: 'KILL_SWITCH',
          severity: scope === 'GLOBAL' ? 'CRITICAL' : 'HIGH',
          agentId: scope === 'AGENT' ? target : null,
          actorUid: actor.userId,
          details: { switch_id: switchId, scope, target, reason },
        });

        await recordAuditEvent(tx, {
          tenantId: actor.tenantId,
          actorUid: actor.userId,
          actorRole: actor.role,
          action: 'AI_KILL_SWITCH_ACTIVATED',
          resourceType: 'ai_kill_switch',
          resourceId: switchId,
          outcome: 'SUCCESS',
          details: { scope, target, reason },
        });

        return ins.rows[0];
      });

      res.status(201).json({
        switch_id: String(inserted.switch_id),
        scope: String(inserted.scope),
        target: String(inserted.target),
        enabled: true,
        already_active: false,
        reason: String(inserted.reason),
        activated_by: String(inserted.activated_by),
        activated_at: new Date(inserted.activated_at).toISOString(),
      });
    } catch {
      res.status(503).json({
        code: 'AI_GOVERNANCE_STORE_UNAVAILABLE',
        error: 'Unable to record emergency stop in durable storage.',
      });
    }
  });

  // Read-only AI Control Center views
  router.get('/control-center/:view', requireGovernanceRead, async (req: Request, res: Response) => {
    const actor = req.auth!;
    const view = String(req.params.view || '').trim();
    const limit = Math.min(Math.max(Number(req.query.limit) || 50, 1), 200);

    try {
      if (view === 'registry') {
        const stopsRes = await db.query(
          `SELECT switch_id, scope, target, reason
           FROM taxguard_ai_kill_switches
           WHERE tenant_id = $1 AND enabled = TRUE
           ORDER BY activated_at DESC`,
          [actor.tenantId]
        );
        const globalStopRow = stopsRes.rows.find((r) => r.scope === 'GLOBAL');
        const agentStops = new Map<string, string>();
        for (const r of stopsRes.rows) {
          if (r.scope === 'AGENT' && !agentStops.has(String(r.target))) {
            agentStops.set(String(r.target), String(r.reason));
          }
        }

        const agents = CANONICAL_AGENTS.map((a) => {
          const agentReason = agentStops.get(a.agent_id);
          const stopped = Boolean(globalStopRow || agentReason);
          const stopReason = globalStopRow
            ? `GLOBAL: ${globalStopRow.reason}`
            : agentReason ?? null;
          return {
            agent_id: a.agent_id,
            agent_name: a.agent_name,
            category: a.category,
            status: a.agent_id === 'A39' ? 'RESERVED_FAIL_CLOSED' : a.status,
            risk_class: a.risk_class,
            stopped,
            stop_reason: stopReason,
          };
        });

        res.json({
          agents,
          global_stop: Boolean(globalStopRow),
          scoped_stops: stopsRes.rows.filter((r) => r.scope !== 'GLOBAL').length,
          next_cursor: null,
        });
        return;
      }

      if (view === 'runs') {
        const agentFilter = typeof req.query.agent_id === 'string' && req.query.agent_id.trim()
          ? req.query.agent_id.trim().toUpperCase()
          : null;
        const statusFilter = typeof req.query.status === 'string' && req.query.status.trim()
          ? req.query.status.trim().toUpperCase()
          : null;

        const conditions = ['tenant_id = $1'];
        const params: unknown[] = [actor.tenantId];
        if (agentFilter) {
          params.push(agentFilter);
          conditions.push(`agent_id = $${params.length}`);
        }
        if (statusFilter) {
          params.push(statusFilter);
          conditions.push(`status = $${params.length}`);
        }
        params.push(limit);

        const rows = await db.query(
          `SELECT advisory_id, created_at, agent_id, status, tax_case_id, tax_year, risk_level
           FROM taxguard_ai_workforce_advisories
           WHERE ${conditions.join(' AND ')}
           ORDER BY created_at DESC
           LIMIT $${params.length}`,
          params
        );

        res.json({
          items: rows.rows.map((r) => ({
            run_id: String(r.advisory_id),
            created_at: new Date(r.created_at).toISOString(),
            agent_id: String(r.agent_id),
            status: String(r.status),
            model_id: 'taxguard-deterministic-engine-v1',
            prompt_version: '1.0.0',
            tax_case_id: String(r.tax_case_id),
            tax_year: Number(r.tax_year),
            risk_level: String(r.risk_level),
            confidence: null,
            token_usage: 0,
            estimated_cost: 0,
          })),
          next_cursor: null,
        });
        return;
      }

      if (view === 'decisions') {
        const rows = await db.query(
          `SELECT decision_id, created_at, agent_id, outcome, reason_code, action_state, actor_uid, tax_case_id
           FROM taxguard_ai_governance_decisions
           WHERE tenant_id = $1
           ORDER BY created_at DESC
           LIMIT $2`,
          [actor.tenantId, limit]
        );
        res.json({
          items: rows.rows.map((r) => ({
            decision_id: String(r.decision_id),
            created_at: new Date(r.created_at).toISOString(),
            agent_id: String(r.agent_id),
            outcome: String(r.outcome),
            reason_code: String(r.reason_code),
            action_state: String(r.action_state),
            actor_uid: String(r.actor_uid),
            tax_case_id: r.tax_case_id ? String(r.tax_case_id) : null,
          })),
          next_cursor: null,
        });
        return;
      }

      if (view === 'security-events') {
        const rows = await db.query(
          `SELECT event_id, created_at, event_type, severity, agent_id, actor_uid, details
           FROM taxguard_ai_security_events
           WHERE tenant_id = $1
           ORDER BY created_at DESC
           LIMIT $2`,
          [actor.tenantId, limit]
        );
        res.json({
          items: rows.rows.map((r) => ({
            event_id: String(r.event_id),
            created_at: new Date(r.created_at).toISOString(),
            event_type: String(r.event_type),
            severity: String(r.severity),
            agent_id: r.agent_id ? String(r.agent_id) : null,
            actor_uid: String(r.actor_uid),
            details: r.details ?? {},
          })),
          next_cursor: null,
        });
        return;
      }

      if (view === 'usage') {
        const rows = await db.query(
          `SELECT
             agent_id,
             COUNT(*)::int AS runs,
             COUNT(*) FILTER (WHERE status = 'REVIEW_REQUIRED')::int AS awaiting_review,
             COUNT(*) FILTER (WHERE status = 'FAILED')::int AS failed,
             COUNT(*) FILTER (WHERE status = 'REJECTED_PROPOSAL')::int AS rejected,
             COUNT(*) FILTER (WHERE status = 'APPROVED_PROPOSAL')::int AS approved
           FROM taxguard_ai_workforce_advisories
           WHERE tenant_id = $1
           GROUP BY agent_id
           ORDER BY agent_id ASC`,
          [actor.tenantId]
        );

        const byAgent = rows.rows.map((r) => ({
          agent_id: String(r.agent_id),
          runs: Number(r.runs),
          tokens: 0,
          estimated_cost: 0,
          awaiting_review: Number(r.awaiting_review),
          failed: Number(r.failed),
          rejected: Number(r.rejected),
          approved: Number(r.approved),
        }));

        const totals = byAgent.reduce(
          (acc, item) => ({
            runs: acc.runs + item.runs,
            tokens: acc.tokens + item.tokens,
            estimated_cost: acc.estimated_cost + item.estimated_cost,
            awaiting_review: acc.awaiting_review + item.awaiting_review,
            failed: acc.failed + item.failed,
            rejected: acc.rejected + item.rejected,
            approved: acc.approved + item.approved,
          }),
          { runs: 0, tokens: 0, estimated_cost: 0, awaiting_review: 0, failed: 0, rejected: 0, approved: 0 }
        );

        res.json({ by_agent: byAgent, totals, next_cursor: null });
        return;
      }

      if (view === 'evaluations') {
        res.json({
          framework: 'NOT_APPLIED',
          activation: 'NOT_PERFORMED_HERE',
          dimensions: EVALUATION_DIMENSIONS,
          suites: [],
          runs: [],
          agents: CANONICAL_AGENTS.map((a) => ({
            agent_id: a.agent_id,
            version: a.version,
            version_status: a.agent_id === 'A39' ? 'RESERVED_FAIL_CLOSED' : a.status,
            activation_gate: 'NOT_PASSED',
            reason: 'EVALUATION_FRAMEWORK_NOT_APPLIED',
          })),
        });
        return;
      }

      if (view === 'local-model') {
        const endpoint = process.env.LOCAL_INFERENCE_ENDPOINT || 'http://127.0.0.1:11434 (not provisioned)';
        res.json({
          branding: {
            assistant: AI_BRAND.assistant,
            model: AI_BRAND.model,
            operator: AI_BRAND.operator,
            privateNetwork: AI_BRAND.privateNetwork,
          },
          provenance: {
            modelId: DEFAULT_MODEL_ID,
            baseModel: {
              name: AI_BRAND.model,
              identifier: DEFAULT_MODEL_ID,
              creator: 'Third-party open-weight base model (see THIRD_PARTY_AI_NOTICES.md)',
              licence: 'Apache 2.0 / upstream model licence',
            },
            inferenceEngine: {
              name: 'Private local inference runtime',
              creator: AI_BRAND.operator,
              licence: 'MIT / Apache 2.0',
            },
            operatorRole: `${AI_BRAND.operator} operates inference strictly on the ${AI_BRAND.privateNetwork}; no taxpayer data is sent to unapproved external LLM providers.`,
            notices: 'docs/THIRD_PARTY_AI_NOTICES.md',
          },
          runtime: {
            status: 'UNAVAILABLE',
            endpoint,
          },
        });
        return;
      }

      if (view === 'command-center') {
        const [stopsRes, runsRes, secRes] = await Promise.all([
          db.query(
            `SELECT scope FROM taxguard_ai_kill_switches WHERE tenant_id = $1 AND enabled = TRUE`,
            [actor.tenantId]
          ),
          db.query(
            `SELECT status, COUNT(*)::int AS count
             FROM taxguard_ai_workforce_advisories
             WHERE tenant_id = $1
             GROUP BY status`,
            [actor.tenantId]
          ),
          db.query(
            `SELECT COUNT(*)::int AS count
             FROM taxguard_ai_security_events
             WHERE tenant_id = $1 AND created_at >= NOW() - INTERVAL '24 hours'`,
            [actor.tenantId]
          ),
        ]);

        const runsByStatus: Record<string, number> = {};
        for (const r of runsRes.rows) {
          runsByStatus[String(r.status)] = Number(r.count);
        }

        const agentsByStatus: Record<string, number> = {
          DRAFT: CANONICAL_AGENTS.length - 1,
          RESERVED_FAIL_CLOSED: 1,
          ACTIVE: 0,
        };

        res.json({
          checked_at: new Date().toISOString(),
          sections: [
            { id: 'knowledge', name: 'Knowledge Engine', summary: 'Versioned statutory and regulatory tax authority pipeline.' },
            { id: 'inference', name: 'AI Inference', summary: 'Private inference plane and third-party model provenance.' },
            { id: 'tax_preparation', name: 'Tax Preparation', summary: '18-stage operating workflow and bounded A00–A60 advisory agents.' },
            { id: 'governance', name: 'Human Governance', summary: 'Maker-checker review, kill switches, and immutable audit trails.' },
            { id: 'evaluation', name: 'Evaluation Center', summary: 'Offline evaluation suites and activation gating.' },
            { id: 'operations', name: 'System Operations', summary: 'Database durability, security events, and provider readiness.' },
          ],
          modules: [
            {
              id: 'ai-workforce-registry',
              section: 'tax_preparation',
              name: 'Canonical A00–A60 Workforce Registry',
              status: 'IMPLEMENTED',
              description: 'All 61 canonical agent identities preserved; A39 strictly fail-closed pending owner definition.',
              evidence: ['src/ai/registry.ts', 'src/ai/workforceMatrix.ts', 'src/server/ai/workforceEngine.ts'],
              gate: 'Owner commissioning required before live agent activation',
            },
            {
              id: 'ai-governance-plane',
              section: 'governance',
              name: 'AI Governance Control Plane & Kill Switches',
              status: 'IMPLEMENTED',
              description: 'PostgreSQL-backed emergency stops, governance decisions, security events, and maker-checker review.',
              evidence: ['src/server/routes/aiGovernance.routes.ts', 'src/server/routes/aiWorkforce.routes.ts'],
              gate: 'GOVERNANCE_ADMIN_ROLES required for kill switch activation',
              live: 'governance',
            },
            {
              id: 'knowledge-engine',
              section: 'knowledge',
              name: 'Tax Authority Knowledge Engine',
              status: 'UNAVAILABLE',
              description: 'External staging corpus snapshot is not connected in this local environment.',
              evidence: ['docs/development/ai-architecture-overview-reconciliation.md'],
              blocker: 'Hosted knowledge snapshot artifact not mounted in local runtime',
              live: 'knowledge',
            },
            {
              id: 'private-inference',
              section: 'inference',
              name: 'Private Inference Runtime',
              status: 'UNAVAILABLE',
              description: 'Private model endpoint is not provisioned in this workspace; zero data leaves to external LLMs.',
              evidence: ['docs/THIRD_PARTY_AI_NOTICES.md'],
              blocker: 'Private inference host commissioning pending',
              live: 'inference',
            },
            {
              id: 'evaluation-gate',
              section: 'evaluation',
              name: 'Agent Evaluation Framework (Proposal 20261018140000)',
              status: 'BLOCKED',
              description: 'Evaluation framework migration is review-only; 0 of 61 agents pass activation gate.',
              evidence: ['src/components/admin/AiEvaluationView.tsx'],
              blocker: 'Owner approval and hosted PostgreSQL migration cutover required',
            },
            {
              id: 'durable-store',
              section: 'operations',
              name: 'Durable PostgreSQL Persistence & Audit Trail',
              status: 'IMPLEMENTED',
              description: `Connected via ${db.driver} (${db.durable ? 'durable storage' : 'isolated test store'}) with append-only audit logs.`,
              evidence: ['src/server/db/database.ts'],
            },
          ],
          lifecycle: [
            {
              id: 'stage-1',
              name: 'Foundation, Auth, RBAC & Durable Store',
              status: 'IN_PROGRESS',
              evidence: ['src/server/db/database.ts', 'src/server/middleware/auth.ts'],
              blockers: ['Hosted Supabase/PostgreSQL production credentials pending owner cutover'],
              gates: ['Automated DB & HTTP contract tests'],
            },
            {
              id: 'stage-2',
              name: 'AI Workforce Governance & Bounded Advisory Layer',
              status: 'IN_PROGRESS',
              evidence: ['src/server/ai/workforceEngine.ts', 'src/server/routes/aiGovernance.routes.ts'],
              blockers: ['Owner commissioning of individual agents & A39 responsibility definition'],
              gates: ['Maker-checker review & kill-switch enforcement tests'],
            },
            {
              id: 'stage-3',
              name: 'Hosted Staging Acceptance & External Providers',
              status: 'BLOCKED',
              evidence: ['docs/PROVIDER_COMMISSIONING.md'],
              blockers: ['External IRS MeF, e-sign, OCR, payment, and private inference commissioning'],
              gates: ['Owner staging sign-off'],
            },
          ],
          governance: {
            agents_by_status: agentsByStatus,
            runs_by_status: runsByStatus,
            global_stop: stopsRes.rows.some((r) => r.scope === 'GLOBAL'),
            active_stops: stopsRes.rows.length,
            security_events_24h: Number(secRes.rows[0]?.count ?? 0),
          },
          knowledge: {
            status: 'UNAVAILABLE',
            code: 'KNOWLEDGE_STATUS_UNAVAILABLE',
          },
          inference: {
            status: 'UNAVAILABLE',
          },
        });
        return;
      }

      res.status(404).json({
        code: 'AI_CONTROL_CENTER_VIEW_NOT_FOUND',
        error: `Unknown AI Control Center view "${view}".`,
      });
    } catch {
      res.status(503).json({
        code: 'AI_GOVERNANCE_STORE_UNAVAILABLE',
        error: 'The AI governance service is temporarily unavailable.',
      });
    }
  });

  return router;
}
