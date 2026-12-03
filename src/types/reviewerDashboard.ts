export type ReviewerArtifact = {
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
};

export interface ReviewerQueueItem {
  id: string;
  clientName: string;
  preparerName: string;
  activeStage: number;
  reviewStatus: string;
  highRisk?: boolean;
  priority?: string;
  dueDate?: string;
  scope: {
    tenantId: string;
    clientId: string;
    engagementId: string;
    taxYear: number;
  };
  [key: string]: any;
}

export interface ReviewerSnapshot {
  scope: {
    tenantId: string;
    clientId: string;
    engagementId: string;
    taxYear: number;
  };
  case: {
    id?: string;
    caseId?: string;
    activeStage: number;
    version?: number;
    revision?: number;
    openExceptions: number;
    [key: string]: any;
  };
  decisionsAvailable: boolean;
  independentReviewer: boolean;
  returns: Array<{
    returnId: string;
    returnType: string;
    jurisdiction: string;
    status: string;
    forms?: Array<{
      formNumber: string;
      formName: string;
      lineItems: Record<string, unknown>;
    }>;
    figures?: Record<string, unknown>;
    diagnostics?: Array<{
      code?: string;
      severity: string;
      message: string;
      resolved?: boolean;
    }>;
    [key: string]: any;
  }>;
  exceptions: Array<{
    id: string;
    code?: string;
    status?: string;
    severity?: string;
    source?: string;
    formId?: string;
    documentId?: string;
    explanation?: string;
    message?: string;
    assignedTo?: string;
    responsibleParty?: string;
    resolutionEvidenceIds?: string;
    resolution?: string;
    [key: string]: any;
  }>;
  resolutions: Array<{
    id: string;
    exceptionId: string;
    reason?: string;
    resolution?: string;
    recordedBy?: string;
    [key: string]: any;
  }>;
  documents: Array<{
    id: string;
    fileName?: string;
    status: string;
    version?: number;
    scanResult?: { clean?: boolean; verified?: boolean };
    [key: string]: any;
  }>;
  extractedFields: Array<{
    id: string;
    field: string;
    verifiedValue?: unknown;
    correctedValue?: unknown;
    proposedValue?: unknown;
    confidence?: number;
    [key: string]: any;
  }>;
  reconciliations: Array<{
    id: string;
    category?: string;
    status?: string;
    variance?: unknown;
    [key: string]: any;
  }>;
  stages: Array<{
    id: string;
    stage: number;
    status: string;
    requirementsMet?: boolean;
    [key: string]: any;
  }>;
  records: Array<{
    id: string;
    description?: string;
    category?: string;
    sourceDocumentId?: string;
    sourceFieldId?: string;
    normalizedValue?: unknown;
    provenance?: {
      sourceDocumentId?: string;
      sourceFieldId?: string;
      humanReviewer?: string;
    };
    [key: string]: any;
  }>;
  workpapers: Array<Record<string, any>>;
  history: ReviewerArtifact[];
  aiFindings: Array<{
    id: string;
    evidenceId?: string;
    proposal?: { purpose?: string; [key: string]: any };
    [key: string]: any;
  }>;
  [key: string]: any;
}
