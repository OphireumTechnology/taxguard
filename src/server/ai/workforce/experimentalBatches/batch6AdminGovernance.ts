import { assessControls } from '../complianceControls';
import { AUDIT_ROLES, inspectAudit } from '../auditInspection';
/**
 * TaxGuard AI Workforce — Batch 6: Admin, Security, Compliance & Governance (A51–A60)
 *
 * Read-only governance telemetry and risk evaluation for authorized administrators.
 * Never mutates RBAC permissions, security policies, or kill-switch states autonomously.
 */

import type { SpecializedAgentContext, SpecializedAgentFinding, SpecializedAgentOutput } from '../types';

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
  const unmaskedFields: string[] = Array.isArray(ctx.payload.unmasked_pii_field_names) ? ctx.payload.unmasked_pii_field_names.map(String) : [];
  const unencryptedExports = Math.max(0, Math.trunc(Number(ctx.payload.unencrypted_export_attempts ?? 0)));
  const critical = unmaskedFields.length > 0 || unencryptedExports > 0;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: critical ? 'CRITICAL' : 'LOW',
    summary: `Privacy boundary monitor: ${unmaskedFields.length} unmasked field reference(s), ${unencryptedExports} unencrypted export attempt(s). No raw PII logged.`,
    findings: [{ code: critical ? 'A53_PRIVACY_BOUNDARY_ALERT' : 'A53_PRIVACY_BOUNDARY_INTACT', severity: critical ? 'CRITICAL' : 'LOW', message: critical ? 'Immediate compliance officer review required.' : 'Zero raw PII exposures detected.' }],
    authorityCitations: ['IRC §7216 Taxpayer Privacy', 'IRS Publication 4557'],
    structuredResult: { unmaskedFieldCount: unmaskedFields.length, unencryptedExports, rawPiiLogged: false },
  };
}

export function runA54Security(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const crossTenantProbes = Math.max(0, Math.trunc(Number(ctx.payload.cross_tenant_probes_24h ?? 0)));
  const promptInjections = Math.max(0, Math.trunc(Number(ctx.payload.prompt_injections_24h ?? 0)));
  const authDenials = Math.max(0, Math.trunc(Number(ctx.payload.auth_denials_24h ?? 0)));
  const severity = crossTenantProbes > 0 || promptInjections > 0 ? 'CRITICAL' : authDenials > 10 ? 'HIGH' : 'LOW';

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: severity,
    summary: `24h security telemetry: ${crossTenantProbes} cross-tenant probe(s), ${promptInjections} prompt-injection attempt(s), ${authDenials} auth denial(s).`,
    findings: [{ code: 'A54_SECURITY_POSTURE_REPORT', severity, message: `Evaluated 24h security events for tenant ${ctx.tenantId}.` }],
    authorityCitations: ['NIST SP 800-53 SI-4 System Monitoring'],
    structuredResult: { crossTenantProbes, promptInjections, authDenials },
  };
}

export function runA55AccessControl(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const expiredCreds = Math.max(0, Math.trunc(Number(ctx.payload.expired_credentials ?? 0)));
  const orphaned = Math.max(0, Math.trunc(Number(ctx.payload.orphaned_assignments ?? 0)));
  const noMfa = Math.max(0, Math.trunc(Number(ctx.payload.staff_without_mfa ?? 0)));
  const issues = expiredCreds + orphaned + noMfa;

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: noMfa > 0 ? 'CRITICAL' : issues > 0 ? 'HIGH' : 'LOW',
    summary: `RBAC/RLS hygiene review: ${noMfa} staff without MFA, ${orphaned} orphaned assignment(s), ${expiredCreds} expired credential(s). Permissions never mutated by AI.`,
    findings: [{ code: issues > 0 ? 'A55_ACCESS_HYGIENE_FINDINGS' : 'A55_ACCESS_HYGIENE_CLEAN', severity: noMfa > 0 ? 'CRITICAL' : issues > 0 ? 'HIGH' : 'LOW', message: `MFA gaps: ${noMfa}, orphaned assignments: ${orphaned}.` }],
    authorityCitations: ['TaxGuard Staff AAL2 Policy (Migration 20261012000000)'],
    structuredResult: { expiredCreds, orphaned, staffWithoutMfa: noMfa, permissionsMutated: false },
  };
}

export function runA56AiGovernance(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const activeKillSwitches = Math.max(0, Math.trunc(Number(ctx.payload.active_kill_switches ?? 0)));
  const unapprovedModels = Math.max(0, Math.trunc(Number(ctx.payload.unapproved_model_attempts ?? 0)));
  const budgetBreaches = Math.max(0, Math.trunc(Number(ctx.payload.budget_breaches ?? 0)));

  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: unapprovedModels > 0 ? 'CRITICAL' : activeKillSwitches > 0 || budgetBreaches > 0 ? 'HIGH' : 'LOW',
    summary: `AI governance review: ${activeKillSwitches} active kill switch(es), ${unapprovedModels} unapproved model attempt(s), ${budgetBreaches} budget breach(es).`,
    findings: [{ code: 'A56_AI_GOVERNANCE_STATUS', severity: unapprovedModels > 0 ? 'CRITICAL' : 'MATERIAL', message: 'Model/prompt/kill-switch governance metrics evaluated.' }],
    authorityCitations: ['NIST AI RMF 1.0 Govern & Map'],
    structuredResult: { activeKillSwitches, unapprovedModels, budgetBreaches },
  };
}

export function runA57HallucinationVerification(ctx: SpecializedAgentContext): SpecializedAgentOutput {
  const claims: Array<{ text: string; evidence_source_ids?: string[]; authority_citations?: string[] }> = Array.isArray(ctx.payload.claims)
    ? ctx.payload.claims
    : [];
  const unsupported = claims.filter(
    (c) => (!Array.isArray(c.evidence_source_ids) || c.evidence_source_ids.length === 0) && (!Array.isArray(c.authority_citations) || c.authority_citations.length === 0)
  );
  const findings: SpecializedAgentFinding[] = [
    {
      code: unsupported.length > 0 ? 'A57_UNSUPPORTED_CLAIMS_FLAGGED' : 'A57_ALL_CLAIMS_GROUNDED',
      severity: unsupported.length > 0 ? 'CRITICAL' : 'LOW',
      message: unsupported.length > 0 ? `${unsupported.length} of ${claims.length} AI claim(s) lack both evidence IDs and authority citations.` : `All ${claims.length} claim(s) grounded in evidence or authority.`,
      metrics: { totalClaims: claims.length, unsupportedCount: unsupported.length },
    },
  ];
  return {
    status: 'REVIEW_REQUIRED',
    riskLevel: unsupported.length > 0 ? 'CRITICAL' : 'LOW',
    summary: `Hallucination verification challenge: ${unsupported.length}/${claims.length} claim(s) unsupported.`,
    findings,
    authorityCitations: ['TaxGuard Evidence-to-Conclusion Grounding Standard'],
    structuredResult: { totalClaims: claims.length, unsupportedCount: unsupported.length },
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
