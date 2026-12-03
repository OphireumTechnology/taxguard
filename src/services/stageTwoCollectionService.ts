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

export const StageTwoCollectionService = {
  getWorkspaceContext(clientId: string, taxYear = 2025, ..._args: any[]): TaxYearCollectionWorkspaceContext {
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
  getRequirements(..._args: any[]): ChecklistRequirement[] {
    return [];
  },
  saveRequirements(...args: any[]): ChecklistRequirement[] {
    const reqs = args.find((a) => Array.isArray(a));
    return Array.isArray(reqs) ? reqs : [];
  },
  updateRequirementStatus(...args: any[]): Record<string, any> {
    return { status: String(args[args.length - 1] || 'missing') };
  },
  getUploadedDocuments(..._args: any[]): StageTwoUploadedDocument[] {
    return [];
  },
  getStagedSecurityDocuments(..._args: any[]): any[] {
    return [];
  },
  getQuarantinedDocuments(..._args: any[]): any[] {
    return [];
  },
  getHumanReviewQueue(..._args: any[]): any[] {
    return [];
  },
  getIntelligenceRecord(..._args: any[]): Record<string, any> | null {
    return null;
  },
  ingestDocumentUpload(...args: any[]): StageTwoUploadedDocument {
    const payload = args.find((a) => a && typeof a === 'object' && !Array.isArray(a)) || {};
    return {
      id: `doc_${Date.now().toString(36)}`,
      fileName: String(payload?.fileName || payload?.originalFileName || 'uploaded_document'),
      status: 'uploaded',
      uploadedAt: new Date().toISOString(),
      ...payload,
    };
  },
  dispositionQuarantinedDocument(..._args: any[]): Record<string, any> {
    return { updated: false };
  },
  executeHumanReviewAction(..._args: any[]): Record<string, any> {
    return { updated: false };
  },
  computeReadiness(
    requirements: ChecklistRequirement[] = [],
    ..._args: any[]
  ): CollectionReadinessReport {
    const list = Array.isArray(requirements) ? requirements : [];
    const required = list.filter((r) => r.required);
    const completed = required.filter((r) =>
      ['verified', 'uploaded', 'waived', 'not_applicable'].includes(r.status || '')
    );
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
  evaluateCollectionReadiness(...args: any[]): CollectionReadinessReport {
    const reqs = Array.isArray(args[0]) ? args[0] : [];
    return StageTwoCollectionService.computeReadiness(reqs);
  },
};
