import { validA10Principal } from '../../../../shared/a10ReviewHistory';
import { practiceReport, practiceRoles } from '../practiceReport';
import { providerAssessment } from '../providerAssessment';
import { healthAssessment } from '../healthAssessment';
import { CLAIM_ROLES, checkClaimReferences } from '../claimReferences';
import { governanceReview } from '../governanceReview';
import { assessAccess } from '../accessReview';
import { securityTriage } from '../securityTriage';
import { inspectPrivacy } from '../privacyInspection';
import { assessControls } from '../complianceControls';
import { AUDIT_ROLES, inspectAudit } from '../auditInspection';
import {
  WorkforceError,
  type WorkforceAgentContext,
  type WorkforceAgentSpec,
  type WorkforceDomainHandlerResult,
} from '../contracts';

const SRC = 'src/server/ai/workforce/batches/batch6AdminGovernance.ts';




/** A51: Audit Trail Agent — inspects tenant audit event sequences for missing correlation IDs or gaps. */
export function runA51AuditTrail(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (ctx.actor.session_revoked === true || !validA10Principal(ctx.actor.uid) ||
      ctx.actor.status !== 'active' || !ctx.actor.tenant_id || ctx.actor.tenant_id !== ctx.scope.tenant_id ||
      !AUDIT_ROLES.some(role => role === ctx.actor.role)) throw new WorkforceError('AUDIT_SCOPE_DENIED', 403);
  let report: ReturnType<typeof inspectAudit>;
  try { report = inspectAudit(payload, ctx.actor.tenant_id); }
  catch (error) {
    if (error instanceof Error && error.message === 'AUDIT_SCOPE_DENIED')
      throw new WorkforceError('AUDIT_SCOPE_DENIED', 403);
    throw new WorkforceError('AUDIT_INVALID_INPUT', 400);
  }
  const summary = `Reported events: ${report.total_events}. Compliance review items: ${report.issue_count}.`;
  return {
    status: 'REVIEW_REQUIRED', summary, structured_data: report,
    findings: [{
      code: report.issue_count ? 'AUDIT_TRAIL_INTEGRITY_ANOMALY' : 'AUDIT_SAMPLE_REVIEW',
      severity: report.issue_count ? 'HIGH' : 'INFO', summary, evidence_source_ids: [],
      recommended_human_action: 'Compare event references and expected sequence with the authoritative audit log.',
    }],
  };
}

/** A52: Compliance Agent — evaluates maker-checker, stage-gate, and Circular 230 workflow policy compliance. */
export function runA52Compliance(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || actor.tenant_id !== scope.tenant_id ||
      !AUDIT_ROLES.some(role => role === actor.role) ||
      (payload.control_decisions !== undefined && (!caseRecord || caseRecord.tenant_id !== scope.tenant_id ||
        caseRecord.client_id !== scope.client_id || caseRecord.tax_case_id !== scope.tax_case_id ||
        caseRecord.tax_year !== scope.tax_year))) throw new WorkforceError('COMPLIANCE_SCOPE_DENIED', 403);
  let result: ReturnType<typeof assessControls>;
  try { result = assessControls(payload, scope); }
  catch (error) {
    if (error instanceof Error && error.message === 'COMPLIANCE_SCOPE_DENIED')
      throw new WorkforceError('COMPLIANCE_SCOPE_DENIED', 403);
    throw new WorkforceError('COMPLIANCE_INVALID_INPUT', 400);
  }
  const flagged = result.violations > 0 || result.count_mismatch;
  const summary = `Decisions inspected: ${result.decisions_inspected}. Deviations reported or detected: ${result.violations}. Verify against approved policy.`;
  return {
    status: 'REVIEW_REQUIRED', summary, structured_data: result,
    findings: [{ code: flagged ? 'WORKFLOW_POLICY_DEVIATIONS' : 'COMPLIANCE_REVIEW_REQUIRED',
      severity: flagged ? 'CRITICAL' : 'WARNING', summary, evidence_source_ids: [],
      recommended_human_action: 'Verify source records and policy version before acting on remediation drafts.',
    }],
    authority_citations: ['Circular 230 §10.36'],
  };
}

