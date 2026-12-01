import type { Json } from '../../../../ai/types';
import {
  WorkforceError,
  type WorkforceAgentContext,
  type WorkforceAgentSpec,
  type WorkforceDomainHandlerResult,
} from '../contracts';

const SRC = 'src/server/ai/workforce/batches/batch6AdminGovernance.ts';

function intOr(v: unknown, fallback = 0): number {
  return typeof v === 'number' && Number.isSafeInteger(v) ? v : fallback;
}

function strArray(v: unknown): string[] {
  return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string' && x.trim().length > 0) : [];
}

/** A51: Audit Trail Agent — inspects tenant audit event sequences for missing correlation IDs or gaps. */
export function runA51AuditTrail(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const counts = {
    total_events: intOr(payload.audit_event_count, -1),
    missing_correlation: intOr(payload.events_missing_correlation, -1),
    unlinked_decisions: intOr(payload.unlinked_decision_count, -1),
  };
  const incomplete = Object.values(counts).some(count => count < 0) || counts.total_events === 0;
  const inconsistent = counts.total_events >= 0 && counts.missing_correlation > counts.total_events;
  const anomalies = counts.missing_correlation > 0 || counts.unlinked_decisions > 0;
  const status = inconsistent || anomalies ? 'REVIEW_REQUIRED' : incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY';
  const summary = inconsistent
    ? 'The reported count of events missing correlation exceeds the total. Verify the audit sample.'
    : anomalies
      ? 'The supplied audit counts indicate issues requiring compliance review.'
      : incomplete
        ? 'Supply a non-empty audit sample and all integrity counts for assessment.'
        : 'The supplied audit sample reports zero missing correlations and unlinked decisions.';

  return {
    status,
    summary,
    findings: [
      {
        code: inconsistent ? 'AUDIT_TRAIL_COUNTS_INCONSISTENT' : anomalies ? 'AUDIT_TRAIL_INTEGRITY_ANOMALY'
          : incomplete ? 'AUDIT_TRAIL_SAMPLE_REQUIRED' : 'AUDIT_TRAIL_SAMPLE_NO_REPORTED_GAPS',
        severity: status === 'REVIEW_REQUIRED' ? 'HIGH' : incomplete ? 'WARNING' : 'INFO',
        summary,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Compliance officer reviews audit log continuity; historical audit rows are never rewritten.',
      },
    ],
    structured_data: {
      total_events: counts.total_events >= 0 ? counts.total_events : null,
      missing_correlation: counts.missing_correlation >= 0 ? counts.missing_correlation : null,
      unlinked_decisions: counts.unlinked_decisions >= 0 ? counts.unlinked_decisions : null,
    },
  };
}

/** A52: Compliance Agent — evaluates maker-checker, stage-gate, and Circular 230 workflow policy compliance. */
export function runA52Compliance(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const counts = {
    maker_checker_violations: intOr(payload.maker_checker_violations, -1),
    skipped_stage_gates: intOr(payload.skipped_stage_gates, -1),
    unreviewed_disclosures: intOr(payload.unreviewed_disclosures, -1),
  };
  const values = Object.values(counts);
  const hasDeviation = values.some(count => count > 0);
  const incomplete = values.some(count => count < 0);
  const total = values.reduce((sum, count) => sum + count, 0);
  const violations = !incomplete && Number.isSafeInteger(total) ? total : null;
  const status = hasDeviation ? 'REVIEW_REQUIRED' : incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY';
  const summary = hasDeviation
    ? 'The supplied workflow counts include policy deviations requiring compliance review.'
    : incomplete
      ? 'Supply all workflow policy counts before assessing the sample.'
      : 'The supplied workflow counts report zero deviations in the three checked categories.';

  return {
    status,
    summary,
    findings: [
      {
        code: hasDeviation ? 'WORKFLOW_POLICY_DEVIATIONS' : incomplete ? 'WORKFLOW_POLICY_COUNTS_REQUIRED' : 'WORKFLOW_POLICY_SAMPLE_NO_REPORTED_DEVIATIONS',
        severity: hasDeviation ? 'CRITICAL' : incomplete ? 'WARNING' : 'INFO',
        summary,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        authority_citations: ['Circular 230 §10.36 (Procedures to Ensure Compliance)'],
        recommended_human_action: 'Compliance officer investigates deviations and documents corrective governance actions.',
      },
    ],
    structured_data: {
      violations,
      maker_checker_violations: counts.maker_checker_violations < 0 ? null : counts.maker_checker_violations,
      skipped_stage_gates: counts.skipped_stage_gates < 0 ? null : counts.skipped_stage_gates,
      unreviewed_disclosures: counts.unreviewed_disclosures < 0 ? null : counts.unreviewed_disclosures,
    },
    authority_citations: ['Circular 230 §10.36'],
  };
}

