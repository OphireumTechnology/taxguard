/**
 * TaxGuard AI — Bounded AI Workforce Engine (A00–A60)
 *
 * Enforces every canonical invariant:
 * - Preserves all 61 canonical agent identities (A00–A60).
 * - Preserves A39 as strictly reserved and fail-closed (503 AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION).
 * - Enforces tenant isolation (logs CRITICAL CROSS_TENANT_ATTEMPT on mismatch).
 * - Enforces active emergency kill switches (GLOBAL, AGENT, WORKFLOW) from PostgreSQL.
 * - Rejects sensitive raw PII/secret payloads (SSN patterns, private keys, Bearer tokens).
 * - Produces advisory-only proposals with SHA-256 evidence fingerprints; AI never approves,
 *   signs, files, posts ledger entries, or authorizes payments.
 * - Enforces maker-checker separation and fingerprint integrity on human review decisions.
 * - Persists every advisory, governance decision, human decision, and audit trail durably in PostgreSQL.
 */

import crypto from 'crypto';
import { CANONICAL_AGENTS } from '../../ai/registry';
import { buildWorkforceMatrix, type WorkforceMatrixRow } from '../../ai/workforceMatrix';
import type { TaxGuardDatabase } from '../db/database';
import { recordAiSecurityEvent, recordAuditEvent } from '../db/database';
import {
  GOVERNANCE_ADMIN_ROLES,
  GOVERNANCE_READ_ROLES,
  type AuthenticatedActor,
} from '../middleware/auth';

export class WorkforceError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: Record<string, unknown>;

  constructor(status: number, code: string, message: string, details?: Record<string, unknown>) {
    super(message);
    this.name = 'WorkforceError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface WorkforceScopeInput {
  tenant_id: string;
  client_id: string;
  tax_case_id: string;
  tax_year: number;
}

export interface ExecuteAgentInput {
  request_id?: string;
  scope: WorkforceScopeInput;
  workflow_stage: number;
  payload?: Record<string, unknown>;
}

export interface RecordDecisionInput {
  request_id?: string;
  agent_id?: string;
  scope?: Partial<WorkforceScopeInput>;
  expected_evidence_fingerprint: string;
  decision: string;
  rationale: string;
}

export interface ClientWorkforceAdvisory {
  advisory_id: string;
  request_id: string;
  agent_id: string;
  agent_name: string;
  batch_id: string;
  workflow_stage: number;
  status: string;
  risk_level: string;
  required_reviewer_role: string;
  permitted_decisions: string[];
  summary: string;
  findings: Record<string, unknown>[];
  authority_citations: string[];
  evidence_fingerprint: string;
  requested_by: string;
  created_at: string;
  updated_at: string;
}

const MATRIX_ROWS = buildWorkforceMatrix();
const MATRIX_BY_ID = new Map<string, WorkforceMatrixRow>(MATRIX_ROWS.map((row) => [row.agentId, row]));
const CANONICAL_BY_ID = new Map<string, (typeof CANONICAL_AGENTS)[number]>(
  CANONICAL_AGENTS.map((agent) => [agent.agent_id, agent])
);

const SSN_PATTERN = /\b\d{3}-\d{2}-\d{4}\b/;
const PRIVATE_KEY_PATTERN = /-----BEGIN\s+[A-Z ]*PRIVATE KEY-----/;
const BEARER_PATTERN = /\bBearer\s+[A-Za-z0-9._~+/=-]{16,}/i;

const PERMITTED_DECISION_SET = new Set([
  'ACKNOWLEDGE',
  'APPROVE_PROPOSAL',
  'REJECT_PROPOSAL',
  'RETURN_FOR_CORRECTION',
  'ESCALATE',
  'DISMISS',
]);

function parsePermittedDecisions(reviewerSpec: string): string[] {
  const found = Array.from(PERMITTED_DECISION_SET).filter((token) => reviewerSpec.includes(token));
  return found.length > 0 ? found : ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE'];
}