/** A53: Privacy Agent — inspects metadata descriptors for unredacted PII/secret exposure risks without logging raw PII. */
export function runA53Privacy(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (ctx.actor.session_revoked === true || !validA10Principal(ctx.actor.uid) ||
      ctx.actor.status !== 'active' || ctx.actor.tenant_id !== ctx.scope.tenant_id ||
      !AUDIT_ROLES.some(role => role === ctx.actor.role)) throw new WorkforceError('PRIVACY_SCOPE_DENIED', 403);
  let result: ReturnType<typeof inspectPrivacy>;
  try { result = inspectPrivacy(payload, ctx.actor.tenant_id); }
  catch (error) {
    if (error instanceof Error && error.message === 'PRIVACY_SCOPE_DENIED')
      throw new WorkforceError('PRIVACY_SCOPE_DENIED', 403);
    throw new WorkforceError('PRIVACY_INVALID_INPUT', 400);
  }
  const summary = `Privacy review: ${result.flagged_samples} of ${result.inspected} samples flagged, ${result.flagged_field_count} field references, ${result.unencrypted_export_attempts} unencrypted exports.`;
  return {
    status: 'REVIEW_REQUIRED', summary, structured_data: result,
    findings: [{ code: result.critical ? 'PRIVACY_BOUNDARY_ALERT' : 'PRIVACY_SAMPLE_REVIEW',
      severity: result.critical ? 'CRITICAL' : 'WARNING', summary, evidence_source_ids: [],
      recommended_human_action: 'Verify policy and source events in the restricted privacy workspace.',
    }],
    authority_citations: ['IRC §7216', '16 CFR Part 314'],
  };
}

/** A54: Security Agent — evaluates auth denials, cross-tenant probes, and brute-force/session anomalies. */
export function runA54Security(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (ctx.actor.session_revoked === true || !validA10Principal(ctx.actor.uid) ||
      ctx.actor.status !== 'active' || ctx.actor.tenant_id !== ctx.scope.tenant_id ||
      !AUDIT_ROLES.some(role => role === ctx.actor.role)) throw new WorkforceError('SECURITY_SCOPE_DENIED', 403);
  let result: ReturnType<typeof securityTriage>;
  try { result = securityTriage(payload, ctx.actor.tenant_id); }
  catch (error) {
    if (error instanceof Error && error.message === 'SECURITY_SCOPE_DENIED')
      throw new WorkforceError('SECURITY_SCOPE_DENIED', 403);
    throw new WorkforceError('SECURITY_INVALID_TELEMETRY', 400);
  }
  const { data, summary, severity } = result;
  return {
    status: 'REVIEW_REQUIRED', summary, structured_data: data,
    findings: [{ code: severity === 'CRITICAL' || severity === 'HIGH' ? 'SECURITY_ANOMALY_ESCALATION' : 'SECURITY_SAMPLE_REVIEW',
      severity: severity === 'LOW' ? 'INFO' : severity === 'MATERIAL' ? 'WARNING' : severity,
      summary, evidence_source_ids: [],
      recommended_human_action: 'Verify source events and coverage before taking any account action.',
    }],
  };
}

/** A55: Access-Control Agent — reviews RBAC/RLS anomalies, expired credentials, and stale staff assignments. */
export function runA55AccessControl(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (ctx.actor.session_revoked === true || !validA10Principal(ctx.actor.uid) ||
      ctx.actor.status !== 'active' || ctx.actor.tenant_id !== ctx.scope.tenant_id ||
      !['admin', 'super_admin'].includes(ctx.actor.role)) throw new WorkforceError('ACCESS_SCOPE_DENIED', 403);
  let result: ReturnType<typeof assessAccess>;
  try { result = assessAccess(payload, ctx.actor.tenant_id); }
  catch (error) {
    if (error instanceof Error && error.message === 'ACCESS_SCOPE_DENIED')
      throw new WorkforceError('ACCESS_SCOPE_DENIED', 403);
    throw new WorkforceError('ACCESS_INVALID_INPUT', 400);
  }
  const { data, summary, severity } = result;
  return {
    status: 'REVIEW_REQUIRED', summary, structured_data: data,
    findings: [{ code: severity === 'MATERIAL' ? 'ACCESS_REVIEW_REQUIRED' : 'ACCESS_CONTROL_ANOMALIES_FOUND',
      severity: severity === 'MATERIAL' ? 'WARNING' : severity, summary, evidence_source_ids: [],
      recommended_human_action: 'Verify the role policy and flagged staff records before approving changes.',
    }],
  };
}

