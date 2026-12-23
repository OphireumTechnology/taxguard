import { CLAIM_ROLES, checkClaimReferences } from '../claimReferences';
import { governanceReview } from '../governanceReview';
import { assessAccess } from '../accessReview';
import { securityTriage } from '../securityTriage';
import { inspectPrivacy } from '../privacyInspection';
import { assessControls } from '../complianceControls';
import { AUDIT_ROLES, inspectAudit } from '../auditInspection';
/**
 * TaxGuard AI Workforce — Batch 6: Admin, Security, Compliance & Governance (A51–A60)
 *
 * Read-only governance telemetry and risk evaluation for authorized administrators.
 * Never mutates RBAC permissions, security policies, or kill-switch states autonomously.
 */

import type { SpecializedAgentContext, SpecializedAgentOutput } from '../types';

export function runA51AuditTrail(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!AUDIT_ROLES.some(role => role === ctx.actorRole)) throw new Error('AUDIT_SCOPE_DENIED');
  const report = inspectAudit(ctx.payload, ctx.tenantId);
  const severity = report.issue_count ? 'HIGH' : 'LOW';
  const summary = `Reported events: ${report.total_events}. Compliance review items: ${report.issue_count}.`;
  return {
    status: 'REVIEW_REQUIRED', riskLevel: severity, summary,
    findings: [{ code: report.issue_count ? 'A51_AUDIT_CORRELATION_GAP' : 'A51_AUDIT_SAMPLE_REVIEW',
      severity, message: summary, metrics: { totalEvents: report.total_events, gaps: report.missing_correlation } }],
    authorityCitations: ['SOC 2 CC7.2 Audit Trail Integrity'],
    structuredResult: { ...report, totalEvents: report.total_events, correlationGaps: report.missing_correlation },
  };
}

export function runA52Compliance(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!AUDIT_ROLES.some(role => role === ctx.actorRole)) throw new Error('COMPLIANCE_SCOPE_DENIED');
  const result = assessControls(ctx.payload, {
    tenant_id: ctx.tenantId, client_id: ctx.clientId, tax_case_id: ctx.taxCaseId, tax_year: ctx.taxYear,
  });
  const flagged = result.violations > 0 || result.count_mismatch;
  const severity = flagged ? 'CRITICAL' : 'MATERIAL';
  const summary = `Decisions inspected: ${result.decisions_inspected}. Deviations reported or detected: ${result.violations}. Verify against approved policy.`;
  return {
    status: 'REVIEW_REQUIRED', riskLevel: severity, summary,
    findings: [{ code: flagged ? 'A52_COMPLIANCE_ANOMALIES' : 'A52_COMPLIANCE_REVIEW', severity, message: summary }],
    authorityCitations: ['Treasury Circular 230', 'IRC §7216'],
    structuredResult: { ...result, mcViolations: result.maker_checker_violations,
      skippedGates: result.skipped_stage_gates, unreviewedDisclosures: result.unreviewed_disclosures },
  };
}

export function runA53Privacy(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!AUDIT_ROLES.some(role => role === ctx.actorRole)) throw new Error('PRIVACY_SCOPE_DENIED');
  const result = inspectPrivacy(ctx.payload, ctx.tenantId);
  const severity = result.critical ? 'CRITICAL' : 'MATERIAL';
  const summary = `Privacy review: ${result.flagged_samples} of ${result.inspected} samples flagged, ${result.flagged_field_count} field references, ${result.unencrypted_export_attempts} unencrypted exports.`;
  return {
    status: 'REVIEW_REQUIRED', riskLevel: severity, summary,
    findings: [{ code: result.critical ? 'A53_PRIVACY_BOUNDARY_ALERT' : 'A53_PRIVACY_SAMPLE_REVIEW', severity, message: summary }],
    authorityCitations: ['IRC §7216 Taxpayer Privacy', 'IRS Publication 4557'],
    structuredResult: { ...result, unmaskedFieldCount: result.flagged_field_count,
      unencryptedExports: result.unencrypted_export_attempts, rawPiiLogged: false },
  };
}

export function runA54Security(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!AUDIT_ROLES.some(role => role === ctx.actorRole)) throw new Error('SECURITY_SCOPE_DENIED');
  const { severity, summary, data } = securityTriage(ctx.payload, ctx.tenantId);
  return {
    status: 'REVIEW_REQUIRED', riskLevel: severity, summary,
    findings: [{ code: 'A54_SECURITY_POSTURE_REPORT', severity, message: summary }],
    authorityCitations: ['NIST SP 800-53 SI-4 System Monitoring'],
    structuredResult: { ...data, crossTenantProbes: data.cross_tenant_attempts_24h,
      promptInjections: data.prompt_injection_events_24h, authDenials: data.failed_auth_events_24h },
  };
}

export function runA55AccessControl(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!['admin', 'super_admin'].includes(ctx.actorRole)) throw new Error('ACCESS_SCOPE_DENIED');
  const { severity, summary, data } = assessAccess(ctx.payload, ctx.tenantId);
  return {
    status: 'REVIEW_REQUIRED', riskLevel: severity, summary,
    findings: [{ code: severity === 'MATERIAL' ? 'A55_ACCESS_REVIEW_REQUIRED' : 'A55_ACCESS_HYGIENE_FINDINGS',
      severity, message: summary }],
    authorityCitations: ['TaxGuard Staff AAL2 Policy (Migration 20261012000000)'],
    structuredResult: { ...data, expiredCreds: data.expired_staff_credentials,
      orphaned: data.inactive_staff_with_active_cases, staffWithoutMfa: data.staff_without_mfa, permissionsMutated: false },
  };
}