/** A53: Privacy Agent — inspects metadata descriptors for unredacted PII/secret exposure risks without logging raw PII. */
export function runA53Privacy(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const fields = payload.unmasked_pii_field_names;
  const flaggedFieldCount = Array.isArray(fields) && fields.every(field => typeof field === 'string' && field.trim())
    ? fields.length : null;
  const exportCount = intOr(payload.unencrypted_export_attempts, -1);
  const unencryptedExportAttempts = exportCount < 0 ? null : exportCount;
  const hasIssue = (flaggedFieldCount ?? 0) > 0 || exportCount > 0;
  const incomplete = flaggedFieldCount === null || unencryptedExportAttempts === null;
  const summary = hasIssue
    ? 'The supplied privacy metadata reports potential handling issues requiring review.'
    : incomplete
      ? 'Supply the redacted field metadata and export attempt count to assess this sample.'
      : 'The supplied privacy sample reports zero flagged fields and unencrypted export attempts.';

  return {
    status: hasIssue ? 'REVIEW_REQUIRED' : incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary,
    findings: [
      {
        code: hasIssue ? 'PRIVACY_BOUNDARY_ALERT' : incomplete ? 'PRIVACY_SAMPLE_REQUIRED' : 'PRIVACY_SAMPLE_NO_REPORTED_ISSUES',
        severity: hasIssue ? 'CRITICAL' : incomplete ? 'WARNING' : 'INFO',
        summary,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        authority_citations: ['IRC §7216', 'FTC Safeguards Rule (16 CFR Part 314)'],
        recommended_human_action: 'Security/privacy administrator reviews DLP controls and revokes any non-compliant export path.',
      },
    ],
    structured_data: { flagged_field_count: flaggedFieldCount, unencrypted_export_attempts: unencryptedExportAttempts, raw_pii_logged: false },
    authority_citations: ['IRC §7216', '16 CFR Part 314'],
  };
}

/** A54: Security Agent — evaluates auth denials, cross-tenant probes, and brute-force/session anomalies. */
export function runA54Security(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const crossTenantAttempts = intOr(payload.cross_tenant_attempts_24h, -1);
  const failedLogins = intOr(payload.failed_auth_events_24h, -1);
  const promptInjectionFlags = intOr(payload.prompt_injection_events_24h, -1);
  const critical = crossTenantAttempts > 0 || promptInjectionFlags > 0 || failedLogins >= 25;

  const incomplete = crossTenantAttempts < 0 || failedLogins < 0 || promptInjectionFlags < 0;

  return {
    status: critical ? 'REVIEW_REQUIRED' : incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary: incomplete ? 'The supplied 24-hour security sample is incomplete.' : 'Evaluated the supplied 24-hour security counters.',
    findings: [
      {
        code: critical ? 'SECURITY_ANOMALY_ESCALATION' : incomplete ? 'SECURITY_TELEMETRY_REQUIRED' : 'SECURITY_SAMPLE_BELOW_ESCALATION',
        severity: critical ? 'CRITICAL' : incomplete ? 'WARNING' : 'INFO',
        summary: critical
          ? 'Elevated security anomaly counters require immediate security administrator review.'
          : incomplete ? 'Supply all three valid telemetry counts.' : 'The supplied counts are below escalation thresholds.',
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Security administrator inspects Security Events log and evaluates session revocation or kill switch.',
      },
    ],
    structured_data: {
      cross_tenant_attempts_24h: crossTenantAttempts < 0 ? null : crossTenantAttempts,
      failed_auth_events_24h: failedLogins < 0 ? null : failedLogins,
      prompt_injection_events_24h: promptInjectionFlags < 0 ? null : promptInjectionFlags,
      automated_lockout_executed: false,
    },
  };
}