/** A56: AI Governance Agent — audits model approvals, prompt versions, kill switches, and DRAFT boundary adherence. */
export function runA56AiGovernance(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (ctx.actor.session_revoked === true || !validA10Principal(ctx.actor.uid) ||
      ctx.actor.status !== 'active' || ctx.actor.tenant_id !== ctx.scope.tenant_id ||
      !AUDIT_ROLES.some(role => role === ctx.actor.role)) throw new WorkforceError('GOVERNANCE_SCOPE_DENIED', 403);
  let result: ReturnType<typeof governanceReview>;
  try { result = governanceReview(payload, ctx.actor.tenant_id); }
  catch (error) {
    if (error instanceof Error && error.message === 'GOVERNANCE_SCOPE_DENIED')
      throw new WorkforceError('GOVERNANCE_SCOPE_DENIED', 403);
    throw new WorkforceError('GOVERNANCE_INVALID_INPUT', 400);
  }
  const { data, summary, severity } = result;
  return {
    status: 'REVIEW_REQUIRED', summary, structured_data: data,
    findings: [{ code: severity === 'MATERIAL' ? 'AI_GOVERNANCE_REVIEW' : 'AI_GOVERNANCE_ALERT',
      severity: severity === 'MATERIAL' ? 'WARNING' : severity, summary, evidence_source_ids: [],
      recommended_human_action: 'Verify registry versions, usage and stop controls before approving any changes.',
    }],
  };
}

/** A57: Hallucination/Verification Agent — challenges AI conclusions lacking verified evidence IDs or authority citations. */
export function runA57HallucinationVerification(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const { actor, scope, caseRecord } = ctx;
  if (actor.session_revoked === true || !validA10Principal(actor.uid) ||
      actor.status !== 'active' || !actor.tenant_id || actor.tenant_id !== scope.tenant_id ||
      !CLAIM_ROLES.some(role => role === actor.role)) throw new WorkforceError('CLAIM_SCOPE_DENIED', 403);
  const matches = (row: Pick<typeof scope, 'tenant_id' | 'client_id' | 'tax_case_id' | 'tax_year'>) => row.tenant_id === scope.tenant_id && row.client_id === scope.client_id &&
    row.tax_case_id === scope.tax_case_id && row.tax_year === scope.tax_year;
  if (caseRecord && !matches(caseRecord)) throw new WorkforceError('CLAIM_SCOPE_DENIED', 403);
  let report: ReturnType<typeof checkClaimReferences>;
  try { report = checkClaimReferences(payload.claims, caseRecord ? ctx.evidence.filter(matches) : []); }
  catch { throw new WorkforceError('INVALID_CLAIMS', 400); }
  const missing = report.unsupported_claims.length;
  const summary = `${missing} of ${report.claim_results.length} claims have unresolved references. Review every conclusion.`;
  return {
    status: missing ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED', summary, structured_data: report,
    findings: [{ code: missing ? 'UNSUPPORTED_AI_CLAIMS_FLAGGED' : 'CLAIM_REVIEW_REQUIRED',
      severity: missing ? 'HIGH' : 'INFO', summary,
      evidence_source_ids: [...new Set(report.claim_results.flatMap(r => r.matched.map(m => m.source_id)))],
      recommended_human_action: 'Check each conclusion against the cited version and primary authority before use.',
    }],
  };
}

/** A58: System Health Agent — analyzes backend readiness probes, DB schema verification, and job queue backlog. */
export function runA58SystemHealth(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (ctx.actor.session_revoked === true || !validA10Principal(ctx.actor.uid) ||
      ctx.actor.status !== 'active' || !ctx.actor.tenant_id?.trim() || ctx.actor.tenant_id !== ctx.scope.tenant_id ||
      !['admin','super_admin'].includes(ctx.actor.role)) throw new WorkforceError('HEALTH_SCOPE_DENIED', 403);
  const { dbReady, authReady, failedJobs, http5xx, critical, degraded, summary, trend } = healthAssessment(payload);
  return {
    status: degraded ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: degraded ? 'SYSTEM_HEALTH_DEGRADED' : 'SYSTEM_HEALTH_NOMINAL',
      severity: critical ? 'CRITICAL' : degraded ? 'WARNING' : 'INFO',
      summary,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      recommended_human_action: degraded ? 'Check worker readiness, queue progress, missing probes and errors.' : 'Continue monitoring.',
    }],
    structured_data: { database_ready: dbReady, auth_ready: authReady, failed_jobs: failedJobs, http_5xx_1h: http5xx, ...trend },
  };
}