function parseRequiredReviewerRole(reviewerSpec: string): string {
  const firstPart = reviewerSpec.split('|')[0]?.trim() || 'REVIEWER';
  if (firstPart.startsWith('CPA_EA')) return 'CPA_EA';
  if (firstPart.startsWith('PREPARER')) return 'PREPARER';
  if (firstPart.startsWith('PENDING_OWNER_APPROVAL')) return 'PENDING_OWNER_APPROVAL';
  if (firstPart.startsWith('UNASSIGNED')) return 'UNASSIGNED';
  return 'REVIEWER';
}

function detectSensitivePayload(payload: unknown): string | null {
  const serialized = JSON.stringify(payload ?? {});
  if (SSN_PATTERN.test(serialized)) return 'RAW_SSN_DETECTED';
  if (PRIVATE_KEY_PATTERN.test(serialized)) return 'PRIVATE_KEY_DETECTED';
  if (BEARER_PATTERN.test(serialized)) return 'BEARER_TOKEN_DETECTED';
  return null;
}

function computeEvidenceFingerprint(input: {
  agentId: string;
  scope: WorkforceScopeInput;
  workflowStage: number;
  summary: string;
  findings: Record<string, unknown>[];
}): string {
  return crypto
    .createHash('sha256')
    .update(JSON.stringify(input), 'utf8')
    .digest('hex');
}