/** A55: Access-Control Agent — reviews RBAC/RLS anomalies, expired credentials, and stale staff assignments. */
export function runA55AccessControl(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const expiredCredentials = intOr(payload.expired_staff_credentials, -1);
  const orphanedAssignments = intOr(payload.inactive_staff_with_active_cases, -1);
  const mfaUnenrolled = intOr(payload.staff_without_mfa, -1);
  const critical = mfaUnenrolled > 0 || orphanedAssignments > 0;
  const hasFindings = critical || expiredCredentials > 0;
  const incomplete = expiredCredentials < 0 || orphanedAssignments < 0 || mfaUnenrolled < 0;
  const summary = hasFindings
    ? 'The supplied access counters include findings requiring administrator review.'
    : incomplete
      ? 'Supply valid counts for expired credentials, inactive staff assignments, and MFA enrollment gaps.'
      : 'The supplied sample reports zero findings in the three access categories checked.';

  return {
    status: hasFindings ? 'REVIEW_REQUIRED' : incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary,
    findings: [
      {
        code: hasFindings ? 'ACCESS_CONTROL_ANOMALIES_FOUND' : incomplete ? 'ACCESS_CONTROL_COUNTS_REQUIRED' : 'ACCESS_CONTROL_SAMPLE_NO_REPORTED_FINDINGS',
        severity: critical ? 'CRITICAL' : hasFindings ? 'HIGH' : incomplete ? 'WARNING' : 'INFO',
        summary,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Administrator updates staff roles/assignments via Staff Access Management.',
      },
    ],
    structured_data: {
      expired_staff_credentials: expiredCredentials < 0 ? null : expiredCredentials,
      inactive_staff_with_active_cases: orphanedAssignments < 0 ? null : orphanedAssignments,
      staff_without_mfa: mfaUnenrolled < 0 ? null : mfaUnenrolled,
      permissions_mutated: false,
    },
  };
}

/** A56: AI Governance Agent — audits model approvals, prompt versions, kill switches, and DRAFT boundary adherence. */
export function runA56AiGovernance(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const activeKillSwitches = intOr(payload.active_kill_switches, -1);
  const unapprovedModelAttempts = intOr(payload.unapproved_model_attempts, -1);
  const budgetBreaches = intOr(payload.budget_breaches, -1);
  const hasIssues = unapprovedModelAttempts > 0 || budgetBreaches > 0;
  const incomplete = activeKillSwitches < 0 || unapprovedModelAttempts < 0 || budgetBreaches < 0;
  const summary = hasIssues
    ? 'The supplied governance counters indicate activity requiring administrator review.'
    : incomplete
      ? 'Supply valid kill-switch, model-attempt, and budget-breach counts.'
      : 'The supplied sample reports zero unapproved model attempts and budget breaches.';

  return {
    status: hasIssues ? 'REVIEW_REQUIRED' : incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary,
    findings: [
      {
        code: hasIssues ? 'AI_GOVERNANCE_POLICY_BREACH' : incomplete ? 'AI_GOVERNANCE_COUNTS_REQUIRED' : 'AI_GOVERNANCE_SAMPLE_NO_REPORTED_BREACHES',
        severity: hasIssues ? 'HIGH' : incomplete ? 'WARNING' : 'INFO',
        summary,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Governance administrator reviews AI Control Center and Kill Switch status.',
      },
    ],
    structured_data: {
      active_kill_switches: activeKillSwitches < 0 ? null : activeKillSwitches,
      unapproved_model_attempts: unapprovedModelAttempts < 0 ? null : unapprovedModelAttempts,
      budget_breaches: budgetBreaches < 0 ? null : budgetBreaches,
      commissioning_changed: false,
    },
  };
}

/** A57: Hallucination/Verification Agent — challenges AI conclusions lacking verified evidence IDs or authority citations. */
export function runA57HallucinationVerification(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const claims = Array.isArray(payload.claims) ? payload.claims : [];
  const authorizedIds = new Set(ctx.evidence.map(evidence => evidence.source_id));
  const unsupported: Json[] = [];
  let supportedCount = 0;

  for (const [index, claim] of claims.entries()) {
    if (!claim || typeof claim !== 'object' || Array.isArray(claim)) {
      unsupported.push({ claim_index: index, reason: 'INVALID_CLAIM' });
      continue;
    }
    const record = claim as Record<string, unknown>;
    const references = record.evidence_source_ids;
    const claimId = typeof record.claim_id === 'string' ? record.claim_id : null;
    if (!Array.isArray(references) || references.length === 0) {
      const reason = strArray(record.authority_citations).length > 0
        ? 'AUTHORITY_CITATION_UNVERIFIED'
        : 'SCOPED_EVIDENCE_REFERENCE_REQUIRED';
      unsupported.push({ claim_index: index, claim_id: claimId, reason });
    } else if (references.some(id => typeof id !== 'string' || !authorizedIds.has(id))) {
      unsupported.push({ claim_index: index, claim_id: claimId, reason: 'EVIDENCE_REFERENCE_NOT_IN_AUTHORIZED_SET' });
    } else {
      supportedCount++;
    }
  }
  const needsEvidence = claims.length === 0 || unsupported.length > 0;

  return {
    status: needsEvidence ? 'EVIDENCE_REQUIRED' : 'REVIEW_REQUIRED',
    summary: claims.length === 0
      ? 'Supply claims and their evidence references for verification.'
      : `${supportedCount} of ${claims.length} claims reference authorized evidence. A reviewer must verify that the evidence supports each conclusion.`,
    findings: [
      {
        code: claims.length === 0 ? 'AI_CLAIMS_REQUIRED' : needsEvidence ? 'UNSUPPORTED_AI_CLAIMS_FLAGGED' : 'AI_CLAIM_REFERENCES_MATCHED',
        severity: needsEvidence ? 'HIGH' : 'INFO',
        summary: needsEvidence ? 'Claims with missing or unresolved evidence references require follow-up.' : 'Authorized references matched. Claim substance requires human review.',
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Human reviewer must reject or substantiate every flagged claim before use.',
      },
    ],
    structured_data: { supported_count: supportedCount, unsupported_claims: unsupported, claim_substance_verified: false },
  };
}