/** A59: Provider Integration Agent — inspects external provider readiness without exposing secrets or keys. */
export function runA59ProviderIntegration(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (ctx.actor.session_revoked === true || !validA10Principal(ctx.actor.uid) ||
      ctx.actor.status !== 'active' || !ctx.actor.tenant_id?.trim() || ctx.actor.tenant_id !== ctx.scope.tenant_id ||
      !['admin', 'super_admin'].includes(ctx.actor.role)) throw new WorkforceError('PROVIDER_SCOPE_DENIED', 403);
  const { remediation, missing, operational, unavailable, invalid, review, summary } = (() => {
    try { return providerAssessment(payload, ctx.actor.tenant_id); }
    catch (error) {
      if (error instanceof Error && error.message === 'PROVIDER_SCOPE_DENIED')
        throw new WorkforceError('PROVIDER_SCOPE_DENIED', 403);
      throw new WorkforceError('INVALID_PROVIDER_INVENTORY', 400);
    }
  })();
  return {
    status: review ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: review ? 'PROVIDERS_UNAVAILABLE_OR_UNCONFIGURED' : 'PROVIDERS_OPERATIONAL',
      severity: review ? 'WARNING' : 'INFO',
      summary,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      recommended_human_action: review ? 'Verify approved inventory and repeat provider probes.' : 'Continue monitoring.',
    }],
    structured_data: { remediation, missing_required: missing, operational_providers: operational, unavailable_providers: unavailable, invalid_count: invalid, credentials_exposed: false },
  };
}

/** A60: Practice Intelligence Agent — computes deterministic tenant workload distribution and bottleneck stage metrics. */
export function runA60PracticeIntelligence(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  if (ctx.actor.session_revoked === true || !validA10Principal(ctx.actor.uid) ||
      ctx.actor.status !== 'active' || !ctx.actor.tenant_id?.trim() || ctx.actor.tenant_id !== ctx.scope.tenant_id ||
      !practiceRoles.some(role => role === ctx.actor.role)) throw new WorkforceError('PRACTICE_SCOPE_DENIED', 403);
  const report = practiceReport(payload, ctx.scope.tenant_id);
  if (!report) throw new WorkforceError('INVALID_PRACTICE_METRICS', 400);
  const { high, summary, action, totalCases, maxCount, bottleneckStage, groups, period } = report;
  return {
    status: high ? 'REVIEW_REQUIRED' : 'ADVISORY',
    summary,
    findings: [{
      code: 'PRACTICE_WORKLOAD_SUMMARIZED',
      severity: high ? 'WARNING' : 'INFO',
      summary,
      evidence_source_ids: ctx.evidence.map(e => e.source_id),
      recommended_human_action: action,
    }],
    structured_data: { total_cases: totalCases, bottleneck_stage: bottleneckStage, bottleneck_case_count: maxCount, groups, period },
  };
}

const ADMIN_GOV_ROLES = practiceRoles;