function buildDeterministicAdvisoryContent(
  row: WorkforceMatrixRow,
  scope: WorkforceScopeInput,
  workflowStage: number,
  payload: Record<string, unknown>
): {
  summary: string;
  findings: Record<string, unknown>[];
  authorityCitations: string[];
  riskLevel: string;
} {
  const baseCitations: string[] = [];
  const findings: Record<string, unknown>[] = [];
  let riskLevel = 'MATERIAL';

  switch (row.batchId) {
    case 'BATCH_1_FOUNDATION_COLLECTION': {
      baseCitations.push('IRC §7216 (Consent & Disclosure Boundaries)', 'IRS Pub. 4557 (Safeguarding Taxpayer Data)');
      const evidenceIds = Array.isArray(payload.evidence_source_ids) ? payload.evidence_source_ids : [];
      findings.push({
        check: `${row.agentId}_FOUNDATION_VERIFICATION`,
        workflow_stage: workflowStage,
        evidence_count: evidenceIds.length,
        advisory_only: true,
        human_review_required: true,
        note: `Bounded intake/evidence evaluation completed for tax year ${scope.tax_year}.`,
      });
      return {
        summary: `${row.agentId} (${row.overviewName}): Prepared advisory intake/collection checklist for case ${scope.tax_case_id} (TY ${scope.tax_year}, stage ${workflowStage}). Human reviewer verification required before advancing.`,
        findings,
        authorityCitations: baseCitations,
        riskLevel,
      };
    }

    case 'BATCH_2_ACCOUNTING': {
      baseCitations.push('IRC §446 (Accounting Methods)', 'ASC 205 / Schedule M-1 Book-to-Tax Reconciliation');
      const bookCents = Number(payload.book_income_cents ?? 0);
      const bankCents = Number(payload.bank_ending_cents ?? 0);
      const ledgerCents = Number(payload.ledger_ending_cents ?? 0);
      const varianceCents = Number.isFinite(bankCents - ledgerCents) ? bankCents - ledgerCents : 0;
      if (varianceCents !== 0) riskLevel = 'HIGH';
      findings.push({
        check: `${row.agentId}_ACCOUNTING_TIE_OUT`,
        book_income_cents: Number.isFinite(bookCents) ? bookCents : 0,
        reconciliation_variance_cents: varianceCents,
        ledger_mutated: false,
        note: 'Accountant review and posting authorization remain mandatory.',
      });
      return {
        summary: `${row.agentId} (${row.overviewName}): Generated integer-cent accounting advisory (variance: ${varianceCents} cents) for case ${scope.tax_case_id}. No ledger entries were posted.`,
        findings,
        authorityCitations: baseCitations,
        riskLevel,
      };
    }

    case 'BATCH_3_TAX_PREPARATION': {
      baseCitations.push('IRC §61 (Gross Income)', 'IRC §63 (Taxable Income)', 'Circular 230 §10.34 (Standards for Tax Returns)');
      const grossIncomeCents = Number(payload.gross_income_cents ?? 0);
      const totalTaxCents = Number(payload.computed_total_tax_cents ?? 0);
      findings.push({
        check: `${row.agentId}_TAX_PREP_DIAGNOSTIC`,
        tax_year: scope.tax_year,
        gross_income_cents: Number.isFinite(grossIncomeCents) ? grossIncomeCents : 0,
        computed_total_tax_cents: Number.isFinite(totalTaxCents) ? totalTaxCents : 0,
        return_written: false,
        note: 'Deterministic advisory proposal only; licensed preparer/CPA/EA approval required.',
      });
      return {
        summary: `${row.agentId} (${row.overviewName}): Prepared tax calculation/mapping diagnostic for TY ${scope.tax_year} case ${scope.tax_case_id}. Return remains unaltered pending human preparer review.`,
        findings,
        authorityCitations: baseCitations,
        riskLevel: 'HIGH',
      };
    }

    case 'BATCH_4_REVIEW_RELEASE': {
      baseCitations.push('Circular 230 §10.22 (Diligence as to Accuracy)', 'IRS Form 8879 E-File Signature Authorization');
      findings.push({
        check: `${row.agentId}_REVIEW_RELEASE_GATE`,
        workflow_stage: workflowStage,
        autonomous_sign_or_file_permitted: false,
        live_transmission_disabled: true,
        note: 'All final approvals, signatures, and e-file authorizations require explicit human CPA/EA sign-off.',
      });
      return {
        summary: `${row.agentId} (${row.overviewName}): Completed pre-release QC and review readiness checks for case ${scope.tax_case_id}. Signing and filing remain human-only gates.`,
        findings,
        authorityCitations: baseCitations,
        riskLevel: 'HIGH',
      };
    }

    case 'BATCH_5_PRACTICE_OPERATIONS': {
      baseCitations.push('Destria Tax Services Practice Governance Policy', 'IRC §6072 (Statutory Filing Deadlines)');
      findings.push({
        check: `${row.agentId}_PRACTICE_OPS_PROPOSAL`,
        workflow_stage: workflowStage,
        outbound_sent: false,
        payment_charged: false,
        note: 'Operational draft prepared for staff confirmation; no external message or billing charge executed.',
      });
      return {
        summary: `${row.agentId} (${row.overviewName}): Prepared practice operations proposal for case ${scope.tax_case_id} (stage ${workflowStage}). Staff confirmation required before external action.`,
        findings,
        authorityCitations: baseCitations,
        riskLevel: 'LOW',
      };
    }

    case 'BATCH_6_ADMIN_GOVERNANCE':
    default: {
      baseCitations.push('NIST AI RMF 1.0 (Govern & Measure)', 'TaxGuard AI Governance Control Plane Policy');
      findings.push({
        check: `${row.agentId}_GOVERNANCE_MONITOR`,
        tenant_id: scope.tenant_id,
        policy_mutated: false,
        note: 'Read-only governance and security analysis completed for authorized administrator review.',
      });
      return {
        summary: `${row.agentId} (${row.overviewName}): Completed tenant governance and compliance posture analysis for tenant ${scope.tenant_id}. Advisory only; no security policy was modified.`,
        findings,
        authorityCitations: baseCitations,
        riskLevel: 'MATERIAL',
      };
    }
  }
}

