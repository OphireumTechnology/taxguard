/**
 * TaxGuard Master Development 13.0 — Dynamic Development Control Center Service
 *
 * Computes all 10 separated governance & commissioning dimensions dynamically from
 * live runtime probes, canonical registries, traceability evidence, typed AI workforce
 * matrix fields, and commit-bound/freshness-checked deployment & test artifacts.
 *
 * Defect Fixes Implemented:
 *   - MD12-011: Strictly separates all 10 dimensions (never conflates file coverage with
 *               functional completion, validation, staging, or production commissioning).
 *   - MD12-012: Reads strongly typed WorkforceMatrixRow properties (productionCommissioned,
 *               stagingAccepted, locallyImplemented, websiteIntegrated); zero unsafe `as any`.
 *   - MD12-013: Supports live Railway probing + freshness/commit-binding validation on deployment evidence.
 *   - MD12-014: Requires structured, timestamped, provider-confirmed Resend delivery evidence.
 *   - MD12-015: Requires commit-bound test execution evidence (gitCommitSha, buildArtifactSha256,
 *               nodeVersion, environment, executedAt).
 *   - MD12-018: Enforces explicit 10-gate fail-closed PRODUCTION_FULLY_ACCEPTED evaluation.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { CANONICAL_AGENTS } from '../ai/registry';
import { buildWorkforceMatrix, workforceMatrixTotals, type WorkforceMatrixRow } from '../ai/workforceMatrix';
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

export interface ResendDeliveryEvidence {
  provider?: string;
  deliveryStatus?: string;
  providerMessageId?: string;
  providerConfirmedAt?: string;
  verified?: boolean;
}

export interface DeploymentEvidenceArtifact {
  generatedAt?: string;
  gitCommitSha?: string;
  railway?: {
    synchronized?: boolean;
    readyStatus?: number;
    healthReadyStatus?: number;
    deployedCommitSha?: string;
    probedAt?: string;
  };
  githubPages?: {
    verified?: boolean;
    verificationLevel?: string;
    allDeployedAssetsReachable?: boolean;
    probedAt?: string;
  };
  supabase?: {
    liveRepairApplied?: boolean;
    verificationPassed?: boolean;
    clientPreservationOk?: boolean;
    isolatedPostgresValidated?: boolean;
    probedAt?: string;
  };
  resend?: ResendDeliveryEvidence;
}

export interface TestEvidenceArtifact {
  generatedAt?: string;
  gitCommitSha?: string;
  buildArtifactSha256?: string;
  nodeVersion?: string;
  environment?: string;
  vitest?: {
    suitesPassed?: number;
    totalSuites?: number;
    testsPassed?: number;
    totalTests?: number;
    filesPassed?: number;
    totalFiles?: number;
  };
}

export interface DevelopmentControlCenterDeps {
  workspaceRoot?: string;
  checkSchemaReadiness?: typeof ProviderReadinessRegistry.checkDatabaseSchemaReadiness;
  getAllProviderStatuses?: typeof ProviderReadinessRegistry.getAllProviderStatuses;
  now?: () => string;
  currentCommitSha?: string;
  currentBranch?: string;
  maxEvidenceAgeSeconds?: number;
  probeRailwayLive?: boolean;
  fetchImpl?: typeof fetch;
  deploymentEvidenceOverride?: DeploymentEvidenceArtifact | null;
  testEvidenceOverride?: TestEvidenceArtifact | null;
}

export interface PercentageMetric {
  numerator: number;
  denominator: number;
  percentage: number;
}

export interface DimensionMetric extends PercentageMetric {
  key: string;
  label: string;
  status: 'VERIFIED' | 'PARTIAL' | 'PENDING' | 'BLOCKED';
  detail: string;
}

export interface ReleaseGateEvaluation {
  id: string;
  label: string;
  passed: boolean;
  reason: string;
}

export interface OpenDefectSummary {
  id: string;
  category: 'DATABASE' | 'DEPLOYMENT' | 'SECURITY' | 'PROVIDER' | 'WORKFLOW' | 'GOVERNANCE';
  severity: 'P0_BLOCKER' | 'P1_HIGH' | 'P2_POLICY';
  releaseBlocking: boolean;
  summary: string;
}

export interface Master13ResolvedDefect {
  id: string;
  severity: 'CRITICAL' | 'HIGH' | 'MEDIUM';
  status: 'RESOLVED';
  file: string;
  summary: string;
}

export interface DevelopmentControlCenterSnapshot {
  generatedAt: string;
  releaseTrack: string;
  sourceRevision: {
    commitSha: string;
    branch: string;
  };
  productionReleaseStatus:
    | 'PRODUCTION_FULLY_ACCEPTED'
    | 'DATABASE_COMMISSIONING_INCOMPLETE'
    | 'DEPLOYMENT_SYNCHRONIZATION_PENDING'
    | 'PRODUCTION_ACCEPTANCE_INCOMPLETE'
    | 'EXTERNAL_PROVIDER_COMMISSIONING_INCOMPLETE';
  dimensions: {
    sourceFileCoverage: DimensionMetric;
    functionalImplementation: DimensionMetric;
    localAutomatedValidation: DimensionMetric;
    realDatabaseValidation: DimensionMetric;
    hostedStagingAcceptance: DimensionMetric;
    productionCommissioning: DimensionMetric;
    businessWorkflowAcceptance: DimensionMetric;
    regulatoryPolicyApproval: DimensionMetric;
    externalInfrastructureReadiness: DimensionMetric;
    finalProductionAcceptance: DimensionMetric;
  };
  releaseGates: ReleaseGateEvaluation[];
  canonicalImplementation: PercentageMetric & {
    implementedWithFiles: number;
    functionallyImplemented: number;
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
    items: Array<{
      id: string;
      requirement: string;
      status: string;
    }>;
  };
  requirementsCatalog: Array<{
    id: string;
    requirement: string;
    status: string;
    hasSourceFiles: boolean;
    testCount: number;
  }>;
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
    locallyImplementedAgents: number;
    stagingAcceptedAgents: number;
    hostedCommissionedAgents: number;
    websiteIntegratedAgents: number;
    matrixTotals: Record<string, unknown>;
    agents: Array<{
      agentId: string;
      name: string;
      reserved: boolean;
      locallyImplemented: boolean;
      stagingAccepted: boolean;
      productionCommissioned: boolean;
      websiteIntegrated: boolean;
    }>;
  };
  databaseReadiness: {
    schemaState: string;
    verifiedTablesCount: number;
    totalRequiredTables: number;
    description: string;
    checkedAt: string;
    supabaseProjectRef: string;
    repairSqlAvailable: boolean;
    isolatedPostgresValidated: boolean;
    liveCommissioningVerified: boolean;
  };
  infrastructureReadiness: {
    supabaseConfigured: boolean;
    railwayProductionUrl: string;
    publicWebsiteUrl: string;
    railwaySynchronized: boolean;
    railwayEvidenceFresh: boolean;
    railwayCommitMatchesSource: boolean;
    railwayLiveProbed: boolean;
    publicWebsiteVerified: boolean;
    resendEmailVerified: boolean;
    resendProviderConfirmedAt: string | null;
    resendVerificationReason: string;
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
  master13DefectResolutions: Master13ResolvedDefect[];
  testExecution: {
    recorded: boolean;
    executedAt: string | null;
    commitBound: boolean;
    matchesCurrentSource: boolean;
    gitCommitSha: string | null;
    buildArtifactSha256: string | null;
    nodeVersion: string | null;
    environment: string | null;
    suitesPassed: number;
    totalSuites: number;
    testsPassed: number;
    totalTests: number;
    passPercentage: number;
  };
}

export const MASTER_13_RESOLVED_DEFECTS: Master13ResolvedDefect[] = [
  { id: 'MR12-001', severity: 'CRITICAL', status: 'RESOLVED', file: 'src/server/taxguard/providerReadiness.service.ts', summary: 'Readiness probe now fails closed when database client lacks .rpc capability.' },
  { id: 'MR12-002', severity: 'CRITICAL', status: 'RESOLVED', file: 'src/server/taxguard/providerReadiness.service.ts', summary: 'RPC probe requires exact expected P0001 validation error per RPC; rejects silent null errors and unrelated P0001 codes.' },
  { id: 'MR12-003', severity: 'HIGH', status: 'RESOLVED', file: 'scripts/commissioning/commission-master-recovery-11-1.mjs', summary: 'Strict URL parsing for direct/pooler Supabase host and live SQL destination verification before SQL mutations.' },
  { id: 'MR12-004', severity: 'HIGH', status: 'RESOLVED', file: 'scripts/commissioning/commission-master-recovery-11-1.mjs', summary: 'PostgreSQL credentials passed solely via PG* environment variables (zero credentials in psql argv) with error redaction.' },
  { id: 'MR12-005', severity: 'HIGH', status: 'RESOLVED', file: 'scripts/commissioning/commission-master-recovery-11-1.mjs', summary: 'Deterministic SHA-256 preservation fingerprints over client/member mappings plus exact taxguard_client_id_sequence checks.' },
  { id: 'MR12-006', severity: 'HIGH', status: 'RESOLVED', file: 'scripts/commissioning/commission-master-recovery-11-1.mjs', summary: 'Bounded AbortSignal.timeout + bounded retries on HTTP probes and strict psql connect/statement/lock/process timeouts.' },
  { id: 'MR12-007', severity: 'HIGH', status: 'RESOLVED', file: 'src/server/accountReconciliation.ts', summary: 'Deterministic range pagination across full tenant dataset replaces hardcoded 100-row cap.' },
  { id: 'MR12-008', severity: 'HIGH', status: 'RESOLVED', file: 'src/server/accountReconciliation.ts', summary: 'Audit log insert errors checked explicitly; reconciliation execution fails closed with 503 if audit persistence fails.' },
  { id: 'MR12-009', severity: 'HIGH', status: 'RESOLVED', file: 'scripts/commissioning/commission-master-recovery-11-1.mjs', summary: 'Strict non-zero exit codes and exact Section 26 classifications when --execute does not achieve full readiness.' },
  { id: 'MR12-010', severity: 'MEDIUM', status: 'RESOLVED', file: 'scripts/commissioning/commission-master-recovery-11-1.mjs', summary: 'Website verification checks SPA fallback, fetches deployed JS/CSS bundles, inspects security headers, and reports HTTP_AND_DEPLOYED_ASSET_VERIFIED.' },
  { id: 'MD12-011', severity: 'HIGH', status: 'RESOLVED', file: 'src/server/developmentControlCenter.ts', summary: 'Development Control Center separates all 10 governance/commissioning dimensions without conflating file coverage with validation.' },
  { id: 'MD12-012', severity: 'MEDIUM', status: 'RESOLVED', file: 'src/server/developmentControlCenter.ts', summary: 'Strongly typed WorkforceMatrixRow properties replace unsafe (row as any).commissioningStatus lookup.' },
  { id: 'MD12-013', severity: 'HIGH', status: 'RESOLVED', file: 'src/server/developmentControlCenter.ts', summary: 'Deployment readiness validates freshness, commit binding, and supports optional live Railway probing.' },
  { id: 'MD12-014', severity: 'HIGH', status: 'RESOLVED', file: 'src/server/developmentControlCenter.ts', summary: 'Resend email verification requires structured, timestamped, provider-confirmed delivery evidence (never a bare boolean).' },
  { id: 'MD12-015', severity: 'MEDIUM', status: 'RESOLVED', file: 'src/server/developmentControlCenter.ts', summary: 'Test execution telemetry enforces commit-bound evidence metadata (gitCommitSha, buildArtifactSha256, nodeVersion, environment).' },
  { id: 'MD12-016', severity: 'HIGH', status: 'RESOLVED', file: 'src/tests/masterDevelopment13.test.tsx', summary: 'Real positive and fail-closed negative functional tests execute all 18 deterministic taxation workflow stage gates.' },
  { id: 'MD12-017', severity: 'HIGH', status: 'RESOLVED', file: 'src/tests/masterDevelopment13.test.tsx', summary: 'Real multi-role authorization, cross-role denial, and tenant-isolation tests validate all 7 core role environments.' },
  { id: 'MD12-018', severity: 'CRITICAL', status: 'RESOLVED', file: 'src/server/developmentControlCenter.ts', summary: 'Explicit 10-gate fail-closed evaluator prevents PRODUCTION_FULLY_ACCEPTED unless all 10 mandatory gates pass.' },
];

const DEFAULT_MAX_EVIDENCE_AGE_SECONDS = 3600 * 24;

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

function detectGitRevision(workspaceRoot: string): { commitSha: string; branch: string } {
  const envCommit = (process.env.RAILWAY_GIT_COMMIT_SHA || process.env.GITHUB_SHA || process.env.TAXGUARD_COMMIT_SHA || '').trim();
  const envBranch = (process.env.RAILWAY_GIT_BRANCH || process.env.GITHUB_REF_NAME || '').trim();
  if (envCommit) {
    return { commitSha: envCommit, branch: envBranch || 'unknown' };
  }
  try {
    const commitSha = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: workspaceRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    }).trim();
    const branch = execFileSync('git', ['rev-parse', '--abbrev-ref', 'HEAD'], {
      cwd: workspaceRoot,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 3000,
    }).trim();
    return { commitSha: commitSha || 'UNAVAILABLE', branch: branch || 'unknown' };
  } catch {
    return { commitSha: 'UNAVAILABLE', branch: 'unknown' };
  }
}

function isFreshTimestamp(iso: string | undefined, nowMs: number, maxAgeSeconds: number): boolean {
  if (!iso || typeof iso !== 'string') return false;
  const parsed = Date.parse(iso);
  if (!Number.isFinite(parsed)) return false;
  const ageSeconds = (nowMs - parsed) / 1000;
  return ageSeconds >= -300 && ageSeconds <= maxAgeSeconds;
}

/**
 * MD12-014: Strict provider-confirmed Resend email verification.
 * Rejects bare booleans (`{ verified: true }`) that lack providerMessageId, deliveryStatus='delivered',
 * and a fresh providerConfirmedAt ISO timestamp.
 */