export const BATCH_6_AGENT_SPECS: readonly WorkforceAgentSpec[] = Object.freeze([
  {
    agent_id: 'A51', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'Audit Trail Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['compliance', 'admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'audit_event_count', 'events_missing_correlation', 'unlinked_decision_count', 'correlation_gaps', 'audit_events', 'expected_sequence'],
    authorized_tools: ['database.read'], data_classes: ['INTERNAL', 'AUDIT_DATA'],
    output_audience: 'COMPLIANCE_SECURITY_ADMIN', risk_level: 'HIGH',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA51AuditTrail',
    handler: runA51AuditTrail,
  },
  {
    agent_id: 'A52', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'Compliance Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['compliance', 'admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'maker_checker_violations', 'skipped_stage_gates', 'unreviewed_disclosures', 'policy_version', 'required_gates', 'control_decisions'],
    authorized_tools: ['database.read', 'workflow.read'], data_classes: ['INTERNAL', 'AUDIT_DATA'],
    output_audience: 'COMPLIANCE_SECURITY_ADMIN', risk_level: 'HIGH',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA52Compliance',
    handler: runA52Compliance,
  },
  {
    agent_id: 'A53', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'Privacy Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['compliance', 'admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'unmasked_pii_field_names', 'unencrypted_export_attempts', 'handling_policy', 'privacy_events'],
    authorized_tools: ['database.read'], data_classes: ['INTERNAL', 'AUDIT_DATA'],
    output_audience: 'COMPLIANCE_SECURITY_ADMIN', risk_level: 'CRITICAL',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA53Privacy',
    handler: runA53Privacy,
  },
  {
    agent_id: 'A54', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'Security Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['admin', 'super_admin', 'compliance'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'cross_tenant_attempts_24h', 'failed_auth_events_24h', 'prompt_injection_events_24h', 'cross_tenant_probes_24h', 'prompt_injections_24h', 'auth_denials_24h', 'security_events'],
    authorized_tools: ['database.read'], data_classes: ['INTERNAL', 'AUDIT_DATA'],
    output_audience: 'COMPLIANCE_SECURITY_ADMIN', risk_level: 'CRITICAL',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA54Security',
    handler: runA54Security,
  },
  {
    agent_id: 'A55', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'Access-Control Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'expired_staff_credentials', 'inactive_staff_with_active_cases', 'staff_without_mfa', 'expired_credentials', 'orphaned_assignments', 'staff_inventory', 'role_policy'],
    authorized_tools: ['database.read'], data_classes: ['INTERNAL', 'AUDIT_DATA'],
    output_audience: 'COMPLIANCE_SECURITY_ADMIN', risk_level: 'CRITICAL',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA55AccessControl',
    handler: runA55AccessControl,
  },
  {
    agent_id: 'A56', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'AI Governance Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['admin', 'super_admin', 'compliance'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'active_kill_switches', 'unapproved_model_attempts', 'budget_breaches', 'window_id', 'registry_snapshot', 'usage_events'],
    authorized_tools: ['database.read'], data_classes: ['INTERNAL', 'AUDIT_DATA'],
    output_audience: 'COMPLIANCE_SECURITY_ADMIN', risk_level: 'HIGH',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA56AiGovernance',
    handler: runA56AiGovernance,
  },
  {
    agent_id: 'A57', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'Hallucination/Verification Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['reviewer', 'senior_reviewer', 'cpa', 'ea', 'compliance', 'admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION'],
    authorized_inputs: ['scope', 'claims'], authorized_tools: ['workflow.read'],
    data_classes: ['INTERNAL', 'AUDIT_DATA'], output_audience: 'STAFF_REVIEWER', risk_level: 'HIGH',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA57HallucinationVerification',
    handler: runA57HallucinationVerification,
  },
  {
    agent_id: 'A58', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'System Health Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'database_ready', 'auth_ready', 'failed_jobs_count', 'http_5xx_count_1h', 'queue_age_seconds', 'previous_queue_age_seconds'],
    authorized_tools: ['database.read'], data_classes: ['INTERNAL'],
    output_audience: 'COMPLIANCE_SECURITY_ADMIN', risk_level: 'MATERIAL',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA58SystemHealth',
    handler: runA58SystemHealth,
  },
  {
    agent_id: 'A59', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'Provider Integration Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'providers'], authorized_tools: ['database.read'],
    data_classes: ['INTERNAL'], output_audience: 'COMPLIANCE_SECURITY_ADMIN', risk_level: 'MATERIAL',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA59ProviderIntegration',
    handler: runA59ProviderIntegration,
  },
  {
    agent_id: 'A60', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'Practice Intelligence Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ADMIN_GOV_ROLES, required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'DISMISS'],
    authorized_inputs: ['scope', 'cases_by_stage', 'group_metrics', 'period'], authorized_tools: ['database.read'],
    data_classes: ['INTERNAL'], output_audience: 'PRACTICE_MANAGER', risk_level: 'LOW',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA60PracticeIntelligence',
    handler: runA60PracticeIntelligence,
  },
]);