export function runA56AiGovernance(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!AUDIT_ROLES.some(role => role === ctx.actorRole)) throw new Error('GOVERNANCE_SCOPE_DENIED');
  const { data, severity, summary } = governanceReview(ctx.payload, ctx.tenantId);
  return {
    status: 'REVIEW_REQUIRED', riskLevel: severity, summary,
    findings: [{ code: 'A56_AI_GOVERNANCE_STATUS', severity, message: summary }],
    authorityCitations: ['NIST AI RMF 1.0 Govern & Map'],
    structuredResult: { ...data, activeKillSwitches: data.active_kill_switches,
      unapprovedModels: data.unapproved_model_attempts, budgetBreaches: data.budget_breaches },
  };
}

export function runA57HallucinationVerification(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  if (!ctx.tenantId?.trim() || !CLAIM_ROLES.some(role => role === ctx.actorRole)) throw new Error('CLAIM_SCOPE_DENIED');
  // This context has no server-authorized evidence. Never trust payload documents.
  const report = checkClaimReferences(ctx.payload.claims);
  const totalClaims = report.claim_results.length;
  const unsupportedCount = report.unsupported_claims.length;
  const summary = `${unsupportedCount} of ${totalClaims} claims require evidence or authority review.`;
  return {
    status: 'REVIEW_REQUIRED', riskLevel: 'CRITICAL', summary,
    findings: [{ code: 'A57_UNSUPPORTED_CLAIMS_FLAGGED', severity: 'CRITICAL', message: summary,
      metrics: { totalClaims, unsupportedCount } }],
    authorityCitations: ['TaxGuard Evidence-to-Conclusion Grounding Standard'],
    structuredResult: { ...report, totalClaims, unsupportedCount },
  };
}

export function runA58SystemHealth(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const dbReady = ctx.payload.database_ready !== false;
  const authReady = ctx.payload.auth_ready !== false;
  const failedJobs = Math.max(0, Math.trunc(Number(ctx.payload.failed_jobs_count ?? 0)));
  const http5xx = Math.max(0, Math.trunc(Number(ctx.payload.http_5xx_count_1h ?? 0)));
  const unhealthy = !dbReady || !authReady || http5xx > 5;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: unhealthy ? 'CRITICAL' : failedJobs > 0 ? 'HIGH' : 'LOW',
    summary: `System health: DB=${dbReady ? 'UP' : 'DOWN'}, Auth=${authReady ? 'UP' : 'DOWN'}, failed jobs=${failedJobs}, 1h 5xx=${http5xx}.`,
    findings: [{ code: unhealthy ? 'A58_SYSTEM_DEGRADED' : 'A58_SYSTEM_HEALTHY', severity: unhealthy ? 'CRITICAL' : 'LOW', message: `Database=${dbReady}, Auth=${authReady}, FailedJobs=${failedJobs}.` }],
    authorityCitations: ['TaxGuard Operational Reliability SLO'],
    structuredResult: { dbReady, authReady, failedJobs, http5xx },
  };
}

export function runA59ProviderIntegration(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const statuses = (ctx.payload.provider_statuses && typeof ctx.payload.provider_statuses === 'object' ? ctx.payload.provider_statuses : {}) as Record<string, string>;
  const entries = Object.entries(statuses).map(([provider, status]) => ({ provider, status }));
  const unconfigured = entries.filter((e) => e.status !== 'active' && e.status !== 'configured');

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: unconfigured.length > 0 ? 'MATERIAL' : 'LOW',
    summary: `Provider readiness audit: ${entries.length - unconfigured.length}/${entries.length} provider(s) active/configured. Zero secrets inspected or logged.`,
    findings: [{ code: 'A59_PROVIDER_READINESS', severity: unconfigured.length > 0 ? 'MATERIAL' : 'LOW', message: `Unconfigured/disabled providers: ${unconfigured.map((u) => u.provider).join(', ') || 'none'}.` }],
    authorityCitations: ['TaxGuard Provider Commissioning Matrix'],
    structuredResult: { providersChecked: entries.length, unconfiguredProviders: unconfigured.map((u) => u.provider) },
  };
}

export function runA60PracticeIntelligence(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const byStage = (ctx.payload.cases_by_stage && typeof ctx.payload.cases_by_stage === 'object' ? ctx.payload.cases_by_stage : {}) as Record<string, number>;
  let bottleneckStage = 'NONE';
  let maxCount = 0;
  let totalCases = 0;
  for (const [stage, count] of Object.entries(byStage)) {
    const n = Math.max(0, Math.trunc(Number(count || 0)));
    totalCases += n;
    if (n > maxCount) {
      maxCount = n;
      bottleneckStage = stage;
    }
  }
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: maxCount >= 20 ? 'HIGH' : 'LOW',
    summary: `Practice workload intelligence across ${totalCases} active case(s): primary bottleneck at ${bottleneckStage} (${maxCount} case(s)).`,
    findings: [{ code: 'A60_BOTTLENECK_ANALYTICS', severity: maxCount >= 20 ? 'HIGH' : 'LOW', message: `Highest concentration at ${bottleneckStage} (${maxCount}/${totalCases}).`, metrics: { totalCases, maxCount } }],
    authorityCitations: ['TaxGuard Practice Capacity & Workload Policy'],
    structuredResult: { totalCases, bottleneckStage, bottleneckCount: maxCount },
  };
}