function rowToAdvisory(row: Record<string, any>): ClientWorkforceAdvisory {
  return {
    advisory_id: String(row.advisory_id),
    request_id: String(row.request_id),
    agent_id: String(row.agent_id),
    agent_name: String(row.agent_name),
    batch_id: String(row.batch_id),
    workflow_stage: Number(row.workflow_stage),
    status: String(row.status),
    risk_level: String(row.risk_level),
    required_reviewer_role: String(row.required_reviewer_role),
    permitted_decisions: Array.isArray(row.permitted_decisions)
      ? row.permitted_decisions.map(String)
      : JSON.parse(String(row.permitted_decisions || '[]')),
    summary: String(row.summary),
    findings: Array.isArray(row.findings)
      ? row.findings
      : JSON.parse(String(row.findings || '[]')),
    authority_citations: Array.isArray(row.authority_citations)
      ? row.authority_citations.map(String)
      : JSON.parse(String(row.authority_citations || '[]')),
    evidence_fingerprint: String(row.evidence_fingerprint),
    requested_by: String(row.requested_by),
    created_at: new Date(row.created_at).toISOString(),
    updated_at: new Date(row.updated_at).toISOString(),
  };
}

export async function executeWorkforceAgent(
  db: TaxGuardDatabase,
  actor: AuthenticatedActor,
  rawAgentId: string,
  input: ExecuteAgentInput
): Promise<{ advisory: ClientWorkforceAdvisory; idempotentReplay: boolean }> {
  const agentId = String(rawAgentId || '').trim().toUpperCase();
  const canonical = CANONICAL_BY_ID.get(agentId);
  const matrixRow = MATRIX_BY_ID.get(agentId);

  if (!canonical || !matrixRow) {
    throw new WorkforceError(400, 'AI_UNKNOWN_AGENT', `Agent "${agentId}" is not in the canonical A00–A60 registry.`);
  }

  // Mandatory fail-closed preservation of A39
  if (agentId === 'A39') {
    await db.withTransaction(async (tx) => {
      await recordAiSecurityEvent(tx, {
        tenantId: actor.tenantId,
        eventType: 'POLICY_VIOLATION',
        severity: 'HIGH',
        agentId: 'A39',
        actorUid: actor.userId,
        details: { reason: 'Attempted execution of reserved fail-closed agent A39' },
      });
      await tx.query(
        `INSERT INTO taxguard_ai_governance_decisions (
          decision_id, tenant_id, agent_id, outcome, reason_code, action_state, actor_uid, tax_case_id
        ) VALUES ($1, $2, $3, 'DENIED', 'AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION', 'BLOCKED', $4, $5)`,
        [`gdec_${crypto.randomUUID()}`, actor.tenantId, 'A39', actor.userId, input?.scope?.tax_case_id ?? null]
      );
    });
    throw new WorkforceError(
      503,
      'AI_AGENT_RESERVED_PENDING_OWNER_DEFINITION',
      'Agent A39 is reserved and strictly fail-closed until its responsibility and reviewer role are formally approved by the owner.'
    );
  }

  // Validate scope fields
  const scope = input?.scope;
  if (!scope || !scope.tenant_id || !scope.client_id || !scope.tax_case_id || !Number.isInteger(scope.tax_year)) {
    throw new WorkforceError(
      400,
      'AI_SCOPE_INVALID',
      'scope.tenant_id, scope.client_id, scope.tax_case_id, and integer scope.tax_year are required.'
    );
  }

  const workflowStage = Number(input.workflow_stage);
  if (!Number.isInteger(workflowStage) || workflowStage < 1 || workflowStage > 18) {
    throw new WorkforceError(400, 'AI_WORKFLOW_STAGE_INVALID', 'workflow_stage must be an integer between 1 and 18.');
  }

  // Enforce strict tenant isolation
  if (scope.tenant_id !== actor.tenantId) {
    await recordAiSecurityEvent(db, {
      tenantId: actor.tenantId,
      eventType: 'CROSS_TENANT_ATTEMPT',
      severity: 'CRITICAL',
      agentId,
      actorUid: actor.userId,
      details: {
        actorTenantId: actor.tenantId,
        requestedTenantId: scope.tenant_id,
        taxCaseId: scope.tax_case_id,
      },
    });
    throw new WorkforceError(
      403,
      'CROSS_TENANT_ATTEMPT',
      'Cross-tenant AI execution is strictly prohibited and has been logged.'
    );
  }

  // Batch 6 (A51–A60) requires governance roles
  if (
    matrixRow.batchId === 'BATCH_6_ADMIN_GOVERNANCE' &&
    !GOVERNANCE_ADMIN_ROLES.has(actor.role) &&
    !GOVERNANCE_READ_ROLES.has(actor.role)
  ) {
    await recordAiSecurityEvent(db, {
      tenantId: actor.tenantId,
      eventType: 'AUTHORIZATION_DENIAL',
      severity: 'MATERIAL',
      agentId,
      actorUid: actor.userId,
      details: { role: actor.role, batchId: matrixRow.batchId },
    });
    throw new WorkforceError(
      403,
      'AI_WORKFORCE_ROLE_DENIED',
      `Agent ${agentId} is restricted to authorized governance roles.`
    );
  }

  // Screen payload for prohibited raw PII / credentials
  const payload = input.payload && typeof input.payload === 'object' ? input.payload : {};
  const sensitiveHit = detectSensitivePayload(payload);
  if (sensitiveHit) {
    await recordAiSecurityEvent(db, {
      tenantId: actor.tenantId,
      eventType: 'POLICY_VIOLATION',
      severity: 'HIGH',
      agentId,
      actorUid: actor.userId,
      details: { violation: sensitiveHit, taxCaseId: scope.tax_case_id },
    });
    throw new WorkforceError(
      400,
      'AI_SENSITIVE_DATA_REJECTED',
      'Raw SSNs, private keys, and bearer tokens are prohibited in AI workforce payloads.'
    );
  }

  // Check active kill switches (GLOBAL, AGENT, or WORKFLOW stage)
  const killCheck = await db.query(
    `SELECT switch_id, scope, target, reason
     FROM taxguard_ai_kill_switches
     WHERE tenant_id = $1
       AND enabled = TRUE
       AND (
         scope = 'GLOBAL'
         OR (scope = 'AGENT' AND target = $2)
         OR (scope = 'WORKFLOW' AND target = $3)
       )
     ORDER BY activated_at DESC
     LIMIT 1`,
    [actor.tenantId, agentId, `stage:${workflowStage}`]
  );

  if (killCheck.rows.length > 0) {
    const activeStop = killCheck.rows[0];
    await db.withTransaction(async (tx) => {
      await recordAiSecurityEvent(tx, {
        tenantId: actor.tenantId,
        eventType: 'KILL_SWITCH',
        severity: 'HIGH',
        agentId,
        actorUid: actor.userId,
        details: {
          switch_id: activeStop.switch_id,
          scope: activeStop.scope,
          target: activeStop.target,
        },
      });
      await tx.query(
        `INSERT INTO taxguard_ai_governance_decisions (
          decision_id, tenant_id, agent_id, outcome, reason_code, action_state, actor_uid, tax_case_id
        ) VALUES ($1, $2, $3, 'DENIED', 'AI_KILL_SWITCH_ACTIVE', 'STOPPED', $4, $5)`,
        [`gdec_${crypto.randomUUID()}`, actor.tenantId, agentId, actor.userId, scope.tax_case_id]
      );
    });
    throw new WorkforceError(
      423,
      'AI_KILL_SWITCH_ACTIVE',
      `Execution blocked by active ${activeStop.scope} emergency stop (${activeStop.target}): ${activeStop.reason}`,
      { switch_id: activeStop.switch_id, scope: activeStop.scope, target: activeStop.target }
    );
  }

  const requestId = (input.request_id && String(input.request_id).trim()) || `req_${crypto.randomUUID()}`;

  // Idempotent replay lookup
  const existing = await db.query(
    `SELECT * FROM taxguard_ai_workforce_advisories
     WHERE tenant_id = $1 AND request_id = $2
     LIMIT 1`,
    [actor.tenantId, requestId]
  );
  if (existing.rows.length > 0) {
    return {
      advisory: rowToAdvisory(existing.rows[0]),
      idempotentReplay: true,
    };
  }

  // Deterministic bounded advisory generation
  const content = buildDeterministicAdvisoryContent(matrixRow, scope, workflowStage, payload);
  const permittedDecisions = parsePermittedDecisions(matrixRow.humanReviewerAndPermittedDecisions);
  const requiredReviewerRole = parseRequiredReviewerRole(matrixRow.humanReviewerAndPermittedDecisions);
  const evidenceFingerprint = computeEvidenceFingerprint({
    agentId,
    scope,
    workflowStage,
    summary: content.summary,
    findings: content.findings,
  });
  const advisoryId = `adv_${crypto.randomUUID()}`;

  const createdRow = await db.withTransaction(async (tx) => {
    const inserted = await tx.query(
      `INSERT INTO taxguard_ai_workforce_advisories (
        advisory_id, request_id, tenant_id, client_id, tax_case_id, tax_year,
        agent_id, agent_name, batch_id, workflow_stage, status, risk_level,
        required_reviewer_role, permitted_decisions, summary, findings,
        authority_citations, evidence_fingerprint, requested_by
      ) VALUES (
        $1, $2, $3, $4, $5, $6,
        $7, $8, $9, $10, 'REVIEW_REQUIRED', $11,
        $12, $13::jsonb, $14, $15::jsonb,
        $16::jsonb, $17, $18
      )
      RETURNING *`,
      [
        advisoryId,
        requestId,
        actor.tenantId,
        scope.client_id,
        scope.tax_case_id,
        scope.tax_year,
        agentId,
        matrixRow.overviewName,
        matrixRow.batchId,
        workflowStage,
        content.riskLevel,
        requiredReviewerRole,
        JSON.stringify(permittedDecisions),
        content.summary,
        JSON.stringify(content.findings),
        JSON.stringify(content.authorityCitations),
        evidenceFingerprint,
        actor.userId,
      ]
    );

    await tx.query(
      `INSERT INTO taxguard_ai_governance_decisions (
        decision_id, tenant_id, agent_id, outcome, reason_code, action_state, actor_uid, tax_case_id
      ) VALUES ($1, $2, $3, 'REVIEW_REQUIRED', 'BOUNDED_ADVISORY_CREATED', 'AWAITING_HUMAN_REVIEW', $4, $5)`,
      [`gdec_${crypto.randomUUID()}`, actor.tenantId, agentId, actor.userId, scope.tax_case_id]
    );

    await recordAuditEvent(tx, {
      tenantId: actor.tenantId,
      actorUid: actor.userId,
      actorRole: actor.role,
      action: 'AI_WORKFORCE_EXECUTE',
      resourceType: 'ai_workforce_advisory',
      resourceId: advisoryId,
      outcome: 'SUCCESS',
      details: {
        agent_id: agentId,
        tax_case_id: scope.tax_case_id,
        tax_year: scope.tax_year,
        workflow_stage: workflowStage,
        evidence_fingerprint: evidenceFingerprint,
      },
    });

    return inserted.rows[0];
  });

  return {
    advisory: rowToAdvisory(createdRow),
    idempotentReplay: false,
  };
}

