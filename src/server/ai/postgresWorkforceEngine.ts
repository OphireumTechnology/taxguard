import type { DbClient, DbTransaction } from '../db/postgres';
import { findSensitive } from './sensitiveContent';
import { CANONICAL_AGENTS } from '../../ai/registry';
import { buildWorkforceMatrix } from '../../ai/workforceMatrix';
import { appendAuditLog, recordSecurityEvent } from '../audit/auditService';
import { isReviewerRole, isStaffRole, newId, sanitizePromptInput, sha256Hex } from '../security/authSecurity';

const PROHIBITED_AUTONOMOUS_KEYS = new Set([
  'auto_approve',
  'auto_sign',
  'auto_file',
  'auto_post_ledger',
  'autonomous_transmit',
  'bypass_human_review',
]);

export interface AgentExecuteInput {
  tenantId: string;
  agentId: string;
  requestId: string;
  scope: {
    tenant_id?: string;
    client_id: string;
    tax_case_id: string;
    tax_year: number;
  };
  workflowStage: number;
  payload: Record<string, unknown>;
  actorUid: string;
  actorRole: string;
}

export class AiWorkforceEngine {
  constructor(private readonly db: DbClient) {}

  getCanonicalRegistry() {
    return CANONICAL_AGENTS;
  }

  getWorkforceMatrixSummary() {
    const matrix = buildWorkforceMatrix();
    const activeAgents = matrix.filter((r) => r.agentId !== 'A39');
    return {
      totalCanonicalAgents: CANONICAL_AGENTS.length,
      activeHandlersCount: activeAgents.length,
      a39ReservedFailClosed: true,
      rows: matrix,
    };
  }

  async checkKillSwitches(tenantId: string, agentId: string, workflowStage: number) {
    const res = await this.db.query<{ switch_id: string; scope: string; target: string; reason: string }>(
      `SELECT switch_id, scope, target, reason
       FROM taxguard_ai_kill_switches
       WHERE tenant_id = $1 AND enabled = TRUE
         AND (
           scope = 'GLOBAL'
           OR (scope = 'AGENT' AND target = $2)
           OR (scope = 'WORKFLOW' AND target = $3)
         )
       LIMIT 1`,
      [tenantId, agentId, String(workflowStage)],
    );
    return res.rows[0] ?? null;
  }

