/**
 * TaxGuard Master Development 12.0 — Dynamic Development Control Center Service
 *
 * Computes all 12 administrator-facing governance and commissioning metrics dynamically
 * from live runtime probes, canonical registries, traceability evidence, and recorded
 * deployment/test artifacts. Zero hardcoded completion percentages, zero secrets, zero PII.
 */
import fs from 'node:fs';
import path from 'node:path';
import { CANONICAL_AGENTS } from '../ai/registry';
import { buildWorkforceMatrix, workforceMatrixTotals } from '../ai/workforceMatrix';
import { ALL_WORKFORCE_AGENT_SPECS } from './ai/workforce/WorkforceDispatcher';
import { SPECIALIZED_AGENT_HANDLERS } from './ai/workforce/dispatcher';
import { ROUTE_CUTOVER_CATALOG } from './routeCutover';
import { ProviderReadinessRegistry } from './taxguard/providerReadiness.service';

export interface TraceabilityRequirementRow {
  id: string;
  requirement: string;
  status: string;
  implementation: string[];
  tests: string[];
  remaining: string;
  releaseClassification?: string;
}

export interface DevelopmentControlCenterDeps {
  workspaceRoot?: string;
  checkSchemaReadiness?: typeof ProviderReadinessRegistry.checkDatabaseSchemaReadiness;
  getAllProviderStatuses?: typeof ProviderReadinessRegistry.getAllProviderStatuses;
  now?: () => string;
}

export interface PercentageMetric {
  numerator: number;
  denominator: number;
  percentage: number;
}

export interface OpenDefectSummary {
  id: string;
  category: 'DATABASE' | 'DEPLOYMENT' | 'SECURITY' | 'PROVIDER' | 'WORKFLOW' | 'GOVERNANCE';
  severity: 'P0_BLOCKER' | 'P1_HIGH' | 'P2_POLICY';
  releaseBlocking: boolean;
  summary: string;
}

export interface DevelopmentControlCenterSnapshot {
  generatedAt: string;
  releaseTrack: string;
  productionReleaseStatus:
    | 'PRODUCTION_FULLY_ACCEPTED'
    | 'DATABASE_COMMISSIONING_INCOMPLETE'
    | 'DEPLOYMENT_SYNCHRONIZATION_PENDING'
    | 'EXTERNAL_PROVIDER_COMMISSIONING_INCOMPLETE';
  canonicalImplementation: PercentageMetric & {
    implementedWithFiles: number;
    byStatus: Record<string, number>;
  };
  canonicalValidation: PercentageMetric & {
    validatedCount: number;
    insufficientlyTestedCount: number;
    missingOrIncompleteCount: number;
    externalInfraCount: number;
    humanPolicyCount: number;
  };
  enterpriseControls: PercentageMetric & {
    totalControls: number;
    validatedCount: number;
    implementedCount: number;
    byStatus: Record<string, number>;
  };
  taxWorkflows: PercentageMetric & {
    totalStages: number;
    deterministicGatesValidated: number;
    productExperiencesValidated: number;
    stages: Array<{
      stage: number;
      name: string;
      gateStatus: string;
      productStatus: string;
    }>;
  };
  coreRoles: PercentageMetric & {
    totalCoreRoles: number;
    readShellsValidated: number;
    fullWorkflowsValidated: number;
    illustrativeRolesCount: number;
    roles: Array<{
      role: string;
      readStatus: string;
      fullStatus: string;
    }>;
  };
  aiWorkforce: PercentageMetric & {
    totalCanonicalAgents: number;
    authorizedOperationalAgents: number;
    specializedHandlersImplemented: number;
    a39ReservedFailClosed: boolean;
    hostedCommissionedAgents: number;
    matrixTotals: Record<string, unknown>;
  };
  databaseReadiness: {
    schemaState: string;
    verifiedTablesCount: number;
    totalRequiredTables: number;
    description: string;
    checkedAt: string;
    supabaseProjectRef: string;
    repairSqlAvailable: boolean;
    liveCommissioningVerified: boolean;
  };
  infrastructureReadiness: {
    supabaseConfigured: boolean;
    railwayProductionUrl: string;
    publicWebsiteUrl: string;
    railwaySynchronized: boolean;
    publicWebsiteVerified: boolean;
    resendEmailVerified: boolean;
    cutoverRoutersTotal: number;
  };
  externalProviderReadiness: Array<{
    provider: string;
    status: string;
    isOperational: boolean;
    description: string;
    lastChecked: string;
  }>;
  openDefects: {
    total: number;
    p0Blockers: number;
    items: OpenDefectSummary[];
  };
  testExecution: {
    recorded: boolean;
    executedAt: string | null;
    suitesPassed: number;
    totalSuites: number;
    testsPassed: number;
    totalTests: number;
    passPercentage: number;
  };
}