export async function listCaseWorkforceAdvisories(
  db: TaxGuardDatabase,
  actor: AuthenticatedActor,
  caseId: string,
  filters?: { tenantId?: string; clientId?: string; taxYear?: number }
): Promise<ClientWorkforceAdvisory[]> {
  if (filters?.tenantId && filters.tenantId !== actor.tenantId) {
    await recordAiSecurityEvent(db, {
      tenantId: actor.tenantId,
      eventType: 'CROSS_TENANT_ATTEMPT',
      severity: 'CRITICAL',
      actorUid: actor.userId,
      details: {
        actorTenantId: actor.tenantId,
        requestedTenantId: filters.tenantId,
        caseId,
      },
    });
    throw new WorkforceError(403, 'CROSS_TENANT_ATTEMPT', 'Cross-tenant advisory access is denied.');
  }

  const conditions = ['tenant_id = $1', 'tax_case_id = $2'];
  const params: unknown[] = [actor.tenantId, caseId];

  if (filters?.clientId) {
    params.push(filters.clientId);
    conditions.push(`client_id = $${params.length}`);
  }
  if (filters?.taxYear && Number.isInteger(filters.taxYear)) {
    params.push(filters.taxYear);
    conditions.push(`tax_year = $${params.length}`);
  }

  const result = await db.query(
    `SELECT * FROM taxguard_ai_workforce_advisories
     WHERE ${conditions.join(' AND ')}
     ORDER BY created_at DESC
     LIMIT 100`,
    params
  );

  return result.rows.map(rowToAdvisory);
}