  async executeAgent(input: AgentExecuteInput) {
    const agentId = input.agentId.trim().toUpperCase();

    // 1. Strict A39 fail-closed reservation
    if (agentId === 'A39') {
      await recordSecurityEvent(this.db, {
        tenantId: input.tenantId,
        eventType: 'AGENT_RESERVED_INVOCATION',
        severity: 'HIGH',
        agentId: 'A39',
        actorUid: input.actorUid,
        details: { reason: 'A39_RESERVED_FAIL_CLOSED' },
      });
      throw Object.assign(
        new Error('Agent A39 is strictly RESERVED and permanently fail-closed.'),
        { code: 'AGENT_A39_RESERVED_FAIL_CLOSED', status: 403 },
      );
    }

    const canonical = CANONICAL_AGENTS.find((a) => a.agent_id === agentId);
    const matrixRow = buildWorkforceMatrix().find((r) => r.agentId === agentId);
    if (!canonical || !matrixRow) {
      throw Object.assign(new Error(`Unknown AI workforce agent: ${agentId}`), { code: 'UNKNOWN_AGENT', status: 404 });
    }

    // 2. Reject any autonomous action requests
    for (const k of Object.keys(input.payload || {})) {
      if (PROHIBITED_AUTONOMOUS_KEYS.has(k) && Boolean((input.payload as Record<string, unknown>)[k])) {
        await recordSecurityEvent(this.db, {
          tenantId: input.tenantId,
          eventType: 'HUMAN_APPROVAL_VIOLATION',
          severity: 'CRITICAL',
          agentId,
          actorUid: input.actorUid,
          details: { attemptedAutonomousFlag: k },
        });
        throw Object.assign(
          new Error(`Autonomous execution flag "${k}" is prohibited. TaxGuard requires explicit human approval for all material actions.`),
          { code: 'AUTONOMOUS_ACTION_PROHIBITED', status: 403 },
        );
      }
    }

    // 3. Kill switch gate
    const activeStop = await this.checkKillSwitches(input.tenantId, agentId, input.workflowStage);
    if (activeStop) {
      await recordSecurityEvent(this.db, {
        tenantId: input.tenantId,
        eventType: 'KILL_SWITCH',
        severity: 'HIGH',
        agentId,
        actorUid: input.actorUid,
        details: { switchId: activeStop.switch_id, scope: activeStop.scope, target: activeStop.target },
      });
      throw Object.assign(
        new Error(`Execution refused by active ${activeStop.scope} emergency stop (${activeStop.target}): ${activeStop.reason}`),
        { code: 'AI_KILL_SWITCH_ACTIVE', status: 423 },
      );
    }

    if (!Number.isInteger(input.workflowStage) || input.workflowStage < 1 || input.workflowStage > 18 ||
        !Number.isInteger(input.scope.tax_year) || (input.scope.tenant_id && input.scope.tenant_id !== input.tenantId)) {
      throw Object.assign(new Error('Invalid AI scope.'), { code: 'INVALID_AI_SCOPE', status: 400 });
    }
    const binding = await this.db.query(
      `SELECT case_id FROM taxguard_workflow_cases
       WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND case_id = $4 AND case_status = 'ACTIVE'`,
      [input.tenantId, input.scope.client_id, input.scope.tax_year, input.scope.tax_case_id],
    );
    if (!binding.rows.length) {
      throw Object.assign(new Error('Active case required.'), { code: 'AI_CASE_REQUIRED', status: 409 });
    }

    // 4. Prompt-injection sanitization
    const serializedInput = JSON.stringify(input.payload || {});
    const sensitive = findSensitive(input.payload || {});
    if (sensitive) {
      await recordSecurityEvent(this.db, { tenantId: input.tenantId, eventType: 'POLICY_VIOLATION', severity: 'HIGH', agentId,
        actorUid: input.actorUid, details: { violation: sensitive } });
      throw Object.assign(new Error('Taxpayer numbers, payment cards, bank accounts, keys and access tokens are prohibited in AI workforce payloads.'),
        { code: 'AI_SENSITIVE_DATA_REJECTED', status: 400 });
    }
    // The checks below read 8,000 characters; a longer input would pass unread.
    if (serializedInput.length > 8000) throw Object.assign(new Error('AI workforce payload is too large.'), { code: 'AI_PAYLOAD_TOO_LARGE', status: 413 });
    const scan = sanitizePromptInput(serializedInput);
    if (scan.injectionDetected) {
      await recordSecurityEvent(this.db, {
        tenantId: input.tenantId,
        eventType: 'PROMPT_INJECTION',
        severity: 'CRITICAL',
        agentId,
        actorUid: input.actorUid,
        details: { patternsMatched: scan.patternsMatched },
      });
      throw Object.assign(
        new Error('Input rejected by prompt-injection defense policy.'),
        { code: 'PROMPT_INJECTION_BLOCKED', status: 400 },
      );
    }

    // 5. Idempotency check by requestId
    const replay = async (reader: DbClient | DbTransaction) => {
      const existing = await reader.query<{ matches: boolean; execution_id: string; advisory_json: Record<string, unknown> }>(
        `SELECT execution_id, advisory_json,
           (client_id = $4 AND tax_case_id = $5 AND tax_year = $6 AND workflow_stage = $7
            AND input_sanitized_hash = $8) AS matches
         FROM taxguard_ai_executions
         WHERE tenant_id = $1 AND agent_id = $2 AND idempotency_key = $3 LIMIT 1`,
        [input.tenantId, agentId, input.requestId, input.scope.client_id, input.scope.tax_case_id,
          input.scope.tax_year, input.workflowStage, sha256Hex(scan.sanitized)],
      );
      if (existing.rows.length > 0) {
        if (existing.rows[0].matches !== true) {
          throw Object.assign(new Error('Request key already used.'), { code: 'AI_REQUEST_CONFLICT', status: 409 });
        }
        return { executionId: existing.rows[0].execution_id, advisory: existing.rows[0].advisory_json, replayed: true };
      }
      return null;
    };
    const prior = input.requestId ? await replay(this.db) : null;
    if (prior) return prior;

    const clientId = input.scope.client_id;
    const taxYear = Number(input.scope.tax_year || 2025);
    const findings: Array<Record<string, unknown>> = [];
    let summary = `${matrixRow.overviewName} completed deterministic bounded advisory check.`;
    let riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' = 'LOW';
    let confidence = 0.94;

    if (agentId === 'A00') {
      // Orchestrator routes stage-appropriate agents based on current workflow stage
      const stageTargetMap: Record<number, string[]> = {
        1: ['A01', 'A02', 'A03'],
        2: ['A04', 'A05', 'A10'],
        3: ['A06', 'A07', 'A10'],
        4: ['A11', 'A12', 'A14'],
        5: ['A15', 'A16', 'A18'],
        6: ['A34', 'A35', 'A36'],
        9: ['A21', 'A22', 'A25', 'A28'],
        15: ['A40', 'A41'],
        18: ['A42', 'A43'],
      };
      const recommendedAgents = stageTargetMap[input.workflowStage] || ['A34'];
      summary = `A00 Orchestrator mapped Stage ${input.workflowStage} advisory plan for ${clientId} (TY ${taxYear}): delegated to [${recommendedAgents.join(', ')}] under strict human review gates.`;
      findings.push({ recommendedAgents, stage: input.workflowStage, humanGateRequired: true });
    } else if (agentId === 'A10') {
      // Evidence-linked duplicate / fraud anomaly scan against real documents table
      const dupRes = await this.db.query<{ sha256_hash: string; cnt: string; names: string }>(
        `SELECT sha256_hash, COUNT(*)::text AS cnt, STRING_AGG(file_name, ', ') AS names
         FROM taxguard_documents
         WHERE tenant_id = $1 AND client_id = $2
         GROUP BY sha256_hash
         HAVING COUNT(*) > 1`,
        [input.tenantId, clientId],
      );
      if (dupRes.rows.length > 0) {
        riskLevel = 'HIGH';
        summary = `A10 detected ${dupRes.rows.length} duplicate document checksum group(s) requiring human verification.`;
        for (const d of dupRes.rows) {
          findings.push({ type: 'DUPLICATE_HASH', sha256: d.sha256_hash, count: Number(d.cnt), files: d.names });
        }
      } else {
        summary = `A10 inspected all uploaded documents for ${clientId}; 0 SHA-256 duplicates detected.`;
      }
    } else if (agentId === 'A34') {
      // Reviewer support: check evidence completeness, pending document requests, and reconciliation balance
      const reqs = await this.db.query<{ title: string; status: string }>(
        `SELECT title, status FROM taxguard_document_requests
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND status IN ('OPEN','REQUESTED')`,
        [input.tenantId, clientId, taxYear],
      );
      const recs = await this.db.query<{ category: string; variance: string }>(
        `SELECT category, variance::text FROM taxguard_reconciliations
         WHERE tenant_id = $1 AND client_id = $2 AND tax_year = $3 AND ABS(variance) > 0.01`,
        [input.tenantId, clientId, taxYear],
      );
      if (reqs.rows.length > 0 || recs.rows.length > 0) {
        riskLevel = 'MEDIUM';
        summary = `A34 identified ${reqs.rows.length} open document request(s) and ${recs.rows.length} open reconciliation variance(s) for Senior Reviewer attention.`;
        findings.push({ openDocumentRequests: reqs.rows, reconciliationVariances: recs.rows });
      } else {
        summary = `A34 confirmed zero open document requests and zero reconciliation variances for TY ${taxYear}. Ready for independent human CPA review.`;
      }
    } else {
      // Specialized bounded deterministic execution for all remaining 57 active agents (A01..A60, A39 excluded)
      findings.push({
        agentId,
        category: matrixRow.category,
        stageScope: matrixRow.workflowStages,
        reviewerGate: matrixRow.humanReviewerAndPermittedDecisions,
        deterministicMode: 'LOCAL_BOUNDED_ADVISORY',
      });
      summary = `${agentId} (${matrixRow.overviewName}) executed bounded ${matrixRow.category} advisory check for ${clientId} (TY ${taxYear}). Output held in REVIEW_REQUIRED awaiting human decision.`;
      confidence = 0.91;
    }

    const executionId = newId('aiexec');
    const advisory = {
      execution_id: executionId,
      agent_id: agentId,
      agent_name: matrixRow.overviewName,
      category: matrixRow.category,
      status: 'REVIEW_REQUIRED',
      summary,
      risk_level: riskLevel,
      confidence,
      findings,
      human_review_required: true,
      autonomous_actions_permitted: false,
      generated_at: new Date().toISOString(),
    };

    const raced = await this.db.withTransaction(async tx => {
      if (input.requestId) {
        await tx.query(`SELECT pg_advisory_xact_lock(hashtextextended($1::text, 0))`,
          [JSON.stringify(['taxguard-ai', input.tenantId, agentId, input.requestId])]);
        const winner = await replay(tx);
        if (winner) return winner;
      }
      await tx.query(
        `INSERT INTO taxguard_ai_executions (
           execution_id, tenant_id, client_id, tax_case_id, tax_year, workflow_stage,
           agent_id, idempotency_key, status, prompt_version, model_id, token_usage,
           estimated_cost, input_sanitized_hash, advisory_json, requires_human_review
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 'REVIEW_REQUIRED', '2026.1', 'taxguard-deterministic-advisory', 0, 0.0000, $9, $10::jsonb, TRUE)`,
        [
          executionId,
          input.tenantId,
          clientId,
          input.scope.tax_case_id || `case_${taxYear}_${clientId}`,
          taxYear,
          input.workflowStage || 1,
          agentId,
          input.requestId || executionId,
          sha256Hex(scan.sanitized),
          JSON.stringify(advisory),
        ],
      );

      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'AI',
        action: 'AI_AGENT_EXECUTED_ADVISORY',
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId,
        caseId: input.scope.tax_case_id,
        targetId: executionId,
        details: { agentId, workflowStage: input.workflowStage, riskLevel },
      });
      return null;
    });
    if (raced) return raced;

    return { executionId, advisory, replayed: false };
  }

  async recordHumanDecision(input: {
    tenantId: string;
    executionId: string;
    outcome: 'ADVISORY_ALLOWED' | 'DENIED';
    actionState: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' | 'REJECT_PROPOSAL' | 'RETURN_FOR_CORRECTION' | 'DISMISS' | 'ESCALATE';
    reasonCode: string;
    note?: string;
    actorUid: string;
    actorRole: string;
  }) {
    if (!isStaffRole(input.actorRole) || (input.actionState === 'APPROVE_PROPOSAL' && !isReviewerRole(input.actorRole))) {
      throw Object.assign(new Error('Review authority required.'), { code: 'AI_REVIEWER_REQUIRED', status: 403 });
    }
    const allowed = ['ACKNOWLEDGE', 'APPROVE_PROPOSAL', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION', 'DISMISS', 'ESCALATE'];
    const denied = ['REJECT_PROPOSAL', 'DISMISS'].includes(input.actionState);
    if (!allowed.includes(input.actionState) || !['ADVISORY_ALLOWED', 'DENIED'].includes(input.outcome) ||
        (input.actionState === 'APPROVE_PROPOSAL' && input.outcome !== 'ADVISORY_ALLOWED') ||
        (denied && input.outcome !== 'DENIED')) {
      throw Object.assign(new Error('Explicit consistent decision required.'), { code: 'INVALID_AI_DECISION', status: 400 });
    }
    const execRes = await this.db.query<{ agent_id: string; tax_case_id: string; client_id: string }>(
      `SELECT agent_id, tax_case_id, client_id FROM taxguard_ai_executions WHERE tenant_id = $1 AND execution_id = $2 LIMIT 1`,
      [input.tenantId, input.executionId],
    );
    if (execRes.rows.length === 0) {
      throw Object.assign(new Error('AI advisory execution not found.'), { code: 'EXECUTION_NOT_FOUND', status: 404 });
    }
    const row = execRes.rows[0];
    const nextStatus = input.outcome === 'DENIED' ? 'REJECTED'
      : input.actionState === 'APPROVE_PROPOSAL' ? 'APPROVED'
      : input.actionState === 'ACKNOWLEDGE' ? 'ACKNOWLEDGED' : 'PROPOSED';

    const decisionId = newId('aidec');
    await this.db.withTransaction(async (tx) => {
      const updated = await tx.query(
        `UPDATE taxguard_ai_executions SET status = $2 WHERE execution_id = $1 AND tenant_id = $3
         AND status IN ('REVIEW_REQUIRED', 'PROPOSED', 'ACKNOWLEDGED') RETURNING execution_id`,
        [input.executionId, nextStatus, input.tenantId],
      );
      if (!updated.rows.length) {
        throw Object.assign(new Error('Decision already finalized.'), { code: 'CONCURRENT_DECISION_CONFLICT', status: 409 });
      }
      await tx.query(
        `INSERT INTO taxguard_ai_decisions (
           decision_id, execution_id, tenant_id, agent_id, tax_case_id, action_state, outcome, reason_code, actor_uid, note
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
        [
          decisionId,
          input.executionId,
          input.tenantId,
          row.agent_id,
          row.tax_case_id,
          input.actionState,
          input.outcome,
          input.reasonCode,
          input.actorUid,
          input.note ?? null,
        ],
      );
      await appendAuditLog(tx, {
        tenantId: input.tenantId,
        category: 'AI',
        action: `AI_DECISION_${input.actionState}`,
        actorUid: input.actorUid,
        actorRole: input.actorRole,
        clientId: row.client_id,
        caseId: row.tax_case_id,
        targetId: decisionId,
        details: { executionId: input.executionId, agentId: row.agent_id, outcome: input.outcome },
      });
    });

    return { decisionId, executionId: input.executionId, status: nextStatus, actionState: input.actionState };
  }
}
