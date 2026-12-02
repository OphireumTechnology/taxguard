export interface ReviewScope {
  tenantId: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
}

export interface ReviewerArtifact {
  id: string;
  action?: string;
  outcome?: string;
  status?: string;
  notes?: string;
  rationale?: string;
  actorUid?: string;
  reviewer?: string;
  reviewedBy?: string;
  recordedBy?: string;
  timestamp?: string;
  recordedAt?: string;
  approvedAt?: string;
  revision?: number;
  [key: string]: any;
}

export interface ReviewerQueueCase {
  id: string;
  caseId: string;
  scope: ReviewScope;
  clientId?: string;
  clientName?: string;
  taxYear?: number;
  reviewerUid: string;
  preparerUid?: string;
  caseStatus: string;
  reviewStatus: string;
  activeStage: number;
  status: string;
  openExceptions: number;
  highRisk?: boolean;
  dueDate?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface ReviewerReturn extends ReviewScope {
  returnId: string;
  jurisdiction: string;
  status: string;
  createdBy?: string;
  preparerCertifiedBy?: string;
  forms?: Array<{
    formNumber: string;
    formName: string;
    lineItems: Record<string, unknown>;
  }>;
  figures?: Record<string, unknown>;
  diagnostics?: Array<{
    severity: string;
    code: string;
    message: string;
    resolved: boolean;
  }>;
  [key: string]: any;
}

export interface ReviewerSnapshot {
  case: ReviewerQueueCase;
  scope: ReviewScope;
  decisionsAvailable: boolean;
  independentReviewer: boolean;
  returns: ReviewerReturn[];
  exceptions: Array<Record<string, any>>;
  resolutions: Array<Record<string, any>>;
  documents: Array<Record<string, any>>;
  reconciliations: Array<Record<string, any>>;
  stages: Array<Record<string, any>>;
  records: Array<Record<string, any>>;
  extractedFields: Array<Record<string, any>>;
  workpapers: Array<Record<string, any>>;
  history: ReviewerArtifact[];
  [key: string]: any;
}