function pct(numerator: number, denominator: number): number {
  if (denominator <= 0) return 0;
  return Math.round((numerator / denominator) * 1000) / 10;
}

function safeReadWorkspaceJson<T>(workspaceRoot: string, relativePath: string): T | null {
  try {
    const resolvedRoot = path.resolve(workspaceRoot);
    const resolvedTarget = path.resolve(resolvedRoot, relativePath);
    if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) return null;
    if (!fs.existsSync(resolvedTarget)) return null;
    return JSON.parse(fs.readFileSync(resolvedTarget, 'utf8')) as T;
  } catch {
    return null;
  }
}

function workspaceFileExists(workspaceRoot: string, relativePath: string): boolean {
  try {
    const resolvedRoot = path.resolve(workspaceRoot);
    const resolvedTarget = path.resolve(resolvedRoot, relativePath);
    if (!resolvedTarget.startsWith(resolvedRoot + path.sep)) return false;
    return fs.existsSync(resolvedTarget);
  } catch {
    return false;
  }
}

export async function buildDevelopmentControlCenterSnapshot(
  deps: DevelopmentControlCenterDeps = {},
): Promise<DevelopmentControlCenterSnapshot> {
  const workspaceRoot = deps.workspaceRoot ?? process.cwd();
  const nowIso = (deps.now ?? (() => new Date().toISOString()))();

  const traceability = safeReadWorkspaceJson<{ requirements?: TraceabilityRequirementRow[] }>(
    workspaceRoot,
    'docs/taxguard-master-traceability.json',
  );
  const requirements = Array.isArray(traceability?.requirements) ? traceability.requirements : [];

  const byStatus: Record<string, number> = {};
  let implementedWithFiles = 0;
  for (const row of requirements) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    const hasFiles =
      Array.isArray(row.implementation) &&
      row.implementation.length > 0 &&
      row.implementation.every(rel => workspaceFileExists(workspaceRoot, rel));
    if (hasFiles && row.status !== 'MISSING OR INCOMPLETE') {
      implementedWithFiles += 1;
    }
  }

  const totalRequirements = requirements.length;
  const validatedCount = byStatus['IMPLEMENTED AND VALIDATED'] ?? 0;
  const insufficientlyTestedCount = byStatus['IMPLEMENTED BUT INSUFFICIENTLY TESTED'] ?? 0;
  const missingOrIncompleteCount = byStatus['MISSING OR INCOMPLETE'] ?? 0;
  const externalInfraCount = byStatus['REQUIRES EXTERNAL INFRASTRUCTURE'] ?? 0;
  const humanPolicyCount = byStatus['REQUIRES HUMAN POLICY OR REGULATORY APPROVAL'] ?? 0;

  // Enterprise controls (CONTROL-*)
  const controlRows = requirements.filter(r => r.id.startsWith('CONTROL-'));
  const controlByStatus: Record<string, number> = {};
  let controlImplemented = 0;
  for (const row of controlRows) {
    controlByStatus[row.status] = (controlByStatus[row.status] ?? 0) + 1;
    if (
      row.status === 'IMPLEMENTED AND VALIDATED' ||
      row.status === 'IMPLEMENTED BUT INSUFFICIENTLY TESTED'
    ) {
      controlImplemented += 1;
    }
  }
  const controlValidated = controlByStatus['IMPLEMENTED AND VALIDATED'] ?? 0;

  // 18 Tax workflows (STAGE-01..18-GATE & STAGE-01..18-PRODUCT)
  const stageGateRows = requirements.filter(r => /^STAGE-\d{2}-GATE$/.test(r.id));
  const stageProductMap = new Map(
    requirements
      .filter(r => /^STAGE-\d{2}-PRODUCT$/.test(r.id))
      .map(r => [r.id.slice(0, 8), r]),
  );
  const stages = stageGateRows.map(gateRow => {
    const prefix = gateRow.id.slice(0, 8);
    const stageNum = Number.parseInt(prefix.slice(6, 8), 10);
    const productRow = stageProductMap.get(prefix);
    const name = productRow
      ? productRow.requirement.replace(/\s+complete product experience\/integration$/i, '')
      : gateRow.requirement;
    return {
      stage: stageNum,
      name,
      gateStatus: gateRow.status,
      productStatus: productRow?.status ?? 'UNKNOWN',
    };
  });
  const deterministicGatesValidated = stages.filter(
    s => s.gateStatus === 'IMPLEMENTED AND VALIDATED',
  ).length;
  const productExperiencesValidated = stages.filter(
    s => s.productStatus === 'IMPLEMENTED AND VALIDATED',
  ).length;

  // 7 Core roles (ROLE-*-READ & ROLE-*-FULL) + 3 illustrative
  const roleReadRows = requirements.filter(r => /^ROLE-.*-READ$/.test(r.id));
  const roleFullMap = new Map(
    requirements
      .filter(r => /^ROLE-.*-FULL$/.test(r.id))
      .map(r => [r.id.replace(/-FULL$/, ''), r]),
  );
  const roles = roleReadRows.map(readRow => {
    const baseKey = readRow.id.replace(/-READ$/, '');
    const fullRow = roleFullMap.get(baseKey);
    return {
      role: baseKey.replace(/^ROLE-/, ''),
      readStatus: readRow.status,
      fullStatus: fullRow?.status ?? 'UNKNOWN',
    };
  });
  const readShellsValidated = roles.filter(r => r.readStatus === 'IMPLEMENTED AND VALIDATED').length;
  const fullWorkflowsValidated = roles.filter(r => r.fullStatus === 'IMPLEMENTED AND VALIDATED').length;
  const illustrativeRolesCount = requirements.filter(
    r => r.id.startsWith('ROLE-') && !r.id.endsWith('-READ') && !r.id.endsWith('-FULL'),
  ).length;

  // AI Workforce (A00–A60, A39 reserved)
  const matrixRows = buildWorkforceMatrix();
  const matrixTotals = workforceMatrixTotals(matrixRows) as unknown as Record<string, unknown>;
  const totalCanonicalAgents = CANONICAL_AGENTS.length;
  const a39Spec = ALL_WORKFORCE_AGENT_SPECS.find(s => s.agent_id === 'A39');
  const a39ReservedFailClosed = Boolean(
    a39Spec && a39Spec.allowed_roles.length === 0 && a39Spec.workflow_stages.length === 0,
  );
  const authorizedOperationalAgents = totalCanonicalAgents - (a39ReservedFailClosed ? 1 : 0);
  const specializedHandlersImplemented = ALL_WORKFORCE_AGENT_SPECS.filter(
    s => s.agent_id !== 'A39' && typeof SPECIALIZED_AGENT_HANDLERS[s.agent_id] === 'function',
  ).length;
  const hostedCommissionedAgents = matrixRows.filter(
    row => String((row as any).commissioningStatus ?? '') === 'COMMISSIONED',
  ).length;

  // Live database & provider readiness
  const schemaCheck = await (
    deps.checkSchemaReadiness
      ? deps.checkSchemaReadiness()
      : ProviderReadinessRegistry.checkDatabaseSchemaReadiness()
  ).catch(() => ({
    state: 'DATABASE_UNAVAILABLE',
    verifiedTablesCount: 0,
    totalRequiredTables: 15,
    description: 'Database schema verification could not complete.',
    checkedAt: nowIso,
  }));

  const rawProviders = deps.getAllProviderStatuses
    ? deps.getAllProviderStatuses()
    : ProviderReadinessRegistry.getAllProviderStatuses();
  const externalProviderReadiness = rawProviders.map(p => ({
    provider: p.provider,
    status: p.status,
    isOperational: Boolean(p.isOperational),
    description: p.description,
    lastChecked: p.lastChecked,
  }));

  // Recorded deployment & test evidence (read-only local artifacts)
  const testEvidence = safeReadWorkspaceJson<{
    generatedAt?: string;
    vitest?: { suitesPassed?: number; totalSuites?: number; testsPassed?: number; totalTests?: number };
  }>(workspaceRoot, 'docs/recovery/TAXGUARD_MASTER_12_TEST_EVIDENCE.json');

  const deploymentEvidence = safeReadWorkspaceJson<{
    railway?: { synchronized?: boolean; readyStatus?: number };
    githubPages?: { verified?: boolean };
    supabase?: { liveRepairApplied?: boolean };
    resend?: { verified?: boolean };
  }>(workspaceRoot, 'docs/recovery/TAXGUARD_MASTER_12_DEPLOYMENT_EVIDENCE.json');

  const repairSqlAvailable = workspaceFileExists(
    workspaceRoot,
    'docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql',
  );
  const liveCommissioningVerified =
    schemaCheck.state === 'DATABASE_READY' && Boolean(deploymentEvidence?.supabase?.liveRepairApplied);
  const railwaySynchronized = Boolean(deploymentEvidence?.railway?.synchronized);
  const publicWebsiteVerified = Boolean(deploymentEvidence?.githubPages?.verified);
  const resendEmailVerified = Boolean(deploymentEvidence?.resend?.verified);

  const testExecution = {
    recorded: Boolean(testEvidence?.vitest),
    executedAt: testEvidence?.generatedAt ?? null,
    suitesPassed: testEvidence?.vitest?.suitesPassed ?? 0,
    totalSuites: testEvidence?.vitest?.totalSuites ?? 0,
    testsPassed: testEvidence?.vitest?.testsPassed ?? 0,
    totalTests: testEvidence?.vitest?.totalTests ?? 0,
    passPercentage: pct(
      testEvidence?.vitest?.testsPassed ?? 0,
      testEvidence?.vitest?.totalTests ?? 0,
    ),
  };

  // Dynamically assembled open defects
  const defects: OpenDefectSummary[] = [];
  if (!liveCommissioningVerified) {
    defects.push({
      id: 'DEFECT-DB-COMMISSIONING',
      category: 'DATABASE',
      severity: 'P0_BLOCKER',
      releaseBlocking: true,
      summary:
        'Live Supabase production database (yialkjanoxqrlcsbykzc) requires operator backup confirmation and execution of Master Recovery 11 SQL repair and verification.',
    });
  }
  if (!railwaySynchronized) {
    defects.push({
      id: 'DEFECT-RAILWAY-DEPLOY',
      category: 'DEPLOYMENT',
      severity: 'P0_BLOCKER',
      releaseBlocking: true,
      summary:
        'Live Railway production backend (api.destriataxservices.com) must be redeployed from latest main and pass /api/ready + /api/health/ready with HTTP 200.',
    });
  }
  if (!resendEmailVerified) {
    defects.push({
      id: 'DEFECT-RESEND-DELIVERY',
      category: 'PROVIDER',
      severity: 'P0_BLOCKER',
      releaseBlocking: true,
      summary:
        'Live Resend transactional email delivery and Supabase Auth SMTP dispatch require verified live synthetic confirmation.',
    });
  }
  if (missingOrIncompleteCount > 0) {
    defects.push({
      id: 'DEFECT-CANONICAL-GAPS',
      category: 'WORKFLOW',
      severity: 'P1_HIGH',
      releaseBlocking: false,
      summary: `${missingOrIncompleteCount} canonical requirement rows remain classified MISSING OR INCOMPLETE pending durable production cutover.`,
    });
  }
  if (humanPolicyCount > 0) {
    defects.push({
      id: 'DEFECT-HUMAN-POLICY-GATES',
      category: 'GOVERNANCE',
      severity: 'P2_POLICY',
      releaseBlocking: false,
      summary: `${humanPolicyCount} canonical requirement rows await explicit owner policy, legal/regulatory approval, or hosted AI commissioning sign-off.`,
    });
  }

  let productionReleaseStatus: DevelopmentControlCenterSnapshot['productionReleaseStatus'];
  if (!liveCommissioningVerified) {
    productionReleaseStatus = 'DATABASE_COMMISSIONING_INCOMPLETE';
  } else if (!railwaySynchronized || !publicWebsiteVerified) {
    productionReleaseStatus = 'DEPLOYMENT_SYNCHRONIZATION_PENDING';
  } else if (!resendEmailVerified || hostedCommissionedAgents < authorizedOperationalAgents) {
    productionReleaseStatus = 'EXTERNAL_PROVIDER_COMMISSIONING_INCOMPLETE';
  } else if (
    totalRequirements > 0 &&
    validatedCount === totalRequirements &&
    defects.filter(d => d.releaseBlocking).length === 0
  ) {
    productionReleaseStatus = 'PRODUCTION_FULLY_ACCEPTED';
  } else {
    productionReleaseStatus = 'EXTERNAL_PROVIDER_COMMISSIONING_INCOMPLETE';
  }

  return {
    generatedAt: nowIso,
    releaseTrack: 'TAXGUARD_MASTER_DEVELOPMENT_12_0',
    productionReleaseStatus,
    canonicalImplementation: {
      numerator: implementedWithFiles,
      denominator: totalRequirements,
      percentage: pct(implementedWithFiles, totalRequirements),
      implementedWithFiles,
      byStatus,
    },
    canonicalValidation: {
      numerator: validatedCount,
      denominator: totalRequirements,
      percentage: pct(validatedCount, totalRequirements),
      validatedCount,
      insufficientlyTestedCount,
      missingOrIncompleteCount,
      externalInfraCount,
      humanPolicyCount,
    },
    enterpriseControls: {
      numerator: controlValidated,
      denominator: controlRows.length,
      percentage: pct(controlValidated, controlRows.length),
      totalControls: controlRows.length,
      validatedCount: controlValidated,
      implementedCount: controlImplemented,
      byStatus: controlByStatus,
    },
    taxWorkflows: {
      numerator: deterministicGatesValidated,
      denominator: stages.length,
      percentage: pct(deterministicGatesValidated, stages.length),
      totalStages: stages.length,
      deterministicGatesValidated,
      productExperiencesValidated,
      stages,
    },
    coreRoles: {
      numerator: readShellsValidated,
      denominator: roles.length,
      percentage: pct(readShellsValidated, roles.length),
      totalCoreRoles: roles.length,
      readShellsValidated,
      fullWorkflowsValidated,
      illustrativeRolesCount,
      roles,
    },
    aiWorkforce: {
      numerator: specializedHandlersImplemented,
      denominator: authorizedOperationalAgents,
      percentage: pct(specializedHandlersImplemented, authorizedOperationalAgents),
      totalCanonicalAgents,
      authorizedOperationalAgents,
      specializedHandlersImplemented,
      a39ReservedFailClosed,
      hostedCommissionedAgents,
      matrixTotals,
    },
    databaseReadiness: {
      schemaState: schemaCheck.state,
      verifiedTablesCount: schemaCheck.verifiedTablesCount,
      totalRequiredTables: schemaCheck.totalRequiredTables,
      description: schemaCheck.description,
      checkedAt: schemaCheck.checkedAt,
      supabaseProjectRef: 'yialkjanoxqrlcsbykzc',
      repairSqlAvailable,
      liveCommissioningVerified,
    },
    infrastructureReadiness: {
      supabaseConfigured: Boolean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL),
      railwayProductionUrl: 'https://api.destriataxservices.com/',
      publicWebsiteUrl: 'https://destriataxservices.com/',
      railwaySynchronized,
      publicWebsiteVerified,
      resendEmailVerified,
      cutoverRoutersTotal: ROUTE_CUTOVER_CATALOG.length,
    },
    externalProviderReadiness,
    openDefects: {
      total: defects.length,
      p0Blockers: defects.filter(d => d.severity === 'P0_BLOCKER').length,
      items: defects,
    },
    testExecution,
  };
}