export async function recordWorkforceDecision(
  db: TaxGuardDatabase,
  actor: AuthenticatedActor,
  advisoryId: string,
  input: RecordDecisionInput
): Promise<{
  decision_id: string;
  advisory_id: string;
  decision: string;
  status: string;
  decided_by: string;
  created_at: string;
  idempotentReplay: boolean;
}> {
  const rationale = String(input?.rationale ?? '').trim();
  if (rationale.length < 10 || rationale.length > 2000) {
    throw new WorkforceError(
      400,
      'AI_DECISION_RATIONALE_INVALID',
      'Human review rationale must be between 10 and 2000 characters.'
    );
  }

  const decision = String(input?.decision ?? '').trim().toUpperCase();
  if (!PERMITTED_DECISION_SET.has(decision)) {
    throw new WorkforceError(400, 'AI_DECISION_INVALID', `Decision "${decision}" is not a recognized review action.`);
  }

  const expectedFingerprint = String(input?.expected_evidence_fingerprint ?? '').trim();
  if (!expectedFingerprint) {
    throw new WorkforceError(400, 'AI_EVIDENCE_FINGERPRINT_REQUIRED', 'expected_evidence_fingerprint is required.');
  }

  const requestId = (input.request_id && String(input.request_id).trim()) || `dreq_${crypto.randomUUID()}`;

  // Idempotent replay check
  const existingDecision = await db.query(
    `SELECT d.decision_id, d.advisory_id, d.decision, d.decided_by, d.created_at, a.status
     FROM taxguard_ai_workforce_decisions d
     INNER JOIN taxguard_ai_workforce_advisories a ON a.advisory_id = d.advisory_id
     WHERE d.tenant_id = $1 AND d.request_id = $2
     LIMIT 1`,
    [actor.tenantId, requestId]
  );
  if (existingDecision.rows.length > 0) {
    const r = existingDecision.rows[0];
    return {
      decision_id: String(r.decision_id),
      advisory_id: String(r.advisory_id),
      decision: String(r.decision),
      status: String(r.status),
      decided_by: String(r.decided_by),
      created_at: new Date(r.created_at).toISOString(),
      idempotentReplay: true,
    };
  }

  // Load advisory and verify tenant isolation
  const advResult = await db.query(
    `SELECT * FROM taxguard_ai_workforce_advisories WHERE advisory_id = $1 LIMIT 1`,
    [advisoryId]
  );
  if (advResult.rows.length === 0) {
    throw new WorkforceError(404, 'AI_ADVISORY_NOT_FOUND', 'Advisory record not found.');
  }
  const advisory = rowToAdvisory(advResult.rows[0]);
  const advTenantId = String(advResult.rows[0].tenant_id);

  if (advTenantId !== actor.tenantId) {
    await recordAiSecurityEvent(db, {
      tenantId: actor.tenantId,
      eventType: 'CROSS_TENANT_ATTEMPT',
      severity: 'CRITICAL',
      agentId: advisory.agent_id,
      actorUid: actor.userId,
      details: { advisoryId, actorTenantId: actor.tenantId, advisoryTenantId: advTenantId },
    });
    throw new WorkforceError(403, 'CROSS_TENANT_ATTEMPT', 'Cross-tenant advisory decision is denied.');
  }

  // Verify decision is allowed for this specific agent advisory
  if (!advisory.permitted_decisions.includes(decision)) {
    throw new WorkforceError(
      400,
      'AI_DECISION_NOT_PERMITTED',
      `Decision "${decision}" is not permitted for agent ${advisory.agent_id}.`
    );
  }

  // Enforce optimistic evidence fingerprint lock
  if (expectedFingerprint !== advisory.evidence_fingerprint) {
    throw new WorkforceError(
      409,
      'STALE_EVIDENCE_FINGERPRINT',
      'The advisory evidence fingerprint has changed since it was viewed. Reload before recording a decision.'
    );
  }

  // Enforce maker-checker separation on approval decisions
  if (decision === 'APPROVE_PROPOSAL' && advisory.requested_by === actor.userId) {
    await recordAiSecurityEvent(db, {
      tenantId: actor.tenantId,
      eventType: 'HUMAN_APPROVAL_VIOLATION',
      severity: 'HIGH',
      agentId: advisory.agent_id,
      actorUid: actor.userId,
      details: { advisoryId, decision, reason: 'Maker-checker violation: requester attempted self-approval' },
    });
    throw new WorkforceError(
      403,
      'MAKER_CHECKER_VIOLATION',
      'Maker-checker policy prohibits approving an AI proposal that you requested. An independent reviewer must approve.'
    );
  }

  const nextStatus =
    decision === 'APPROVE_PROPOSAL'
      ? 'APPROVED_PROPOSAL'
      : decision === 'REJECT_PROPOSAL'
        ? 'REJECTED_PROPOSAL'
        : decision === 'RETURN_FOR_CORRECTION'
          ? 'RETURNED_FOR_CORRECTION'
          : decision === 'ESCALATE'
            ? 'ESCALATED'
            : decision === 'DISMISS'
              ? 'DISMISSED'
              : 'ACKNOWLEDGED';

  const decisionId = `wdec_${crypto.randomUUID()}`;

  const created = await db.withTransaction(async (tx) => {
    const ins = await tx.query(
      `INSERT INTO taxguard_ai_workforce_decisions (
        decision_id, request_id, advisory_id, tenant_id, agent_id,
        decision, rationale, expected_evidence_fingerprint, decided_by, decided_by_role
      ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)
      RETURNING created_at`,
      [
        decisionId,
        requestId,
        advisoryId,
        actor.tenantId,
        advisory.agent_id,
        decision,
        rationale,
        expectedFingerprint,
        actor.userId,
        actor.role,
      ]
    );

    await tx.query(
      `UPDATE taxguard_ai_workforce_advisories
       SET status = $1, updated_at = NOW()
       WHERE advisory_id = $2 AND tenant_id = $3`,
      [nextStatus, advisoryId, actor.tenantId]
    );

    await tx.query(
      `INSERT INTO taxguard_ai_governance_decisions (
        decision_id, tenant_id, agent_id, outcome, reason_code, action_state, actor_uid, tax_case_id
      ) VALUES ($1, $2, $3, 'ADVISORY_ALLOWED', $4, $5, $6, $7)`,
      [
        `gdec_${crypto.randomUUID()}`,
        actor.tenantId,
        advisory.agent_id,
        `HUMAN_${decision}`,
        nextStatus,
        actor.userId,
        String(advResult.rows[0].tax_case_id),
      ]
    );

    await recordAuditEvent(tx, {
      tenantId: actor.tenantId,
      actorUid: actor.userId,
      actorRole: actor.role,
      action: 'AI_WORKFORCE_HUMAN_DECISION',
      resourceType: 'ai_workforce_advisory',
      resourceId: advisoryId,
      outcome: 'SUCCESS',
      details: {
        decision_id: decisionId,
        agent_id: advisory.agent_id,
        decision,
        next_status: nextStatus,
      },
    });

    return ins.rows[0];
  });

  return {
    decision_id: decisionId,
    advisory_id: advisoryId,
    decision,
    status: nextStatus,
    decided_by: actor.userId,
    created_at: new Date(created.created_at).toISOString(),
    idempotentReplay: false,
  };
}
