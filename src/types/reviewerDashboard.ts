export interface ReviewScope {
  tenantId?: string;
  clientId?: string;
  engagementId?: string;
  taxYear: number;
  [key: string]: any;
}

export interface ReviewerArtifact {
  id: string;
  name?: string;
  type?: string;
  status?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface ReviewerReturn {
  id?: string;
  returnId: string;
  returnType?: string;
  jurisdiction?: string;
  caseId?: string;
  clientId?: string;
  clientName?: string;
  taxYear: number;
  formType?: string;
  status?: string;
  assignedReviewerId?: string;
  submittedAt?: string;
  [key: string]: any;
}

export interface ReviewerQueueCase {
  id: string;
  caseId?: string;
  clientId?: string;
  clientName: string;
  preparerName?: string;
  scope: ReviewScope;
  taxYear?: number;
  activeStage: number;
  stage?: number;
  status?: string;
  reviewStatus?: string;
  highRisk?: boolean;
  dueDate?: string;
  priority?: string;
  assignedAccountantName?: string;
  artifacts?: ReviewerArtifact[];
  [key: string]: any;
}

export interface ReviewerSnapshot {
  scope: ReviewScope;
  case: {
    activeStage: number;
    version?: number;
    revision?: number;
    [key: string]: any;
  };
  decisionsAvailable?: boolean;
  independentReviewer?: boolean;
  cases?: ReviewerQueueCase[];
  returns: ReviewerReturn[];
  artifacts?: ReviewerArtifact[];
  summary?: Record<string, any>;
  generatedAt?: string;
  [key: string]: any;
}