/** A58: System Health Agent — analyzes backend readiness probes, DB schema verification, and job queue backlog. */
export function runA58SystemHealth(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const dbReady = typeof payload.database_ready === 'boolean' ? payload.database_ready : null;
  const authReady = typeof payload.auth_ready === 'boolean' ? payload.auth_ready : null;
  const failedJobs = intOr(payload.failed_jobs_count, -1);
  const error5xx = intOr(payload.http_5xx_count_1h, -1);
  const failedProbe = dbReady === false || authReady === false;
  const degraded = failedProbe || failedJobs > 0 || error5xx > 0;
  const incomplete = dbReady === null || authReady === null || failedJobs < 0 || error5xx < 0;
  const summary = degraded
    ? 'The supplied health sample reports a failed readiness probe or service errors.'
    : incomplete
      ? 'Supply both readiness probes and both error counts to assess service health.'
      : 'The supplied probes report ready and the supplied error counts are zero.';

  return {
    status: degraded ? 'REVIEW_REQUIRED' : incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary,
    findings: [
      {
        code: degraded ? 'SYSTEM_HEALTH_DEGRADED' : incomplete ? 'SYSTEM_HEALTH_TELEMETRY_REQUIRED' : 'SYSTEM_HEALTH_NOMINAL',
        severity: failedProbe ? 'CRITICAL' : degraded || incomplete ? 'WARNING' : 'INFO',
        summary,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Operations administrator investigates degraded probes or failed worker jobs.',
      },
    ],
    structured_data: { database_ready: dbReady, auth_ready: authReady, failed_jobs: failedJobs < 0 ? null : failedJobs, http_5xx_1h: error5xx < 0 ? null : error5xx },
  };
}

/** A59: Provider Integration Agent — inspects external provider readiness without exposing secrets or keys. */
export function runA59ProviderIntegration(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const providers = Array.isArray(payload.providers) ? payload.providers : [];
  const statuses = new Map<string, boolean>();
  let incomplete = providers.length === 0;
  for (const provider of providers) {
    if (!provider || typeof provider !== 'object' || Array.isArray(provider)) {
      incomplete = true;
      continue;
    }
    const record = provider as Record<string, unknown>;
    const name = typeof record.name === 'string' ? record.name.trim().toUpperCase() : '';
    if (!/^[A-Z][A-Z0-9_-]{0,39}$/.test(name) || typeof record.operational !== 'boolean') {
      incomplete = true;
      continue;
    }
    const previous = statuses.get(name);
    if (previous !== undefined && previous !== record.operational) incomplete = true;
    statuses.set(name, previous !== false && record.operational);
  }
  const configured: string[] = [];
  const unavailable: string[] = [];
  for (const [name, operational] of statuses) {
    (operational ? configured : unavailable).push(name);
  }
  const requiresReview = unavailable.length > 0;
  const summary = requiresReview
    ? 'The supplied sample reports unavailable providers requiring administrator review.'
    : incomplete
      ? 'Supply a provider inventory with valid identifiers and explicit readiness results.'
      : 'All providers in the supplied sample reported operational.';

  return {
    status: requiresReview ? 'REVIEW_REQUIRED' : incomplete ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary,
    findings: [
      {
        code: requiresReview ? 'PROVIDERS_UNAVAILABLE_OR_UNCONFIGURED' : incomplete ? 'PROVIDER_TELEMETRY_REQUIRED' : 'PROVIDERS_OPERATIONAL',
        severity: requiresReview || incomplete ? 'WARNING' : 'INFO',
        summary,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Administrator configures approved providers via server environment controls.',
      },
    ],
    structured_data: { operational_providers: configured, unavailable_providers: unavailable, sample_incomplete: incomplete, credentials_exposed: false },
  };
}