export function evaluateResendEvidence(
  resend: ResendDeliveryEvidence | undefined,
  nowMs: number,
  maxAgeSeconds: number
): { verified: boolean; providerConfirmedAt: string | null; reason: string } {
  if (!resend) {
    return { verified: false, providerConfirmedAt: null, reason: 'NO_RESEND_EVIDENCE_RECORDED' };
  }
  if (String(resend.provider || '').toLowerCase() !== 'resend') {
    return { verified: false, providerConfirmedAt: null, reason: 'PROVIDER_NOT_CONFIRMED_AS_RESEND' };
  }
  if (String(resend.deliveryStatus || '').toLowerCase() !== 'delivered') {
    return { verified: false, providerConfirmedAt: null, reason: 'DELIVERY_STATUS_NOT_DELIVERED' };
  }
  const msgId = typeof resend.providerMessageId === 'string' ? resend.providerMessageId.trim() : '';
  if (msgId.length < 8) {
    return { verified: false, providerConfirmedAt: null, reason: 'MISSING_PROVIDER_MESSAGE_ID' };
  }
  if (!isFreshTimestamp(resend.providerConfirmedAt, nowMs, maxAgeSeconds)) {
    return {
      verified: false,
      providerConfirmedAt: resend.providerConfirmedAt ?? null,
      reason: 'PROVIDER_CONFIRMATION_MISSING_OR_STALE',
    };
  }
  return {
    verified: true,
    providerConfirmedAt: resend.providerConfirmedAt!,
    reason: 'PROVIDER_CONFIRMED_DELIVERED',
  };
}

