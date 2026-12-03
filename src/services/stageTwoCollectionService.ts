export type CollectionDocumentStatus = string;

export interface ChecklistRequirement {
  id?: string;
  requirementId?: string;
  title?: string;
  name?: string;
  category?: string;
  description?: string;
  required?: boolean;
  status?: CollectionDocumentStatus;
  taxYear?: number;
  uploadedDocumentIds?: string[];
  waiverReason?: string;
  [key: string]: any;
}

export interface StageTwoUploadedDocument {
  id?: string;
  documentId?: string;
  clientId?: string;
  taxYear?: number;
  requirementId?: string;
  fileName?: string;
  originalFileName?: string;
  name?: string;
  category?: string;
  claimedCategory?: string;
  mimeType?: string;
  sizeBytes?: number;
  fileSizeBytes?: number;
  status?: CollectionDocumentStatus;
  uploadedAt?: string;
  sha256?: string;
  notes?: string;
  [key: string]: any;
}

export interface CollectionReadinessReport {
  clientId?: string;
  taxYear?: number;
  percentComplete: number;
  requiredCount: number;
  completedCount: number;
  missingCount: number;
  exceptionCount: number;
  readyForStageThree: boolean;
  blockingReasons: string[];
  incomeSummary?: {
    employmentCount: number;
    interestCount: number;
    dividendsCount: number;
    brokerageCount: number;
    businessCount: number;
  };
  [key: string]: any;
}

export interface TaxYearCollectionWorkspaceContext {
  clientId: string;
  taxYear: number;
  requirements: ChecklistRequirement[];
  documents: StageTwoUploadedDocument[];
  readiness: CollectionReadinessReport;
  [key: string]: any;
}

export const StageTwoCollectionService: Record<string, any> = new Proxy(
  {
    getWorkspaceContext(clientId: string, taxYear = 2025): TaxYearCollectionWorkspaceContext {
      return {
        clientId,
        taxYear,
        requirements: [],
        documents: [],
        readiness: {
          clientId,
          taxYear,
          percentComplete: 0,
          requiredCount: 0,
          completedCount: 0,
          missingCount: 0,
          exceptionCount: 0,
          readyForStageThree: false,
          blockingReasons: [],
        },
      };
    },
    getRequirements(_clientId: string, _taxYear = 2025): ChecklistRequirement[] {
      return [];
    },
    getUploadedDocuments(_clientId: string, _taxYear = 2025): StageTwoUploadedDocument[] {
      return [];
    },
    computeReadiness(
      requirements: ChecklistRequirement[] = [],
      _documents: StageTwoUploadedDocument[] = []
    ): CollectionReadinessReport {
      const required = requirements.filter((r) => r.required);
      const completed = required.filter((r) => ['verified', 'uploaded', 'waived', 'not_applicable'].includes(r.status || ''));
      const missing = required.length - completed.length;
      return {
        percentComplete: required.length ? Math.round((completed.length / required.length) * 100) : 100,
        requiredCount: required.length,
        completedCount: completed.length,
        missingCount: missing,
        exceptionCount: 0,
        readyForStageThree: missing === 0,
        blockingReasons: missing > 0 ? [`${missing} required document(s) outstanding.`] : [],
      };
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return (..._args: any[]) => [];
    },
  }
);
