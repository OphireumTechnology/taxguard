export interface ControlCenterDimension {
  key: string;
  label: string;
  status: 'VERIFIED' | 'PARTIAL' | 'PENDING' | 'BLOCKED' | string;
  percentage: number;
  numerator: number;
  denominator: number;
  detail: string;
}

export interface ControlCenterRequirementItem {
  id: string;
  requirement: string;
  status: string;
  hasSourceFiles: boolean;
  testCount: number;
}

export interface DevelopmentControlCenterSnapshot {
  generatedAt: string;
  releaseTrack: string;
  productionReleaseStatus: string;
  sourceRevision: {
    branch: string;
    commitSha: string;
  };
  dimensions: Record<string, ControlCenterDimension>;
  canonicalImplementation: {
    percentage: number;
    numerator: number;
    denominator: number;
    functionallyImplemented: number;
    byStatus: Record<string, number>;
  };
  enterpriseControls: {
    percentage: number;
    validatedCount: number;
    implementedCount: number;
    totalControls: number;
    items: Array<{ id: string; requirement: string; status: string }>;
  };
  aiWorkforce: {
    percentage: number;
    specializedHandlersImplemented: number;
    authorizedOperationalAgents: number;
    hostedCommissionedAgents: number;
    a39ReservedFailClosed: boolean;
    totalCanonicalAgents: number;
    agents: Array<{
      agentId: string;
      name: string;
      reserved?: boolean;
      locallyImplemented: boolean;
      stagingAccepted: boolean;
      productionCommissioned: boolean;
      websiteIntegrated: boolean;
    }>;
  };
  databaseReadiness: {
    schemaState: string;
  };
  testExecution: {
    testsPassed: number;
    totalTests: number;
    commitBound: boolean;
    gitCommitSha?: string;
  };
  openDefects: {
    total: number;
    p0Blockers: number;
    items: Array<{
      id: string;
      category: string;
      severity: string;
      summary: string;
      releaseBlocking: boolean;
    }>;
  };
  master13DefectResolutions: Array<{
    id: string;
    severity: string;
    status: string;
    file: string;
    summary: string;
  }>;
  releaseGates: Array<{
    id: string;
    label: string;
    passed: boolean;
    reason: string;
  }>;
  requirementsCatalog: ControlCenterRequirementItem[];
  taxWorkflows: {
    stages: Array<{
      stage: number;
      name: string;
      gateStatus: string;
      productStatus: string;
    }>;
  };
  coreRoles: {
    roles: Array<{
      role: string;
      readStatus: string;
      fullStatus: string;
    }>;
  };
  externalProviderReadiness: Array<{
    provider: string;
    status: string;
    isOperational: boolean;
    description: string;
  }>;
  infrastructureReadiness: {
    railwayProductionUrl: string;
    railwaySynchronized: boolean;
    railwayEvidenceFresh: boolean;
    railwayCommitMatchesSource: boolean;
    publicWebsiteUrl: string;
    publicWebsiteVerified: boolean;
    resendEmailVerified: boolean;
    resendVerificationReason: string;
    cutoverRoutersTotal: number;
  };
}