/** A60: Practice Intelligence Agent — computes deterministic tenant workload distribution and bottleneck stage metrics. */
export function runA60PracticeIntelligence(
  ctx: WorkforceAgentContext,
  payload: Readonly<Record<string, unknown>>,
): WorkforceDomainHandlerResult {
  const input = payload.cases_by_stage;
  if (input !== undefined && (!input || typeof input !== 'object' || Array.isArray(input))) {
    throw new WorkforceError('WORKLOAD_STAGE_COUNTS_INVALID', 400);
  }
  const entries = Object.entries(input ?? {}).sort(([first], [second]) => first.localeCompare(second, 'en'));
  let totalCases = 0;
  let maxStageCount = 0;
  let busiestStages: string[] = [];

  for (const [stage, count] of entries) {
    const cases = intOr(count, -1);
    if (!stage.trim() || stage.length > 64 || cases < 0) throw new WorkforceError('WORKLOAD_STAGE_COUNTS_INVALID', 400);
    totalCases += cases;
    if (!Number.isSafeInteger(totalCases)) throw new WorkforceError('WORKLOAD_TOTAL_OUT_OF_RANGE', 400);
    if (cases > maxStageCount) {
      maxStageCount = cases;
      busiestStages = [stage];
    } else if (cases > 0 && cases === maxStageCount) {
      busiestStages.push(stage);
    }
  }
  const missing = entries.length === 0;
  const summary = missing
    ? 'Supply stage counts to assess the workload.'
    : `The supplied workload contains ${totalCases} active case(s). ${busiestStages.length} stage(s) share the highest nonzero count.`;

  return {
    status: missing ? 'EVIDENCE_REQUIRED' : 'ADVISORY',
    summary,
    findings: [
      {
        code: missing ? 'PRACTICE_WORKLOAD_COUNTS_REQUIRED' : 'PRACTICE_WORKLOAD_SUMMARIZED',
        severity: missing ? 'WARNING' : 'INFO',
        summary,
        evidence_source_ids: ctx.evidence.map(e => e.source_id),
        recommended_human_action: 'Practice manager reviews staffing allocation and reassignment queue.',
      },
    ],
    structured_data: { total_cases: missing ? null : totalCases, bottleneck_stage: busiestStages[0] ?? null, bottleneck_stages: busiestStages, bottleneck_case_count: missing ? null : maxStageCount },
  };
}

const ADMIN_GOV_ROLES = ['admin', 'super_admin', 'compliance', 'practice_manager', 'senior_reviewer'] as const;

export const BATCH_6_AGENT_SPECS: readonly WorkforceAgentSpec[] = Object.freeze([
  {
    agent_id: 'A51', batch_id: 'BATCH_6_ADMIN_GOVERNANCE', category: 'GOVERNANCE_SECURITY_PLATFORM',
    overview_name: 'Audit Trail Agent', workflow_stages: [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18],
    allowed_roles: ['compliance', 'admin', 'super_admin'], required_reviewer_role: 'REVIEWER',
    permitted_decisions: ['ACKNOWLEDGE', 'ESCALATE'],
    authorized_inputs: ['scope', 'audit_event_count', 'events_missing_correlation', 'unlinked_decision_count'],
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
    authorized_inputs: ['scope', 'maker_checker_violations', 'skipped_stage_gates', 'unreviewed_disclosures'],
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
    authorized_inputs: ['scope', 'unmasked_pii_field_names', 'unencrypted_export_attempts'],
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
    authorized_inputs: ['scope', 'cross_tenant_attempts_24h', 'failed_auth_events_24h', 'prompt_injection_events_24h'],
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
    authorized_inputs: ['scope', 'expired_staff_credentials', 'inactive_staff_with_active_cases', 'staff_without_mfa'],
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
    authorized_inputs: ['scope', 'active_kill_switches', 'unapproved_model_attempts', 'budget_breaches'],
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
    authorized_inputs: ['scope', 'database_ready', 'auth_ready', 'failed_jobs_count', 'http_5xx_count_1h'],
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
    authorized_inputs: ['scope', 'cases_by_stage'], authorized_tools: ['database.read'],
    data_classes: ['INTERNAL'], output_audience: 'PRACTICE_MANAGER', risk_level: 'LOW',
    requires_case_scope: false, requires_evidence: false, source_path: SRC, handler_name: 'runA60PracticeIntelligence',
    handler: runA60PracticeIntelligence,
  },
]);