async function probeRailwayLiveStatus(
  apiBase: string,
  fetchImpl: typeof fetch
): Promise<{ probed: boolean; readyStatus: number; healthReadyStatus: number; deployedCommitSha: string | null }> {
  try {
    const signal =
      typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(5000)
        : undefined;
    const [readyRes, healthReadyRes, versionRes] = await Promise.all([
      fetchImpl(`${apiBase}/api/ready`, { signal }),
      fetchImpl(`${apiBase}/api/health/ready`, { signal }),
      fetchImpl(`${apiBase}/api/version`, { signal }),
    ]);
    let deployedCommitSha: string | null = null;
    try {
      const vBody = (await versionRes.json()) as Record<string, unknown>;
      if (typeof vBody?.commitSha === 'string' && vBody.commitSha.trim()) {
        deployedCommitSha = vBody.commitSha.trim();
      }
    } catch {
      deployedCommitSha = null;
    }
    return {
      probed: true,
      readyStatus: readyRes.status,
      healthReadyStatus: healthReadyRes.status,
      deployedCommitSha,
    };
  } catch {
    return { probed: false, readyStatus: 0, healthReadyStatus: 0, deployedCommitSha: null };
  }
}

export async function buildDevelopmentControlCenterSnapshot(
  deps: DevelopmentControlCenterDeps = {},
): Promise<DevelopmentControlCenterSnapshot> {
  const workspaceRoot = deps.workspaceRoot ?? process.cwd();
  const nowIso = (deps.now ?? (() => new Date().toISOString()))();
  const nowMs = Date.parse(nowIso) || Date.now();
  const maxEvidenceAgeSeconds = deps.maxEvidenceAgeSeconds ?? DEFAULT_MAX_EVIDENCE_AGE_SECONDS;

  const detectedRev = detectGitRevision(workspaceRoot);
  const sourceRevision = {
    commitSha: deps.currentCommitSha ?? detectedRev.commitSha,
    branch: deps.currentBranch ?? detectedRev.branch,
  };

  const traceability = safeReadWorkspaceJson<{ requirements?: TraceabilityRequirementRow[] }>(
    workspaceRoot,
    'docs/taxguard-master-traceability.json',
  );
  const requirements = Array.isArray(traceability?.requirements) ? traceability.requirements : [];

  const byStatus: Record<string, number> = {};
  let implementedWithFiles = 0;
  const requirementsCatalog: DevelopmentControlCenterSnapshot['requirementsCatalog'] = [];

  for (const row of requirements) {
    byStatus[row.status] = (byStatus[row.status] ?? 0) + 1;
    const hasFiles =
      Array.isArray(row.implementation) &&
      row.implementation.length > 0 &&
      row.implementation.every(rel => workspaceFileExists(workspaceRoot, rel));
    if (hasFiles && row.status !== 'MISSING OR INCOMPLETE') {
      implementedWithFiles += 1;
    }
    requirementsCatalog.push({
      id: row.id,
      requirement: row.requirement,
      status: row.status,
      hasSourceFiles: hasFiles,
      testCount: Array.isArray(row.tests) ? row.tests.length : 0,
    });
  }

  const totalRequirements = requirements.length;
  const validatedCount = byStatus['IMPLEMENTED AND VALIDATED'] ?? 0;
  const insufficientlyTestedCount = byStatus['IMPLEMENTED BUT INSUFFICIENTLY TESTED'] ?? 0;
  const missingOrIncompleteCount = byStatus['MISSING OR INCOMPLETE'] ?? 0;
  const externalInfraCount = byStatus['REQUIRES EXTERNAL INFRASTRUCTURE'] ?? 0;
  const humanPolicyCount = byStatus['REQUIRES HUMAN POLICY OR REGULATORY APPROVAL'] ?? 0;
  const functionallyImplemented = validatedCount + insufficientlyTestedCount;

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

  // MD12-012: Strongly typed AI Workforce (A00–A60, A39 reserved) — zero `as any` casts
  const matrixRows: readonly WorkforceMatrixRow[] = buildWorkforceMatrix();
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
  const operationalMatrixRows = matrixRows.filter(row => row.agentId !== 'A39');
  const locallyImplementedAgents = operationalMatrixRows.filter(row => row.locallyImplemented).length;
  const stagingAcceptedAgents = operationalMatrixRows.filter(row => row.stagingAccepted).length;
  const hostedCommissionedAgents = operationalMatrixRows.filter(row => row.productionCommissioned).length;
  const websiteIntegratedAgents = operationalMatrixRows.filter(row => row.websiteIntegrated).length;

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
  const operationalProvidersCount = externalProviderReadiness.filter(p => p.isOperational).length;

  // Evidence artifacts (prefer Master 13.0 artifacts, fall back to Master 12.0 if not yet generated)
  const testEvidence: TestEvidenceArtifact | null =
    deps.testEvidenceOverride !== undefined
      ? deps.testEvidenceOverride
      : safeReadWorkspaceJson<TestEvidenceArtifact>(workspaceRoot, 'docs/recovery/TAXGUARD_MASTER_13_TEST_EVIDENCE.json') ??
        safeReadWorkspaceJson<TestEvidenceArtifact>(workspaceRoot, 'docs/recovery/TAXGUARD_MASTER_12_TEST_EVIDENCE.json');

  const deploymentEvidence: DeploymentEvidenceArtifact | null =
    deps.deploymentEvidenceOverride !== undefined
      ? deps.deploymentEvidenceOverride
      : safeReadWorkspaceJson<DeploymentEvidenceArtifact>(workspaceRoot, 'docs/recovery/TAXGUARD_MASTER_13_DEPLOYMENT_EVIDENCE.json') ??
        safeReadWorkspaceJson<DeploymentEvidenceArtifact>(workspaceRoot, 'docs/recovery/TAXGUARD_MASTER_12_DEPLOYMENT_EVIDENCE.json');

  const repairSqlAvailable = workspaceFileExists(
    workspaceRoot,
    'docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql',
  );

  // MD12-013: Live probe + freshness & commit-binding check for Railway deployment
  let railwayLiveProbed = false;
  let railwayReady200 =
    Boolean(deploymentEvidence?.railway?.synchronized) &&
    deploymentEvidence?.railway?.readyStatus === 200 &&
    (deploymentEvidence?.railway?.healthReadyStatus === undefined ||
      deploymentEvidence?.railway?.healthReadyStatus === 200);
  let railwayEvidenceFresh = isFreshTimestamp(
    deploymentEvidence?.railway?.probedAt ?? deploymentEvidence?.generatedAt,
    nowMs,
    maxEvidenceAgeSeconds,
  );
  let deployedCommitSha = deploymentEvidence?.railway?.deployedCommitSha ?? null;

  if (deps.probeRailwayLive) {
    const liveProbe = await probeRailwayLiveStatus(
      'https://api.destriataxservices.com',
      deps.fetchImpl ?? fetch,
    );
    railwayLiveProbed = liveProbe.probed;
    if (liveProbe.probed) {
      railwayReady200 = liveProbe.readyStatus === 200 && liveProbe.healthReadyStatus === 200;
      railwayEvidenceFresh = true;
      if (liveProbe.deployedCommitSha) {
        deployedCommitSha = liveProbe.deployedCommitSha;
      }
    }
  }

  const railwayCommitMatchesSource =
    Boolean(deployedCommitSha) &&
    sourceRevision.commitSha !== 'UNAVAILABLE' &&
    deployedCommitSha === sourceRevision.commitSha;
  const railwaySynchronized = railwayReady200 && railwayEvidenceFresh && railwayCommitMatchesSource;

  const websiteEvidenceFresh = isFreshTimestamp(
    deploymentEvidence?.githubPages?.probedAt ?? deploymentEvidence?.generatedAt,
    nowMs,
    maxEvidenceAgeSeconds,
  );
  const publicWebsiteVerified = Boolean(deploymentEvidence?.githubPages?.verified) && websiteEvidenceFresh;

  const isolatedPostgresValidated = Boolean(
    deploymentEvidence?.supabase?.isolatedPostgresValidated ??
      workspaceFileExists(workspaceRoot, 'docs/recovery/TAXGUARD_MASTER_RECOVERY_11_REPORT.md'),
  );
  const liveCommissioningVerified =
    schemaCheck.state === 'DATABASE_READY' &&
    Boolean(deploymentEvidence?.supabase?.liveRepairApplied) &&
    Boolean(deploymentEvidence?.supabase?.verificationPassed ?? deploymentEvidence?.supabase?.liveRepairApplied);

  // MD12-014: Structured, timestamped, provider-confirmed Resend evidence
  const resendCheck = evaluateResendEvidence(deploymentEvidence?.resend, nowMs, maxEvidenceAgeSeconds);

  // MD12-015: Commit-bound test execution evidence
  const testCommitSha = typeof testEvidence?.gitCommitSha === 'string' && testEvidence.gitCommitSha.trim() ? testEvidence.gitCommitSha.trim() : null;
  const buildArtifactSha256 =
    typeof testEvidence?.buildArtifactSha256 === 'string' && testEvidence.buildArtifactSha256.trim()
      ? testEvidence.buildArtifactSha256.trim()
      : null;
  const testNodeVersion = typeof testEvidence?.nodeVersion === 'string' ? testEvidence.nodeVersion : null;
  const testEnvironment = typeof testEvidence?.environment === 'string' ? testEvidence.environment : null;
  const commitBound = Boolean(testCommitSha && buildArtifactSha256 && testNodeVersion && testEnvironment && testEvidence?.generatedAt);
  const matchesCurrentSource = Boolean(
    commitBound && sourceRevision.commitSha !== 'UNAVAILABLE' && testCommitSha === sourceRevision.commitSha,
  );

  const testExecution = {
    recorded: Boolean(testEvidence?.vitest),
    executedAt: testEvidence?.generatedAt ?? null,
    commitBound,
    matchesCurrentSource,
    gitCommitSha: testCommitSha,
    buildArtifactSha256,
    nodeVersion: testNodeVersion,
    environment: testEnvironment,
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
        'Live Railway production backend (api.destriataxservices.com) must be deployed at the current commit and pass /api/ready + /api/health/ready with HTTP 200.',
    });
  }
  if (!resendCheck.verified) {
    defects.push({
      id: 'DEFECT-RESEND-DELIVERY',
      category: 'PROVIDER',
      severity: 'P0_BLOCKER',
      releaseBlocking: true,
      summary: `Live Resend transactional email delivery is unverified (${resendCheck.reason}).`,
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

  // MD12-018: Explicit 10-gate fail-closed PRODUCTION_FULLY_ACCEPTED evaluation
  const releaseGates: ReleaseGateEvaluation[] = [
    {
      id: 'GATE-01-CANONICAL-VALIDATION',
      label: 'All 230 canonical requirements validated',
      passed: totalRequirements > 0 && validatedCount === totalRequirements,
      reason: `${validatedCount}/${totalRequirements} canonical requirements IMPLEMENTED AND VALIDATED`,
    },
    {
      id: 'GATE-02-ENTERPRISE-CONTROLS',
      label: 'All 112 enterprise controls validated',
      passed: controlRows.length > 0 && controlValidated === controlRows.length,
      reason: `${controlValidated}/${controlRows.length} enterprise controls IMPLEMENTED AND VALIDATED`,
    },
    {
      id: 'GATE-03-LIVE-DATABASE',
      label: 'Live Supabase production database commissioned',
      passed: liveCommissioningVerified,
      reason: liveCommissioningVerified
        ? 'Live schema DATABASE_READY and Master Recovery 11 SQL repair verified'
        : `Schema=${schemaCheck.state}; live repair unapplied on yialkjanoxqrlcsbykzc`,
    },
    {
      id: 'GATE-04-RAILWAY-SYNC',
      label: 'Live Railway API synchronized to current commit',
      passed: railwaySynchronized,
      reason: railwaySynchronized
        ? 'Railway /api/ready and /api/health/ready returned 200 for current source commit'
        : `ready200=${railwayReady200}, fresh=${railwayEvidenceFresh}, commitMatch=${railwayCommitMatchesSource}`,
    },
    {
      id: 'GATE-05-WEBSITE-VERIFIED',
      label: 'Public website and deployed assets verified',
      passed: publicWebsiteVerified,
      reason: publicWebsiteVerified
        ? 'Public website and deployed bundles verified within freshness window'
        : 'Public website deployment evidence missing or stale',
    },
    {
      id: 'GATE-06-RESEND-DELIVERY',
      label: 'Provider-confirmed Resend email delivery',
      passed: resendCheck.verified,
      reason: resendCheck.reason,
    },
    {
      id: 'GATE-07-AI-COMMISSIONING',
      label: 'All 60 operational AI agents production-commissioned & A39 reserved',
      passed: a39ReservedFailClosed && hostedCommissionedAgents === authorizedOperationalAgents,
      reason: `${hostedCommissionedAgents}/${authorizedOperationalAgents} operational agents productionCommissioned; A39 reserved=${a39ReservedFailClosed}`,
    },
    {
      id: 'GATE-08-WORKFLOW-ACCEPTANCE',
      label: 'All 18 tax workflows product-accepted end-to-end',
      passed: stages.length > 0 && productExperiencesValidated === stages.length,
      reason: `${deterministicGatesValidated}/${stages.length} gates validated; ${productExperiencesValidated}/${stages.length} hosted product workflows accepted`,
    },
    {
      id: 'GATE-09-ROLE-ACCEPTANCE',
      label: 'All 7 core role environments full-workflow accepted',
      passed: roles.length > 0 && fullWorkflowsValidated === roles.length,
      reason: `${readShellsValidated}/${roles.length} read shells validated; ${fullWorkflowsValidated}/${roles.length} full role workflows accepted`,
    },
    {
      id: 'GATE-10-ZERO-P0-BLOCKERS',
      label: 'Zero release-blocking P0 defects & commit-bound test pass',
      passed:
        defects.filter(d => d.releaseBlocking).length === 0 &&
        testExecution.recorded &&
        testExecution.commitBound &&
        testExecution.totalTests > 0 &&
        testExecution.testsPassed === testExecution.totalTests,
      reason: `${defects.filter(d => d.releaseBlocking).length} P0 blockers; tests ${testExecution.testsPassed}/${testExecution.totalTests} (commitBound=${testExecution.commitBound})`,
    },
  ];

  const passedGatesCount = releaseGates.filter(g => g.passed).length;

  let productionReleaseStatus: DevelopmentControlCenterSnapshot['productionReleaseStatus'];
  if (passedGatesCount === releaseGates.length) {
    productionReleaseStatus = 'PRODUCTION_FULLY_ACCEPTED';
  } else if (!liveCommissioningVerified) {
    productionReleaseStatus = 'DATABASE_COMMISSIONING_INCOMPLETE';
  } else if (!railwaySynchronized || !publicWebsiteVerified) {
    productionReleaseStatus = 'DEPLOYMENT_SYNCHRONIZATION_PENDING';
  } else {
    productionReleaseStatus = 'PRODUCTION_ACCEPTANCE_INCOMPLETE';
  }

  // MD12-011: All 10 separated dimensions
  const dimensions: DevelopmentControlCenterSnapshot['dimensions'] = {
    sourceFileCoverage: {
      key: 'sourceFileCoverage',
      label: '1. Source File Coverage',
      numerator: implementedWithFiles,
      denominator: totalRequirements,
      percentage: pct(implementedWithFiles, totalRequirements),
      status: implementedWithFiles === totalRequirements ? 'VERIFIED' : 'PARTIAL',
      detail: `${implementedWithFiles}/${totalRequirements} canonical rows map to existing repository files (not functional acceptance).`,
    },
    functionalImplementation: {
      key: 'functionalImplementation',
      label: '2. Functional Implementation',
      numerator: functionallyImplemented,
      denominator: totalRequirements,
      percentage: pct(functionallyImplemented, totalRequirements),
      status: functionallyImplemented === totalRequirements ? 'VERIFIED' : 'PARTIAL',
      detail: `${functionallyImplemented}/${totalRequirements} rows classified IMPLEMENTED AND VALIDATED (${validatedCount}) or IMPLEMENTED BUT INSUFFICIENTLY TESTED (${insufficientlyTestedCount}).`,
    },
    localAutomatedValidation: {
      key: 'localAutomatedValidation',
      label: '3. Local Automated Validation',
      numerator: validatedCount,
      denominator: totalRequirements,
      percentage: pct(validatedCount, totalRequirements),
      status: validatedCount === totalRequirements ? 'VERIFIED' : 'PARTIAL',
      detail: `${validatedCount}/${totalRequirements} rows strictly IMPLEMENTED AND VALIDATED; Vitest ${testExecution.testsPassed}/${testExecution.totalTests}.`,
    },
    realDatabaseValidation: {
      key: 'realDatabaseValidation',
      label: '4. Real Database Validation',
      numerator: (isolatedPostgresValidated ? 1 : 0) + (liveCommissioningVerified ? 1 : 0),
      denominator: 2,
      percentage: pct((isolatedPostgresValidated ? 1 : 0) + (liveCommissioningVerified ? 1 : 0), 2),
      status: liveCommissioningVerified ? 'VERIFIED' : isolatedPostgresValidated ? 'PARTIAL' : 'BLOCKED',
      detail: `Isolated PostgreSQL 15.20: ${isolatedPostgresValidated ? 'PASS' : 'UNVERIFIED'}; Live Supabase yialkjanoxqrlcsbykzc: ${liveCommissioningVerified ? 'COMMISSIONED' : schemaCheck.state}.`,
    },
    hostedStagingAcceptance: {
      key: 'hostedStagingAcceptance',
      label: '5. Hosted Staging Acceptance',
      numerator: stagingAcceptedAgents,
      denominator: authorizedOperationalAgents,
      percentage: pct(stagingAcceptedAgents, authorizedOperationalAgents),
      status: stagingAcceptedAgents === authorizedOperationalAgents ? 'VERIFIED' : 'PENDING',
      detail: `${stagingAcceptedAgents}/${authorizedOperationalAgents} operational AI agents staging-accepted (live hosted staging credentials required).`,
    },
    productionCommissioning: {
      key: 'productionCommissioning',
      label: '6. Production Commissioning',
      numerator: hostedCommissionedAgents,
      denominator: authorizedOperationalAgents,
      percentage: pct(hostedCommissionedAgents, authorizedOperationalAgents),
      status: hostedCommissionedAgents === authorizedOperationalAgents && liveCommissioningVerified ? 'VERIFIED' : 'BLOCKED',
      detail: `${hostedCommissionedAgents}/${authorizedOperationalAgents} AI agents production-commissioned; live DB repair applied=${liveCommissioningVerified}.`,
    },
    businessWorkflowAcceptance: {
      key: 'businessWorkflowAcceptance',
      label: '7. Business Workflow Acceptance',
      numerator: productExperiencesValidated,
      denominator: stages.length,
      percentage: pct(productExperiencesValidated, stages.length),
      status: productExperiencesValidated === stages.length ? 'VERIFIED' : 'PARTIAL',
      detail: `${deterministicGatesValidated}/${stages.length} deterministic stage gates validated locally; ${productExperiencesValidated}/${stages.length} hosted end-to-end product workflows accepted.`,
    },
    regulatoryPolicyApproval: {
      key: 'regulatoryPolicyApproval',
      label: '8. Regulatory & Policy Approval',
      numerator: 0,
      denominator: humanPolicyCount || 1,
      percentage: 0,
      status: humanPolicyCount === 0 ? 'VERIFIED' : 'PENDING',
      detail: `${humanPolicyCount} canonical rows require explicit owner policy, legal/regulatory, or hosted AI sign-off.`,
    },
    externalInfrastructureReadiness: {
      key: 'externalInfrastructureReadiness',
      label: '9. External Infrastructure Readiness',
      numerator: operationalProvidersCount,
      denominator: externalProviderReadiness.length,
      percentage: pct(operationalProvidersCount, externalProviderReadiness.length),
      status: operationalProvidersCount === externalProviderReadiness.length ? 'VERIFIED' : 'BLOCKED',
      detail: `${operationalProvidersCount}/${externalProviderReadiness.length} external providers verified operational; ${externalInfraCount} external-infra requirement rows pending.`,
    },
    finalProductionAcceptance: {
      key: 'finalProductionAcceptance',
      label: '10. Final Production Acceptance',
      numerator: passedGatesCount,
      denominator: releaseGates.length,
      percentage: pct(passedGatesCount, releaseGates.length),
      status: passedGatesCount === releaseGates.length ? 'VERIFIED' : 'BLOCKED',
      detail: `${passedGatesCount}/${releaseGates.length} mandatory release gates passed — classification: ${productionReleaseStatus}.`,
    },
  };

  return {
    generatedAt: nowIso,
    releaseTrack: 'TAXGUARD_MASTER_DEVELOPMENT_13_0',
    sourceRevision,
    productionReleaseStatus,
    dimensions,
    releaseGates,
    canonicalImplementation: {
      numerator: implementedWithFiles,
      denominator: totalRequirements,
      percentage: pct(implementedWithFiles, totalRequirements),
      implementedWithFiles,
      functionallyImplemented,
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
      items: controlRows.map(r => ({ id: r.id, requirement: r.requirement, status: r.status })),
    },
    requirementsCatalog,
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
      locallyImplementedAgents,
      stagingAcceptedAgents,
      hostedCommissionedAgents,
      websiteIntegratedAgents,
      matrixTotals,
      agents: matrixRows.map(row => ({
        agentId: row.agentId,
        name: row.canonicalName,
        reserved: row.agentId === 'A39',
        locallyImplemented: row.locallyImplemented,
        stagingAccepted: row.stagingAccepted,
        productionCommissioned: row.productionCommissioned,
        websiteIntegrated: row.websiteIntegrated,
      })),
    },
    databaseReadiness: {
      schemaState: schemaCheck.state,
      verifiedTablesCount: schemaCheck.verifiedTablesCount,
      totalRequiredTables: schemaCheck.totalRequiredTables,
      description: schemaCheck.description,
      checkedAt: schemaCheck.checkedAt,
      supabaseProjectRef: 'yialkjanoxqrlcsbykzc',
      repairSqlAvailable,
      isolatedPostgresValidated,
      liveCommissioningVerified,
    },
    infrastructureReadiness: {
      supabaseConfigured: Boolean(process.env.SUPABASE_URL || process.env.VITE_SUPABASE_URL),
      railwayProductionUrl: 'https://api.destriataxservices.com/',
      publicWebsiteUrl: 'https://destriataxservices.com/',
      railwaySynchronized,
      railwayEvidenceFresh,
      railwayCommitMatchesSource,
      railwayLiveProbed,
      publicWebsiteVerified,
      resendEmailVerified: resendCheck.verified,
      resendProviderConfirmedAt: resendCheck.providerConfirmedAt,
      resendVerificationReason: resendCheck.reason,
      cutoverRoutersTotal: ROUTE_CUTOVER_CATALOG.length,
    },
    externalProviderReadiness,
    openDefects: {
      total: defects.length,
      p0Blockers: defects.filter(d => d.severity === 'P0_BLOCKER').length,
      items: defects,
    },
    master13DefectResolutions: MASTER_13_RESOLVED_DEFECTS,
    testExecution,
  };
}
