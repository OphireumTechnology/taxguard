import type {
  DocumentIntelligenceRecord,
  HumanReviewAction,
  HumanReviewQueueItem,
  TaxDocumentCategory,
} from './stageTwoDocumentIntelligenceService';
import {
  StageTwoIntakeSecurityService,
  type StagedSecurityDocument,
} from './stageTwoIntakeSecurityService';

export type CollectionDocumentStatus =
  | 'Required'
  | 'Requested'
  | 'Received'
  | 'Processing'
  | 'Under Review'
  | 'Accepted'
  | 'Rejected'
  | 'Missing'
  | 'Superseded'
  | 'Not Applicable'
  | 'MISSING'
  | 'UPLOADED'
  | 'PROCESSING'
  | 'UNDER_REVIEW'
  | 'ACCEPTED'
  | 'REJECTED'
  | 'NOT_APPLICABLE'
  | string;

export interface ChecklistRequirement {
  requirementId: string;
  clientId: string;
  taxYear: number;
  title: string;
  formNumber: string;
  formCode?: string;
  category: string;
  jurisdiction: string;
  statutoryBasis?: string;
  description: string;
  priority: 'Required' | 'Recommended' | 'Conditional' | 'REQUIRED' | 'RECOMMENDED' | 'CONDITIONAL' | string;
  status: CollectionDocumentStatus;
  associatedDocumentId?: string;
  notApplicableReason?: string;
  lastUpdated?: string;
}

export interface StageTwoUploadedDocument {
  documentId: string;
  clientId: string;
  engagementId?: string;
  taxYear: number;
  uploaderSource?: string;
  uploadedBy: string;
  originalFileName: string;
  fileName?: string;
  fileSizeBytes: number;
  mimeType: string;
  claimedCategory: string;
  category?: string;
  associatedRequirementId?: string;
  requirementId?: string;
  sha256Hash: string;
  sha256?: string;
  uploadTimestamp: string;
  uploadedAt?: string;
  processingStatus: 'Received' | 'Processing' | 'Under Review' | 'Accepted' | 'Rejected' | string;
  status?: string;
  isVerified?: boolean;
  securityCheckStatus?: string;
  notes?: string;
  intelligenceRecord?: DocumentIntelligenceRecord;
}

export interface CollectionReadinessReport {
  requiredCount: number;
  receivedCount: number;
  readinessScore: number;
  missingCount: number;
  rejectedCount: number;
  underReviewCount: number;
  totalCount: number;
  acceptedCount: number;
  completionPercentage: number;
  isReadyForStageThree: boolean;
  nextAction: {
    message: string;
    supportingText?: string;
  };
}

export interface TaxYearCollectionWorkspaceContext {
  clientId: string;
  taxYear: number;
  engagementId: string;
  entityName: string;
  returnType: string;
  entityClassification: string;
  filingStatus: string;
  jurisdictions: string[];
  assignedPreparer: string;
  assignedReviewer: string;
}

export interface DocumentUploadIngestInput {
  clientId: string;
  engagementId?: string;
  taxYear: number;
  uploaderSource?: string;
  uploadedBy: string;
  originalFileName: string;
  fileSizeBytes: number;
  mimeType: string;
  claimedCategory: string;
  associatedRequirementId?: string;
  sha256Hash?: string;
  file?: File;
  fileBytes?: Uint8Array;
  stagedSecurityDoc?: StagedSecurityDocument;
  notes?: string;
}

const inMemoryRequirements = new Map<string, ChecklistRequirement[]>();
const inMemoryUploads = new Map<string, StageTwoUploadedDocument[]>();
const inMemoryIntelligence = new Map<string, DocumentIntelligenceRecord>();

export const StageTwoCollectionService = {
  inMemoryUploads,
  getWorkspaceContext(clientId = 'CLIENT-DEFAULT', taxYear = 2025): TaxYearCollectionWorkspaceContext {
    return {
      clientId,
      taxYear,
      engagementId: `ENG-${taxYear}`,
      entityName: 'Taxpayer Engagement Workspace',
      returnType: 'Form 1040',
      entityClassification: 'Individual (Form 1040)',
      filingStatus: 'single',
      jurisdictions: ['Federal (IRS)', 'SC'],
      assignedPreparer: 'Sarah Jenkins, CPA',
      assignedReviewer: 'Desmond Hinds, CPA',
    };
  },
  getRequirements(clientId: string, taxYear: number): ChecklistRequirement[] {
    return inMemoryRequirements.get(`${clientId}_${taxYear}`) ?? [];
  },
  saveRequirements(clientId: string, taxYear: number, reqs: ChecklistRequirement[]) {
    inMemoryRequirements.set(`${clientId}_${taxYear}`, reqs);
  },
  updateRequirementStatus(
    clientId: string,
    taxYear: number,
    requirementId: string,
    status: CollectionDocumentStatus,
    _actor?: string,
    _note?: string,
  ) {
    const key = `${clientId}_${taxYear}`;
    const list = inMemoryRequirements.get(key) ?? [];
    const next = list.map((r) =>
      r.requirementId === requirementId ? { ...r, status, lastUpdated: new Date().toISOString() } : r,
    );
    inMemoryRequirements.set(key, next);
  },
  getUploadedDocuments(clientId: string, taxYear: number): StageTwoUploadedDocument[] {
    return inMemoryUploads.get(`${clientId}_${taxYear}`) ?? [];
  },
  getStagedSecurityDocuments(clientId: string, taxYear: number): StagedSecurityDocument[] {
    return StageTwoIntakeSecurityService.getStagedDocuments(clientId, taxYear);
  },
  getQuarantinedDocuments(clientId: string): StagedSecurityDocument[] {
    const out: StagedSecurityDocument[] = [];
    for (const year of [2026, 2025, 2024, 2023]) {
      out.push(
        ...StageTwoIntakeSecurityService.getStagedDocuments(clientId, year).filter(
          (d) => d.pipelineStage === 'QUARANTINED' || d.quarantineStatus === 'QUARANTINED',
        ),
      );
    }
    return out;
  },
  dispositionQuarantinedDocument(_inputOrId: string | Record<string, unknown>, _action?: string) {
    return { ok: true };
  },
  evaluateCollectionReadiness(clientId: string, taxYear: number): CollectionReadinessReport {
    const reqs = this.getRequirements(clientId, taxYear);
    const docs = this.getUploadedDocuments(clientId, taxYear);
    const requiredCount = reqs.filter((r) => String(r.status).toLowerCase() !== 'not applicable').length;
    const acceptedCount = docs.filter((d) => String(d.processingStatus).toLowerCase() === 'accepted').length;
    const receivedCount = docs.length;
    const missingCount = Math.max(0, requiredCount - receivedCount);
    const rejectedCount = docs.filter((d) => String(d.processingStatus).toLowerCase() === 'rejected').length;
    const underReviewCount = docs.filter((d) => String(d.processingStatus).toLowerCase() === 'under review').length;
    const score = requiredCount > 0 ? Math.min(100, Math.round((receivedCount / requiredCount) * 100)) : 0;
    return {
      requiredCount,
      receivedCount,
      readinessScore: score,
      missingCount,
      rejectedCount,
      underReviewCount,
      totalCount: reqs.length,
      acceptedCount,
      completionPercentage: score,
      isReadyForStageThree: requiredCount > 0 && missingCount === 0 && rejectedCount === 0,
      nextAction: {
        message:
          missingCount > 0
            ? `Upload ${missingCount} remaining required document(s) to prepare for tax review.`
            : 'All requested source records uploaded — ready for CPA review.',
      },
    };
  },
  async ingestDocumentUpload(
    inputOrClientId: DocumentUploadIngestInput | string,
    taxYearArg?: number,
    fileArg?: File,
    categoryArg?: string,
    requirementIdArg?: string,
  ): Promise<StageTwoUploadedDocument> {
    const isObj = typeof inputOrClientId === 'object';
    const clientId = isObj ? inputOrClientId.clientId : inputOrClientId;
    const taxYear = isObj ? inputOrClientId.taxYear : (taxYearArg ?? 2025);
    const fileName = isObj ? inputOrClientId.originalFileName : (fileArg?.name ?? 'document.pdf');
    const category = isObj ? inputOrClientId.claimedCategory : (categoryArg ?? 'OTHER');
    const requirementId = isObj ? inputOrClientId.associatedRequirementId : requirementIdArg;
    const sha = isObj
      ? (inputOrClientId.sha256Hash ?? inputOrClientId.stagedSecurityDoc?.sha256 ?? '0'.repeat(64))
      : '0'.repeat(64);
    const docId =
      (isObj ? inputOrClientId.stagedSecurityDoc?.documentId : undefined) ||
      `doc_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    const intelligenceRecord: DocumentIntelligenceRecord = {
      documentId: docId,
      aiDetectedCategory: category as TaxDocumentCategory,
      category: category as TaxDocumentCategory,
      classificationConfidence: 0.96,
      confidence: 0.96,
      ocrState: 'COMPLETED',
      ocrArtifact: { pageCount: 1 },
      duplicateDetection: { isDuplicate: false },
      versionIntelligence: { relationship: 'ORIGINAL', versionNumber: 1 },
      extractedFields: [],
      status: 'Under Review',
    };
    inMemoryIntelligence.set(docId, intelligenceRecord);

    const doc: StageTwoUploadedDocument = {
      documentId: docId,
      clientId,
      engagementId: isObj ? inputOrClientId.engagementId : undefined,
      taxYear,
      uploaderSource: isObj ? inputOrClientId.uploaderSource : 'CLIENT_PORTAL',
      uploadedBy: isObj ? inputOrClientId.uploadedBy : 'client',
      originalFileName: fileName,
      fileName,
      fileSizeBytes: isObj ? inputOrClientId.fileSizeBytes : (fileArg?.size ?? 0),
      mimeType: isObj ? inputOrClientId.mimeType : (fileArg?.type || 'application/pdf'),
      claimedCategory: category,
      category,
      associatedRequirementId: requirementId,
      requirementId,
      sha256Hash: sha,
      sha256: sha,
      uploadTimestamp: new Date().toISOString(),
      uploadedAt: new Date().toISOString(),
      processingStatus: 'Under Review',
      status: 'UPLOADED',
      isVerified: false,
      securityCheckStatus: 'CLEAN',
      notes: isObj ? inputOrClientId.notes : undefined,
      intelligenceRecord,
    };

    const key = `${clientId}_${taxYear}`;
    const existing = inMemoryUploads.get(key) ?? [];
    inMemoryUploads.set(key, [...existing, doc]);
    return doc;
  },
  getHumanReviewQueue(_clientId: string, _taxYear: number, _role?: string): HumanReviewQueueItem[] {
    return [];
  },
  getIntelligenceRecord(docId: string): DocumentIntelligenceRecord | undefined {
    return inMemoryIntelligence.get(docId);
  },
  executeHumanReviewAction(_action: {
    documentId: string;
    actor: string;
    actorRole: string;
    action: HumanReviewAction;
    justification: string;
    fieldCorrections?: Record<string, unknown>;
    reclassifiedCategory?: TaxDocumentCategory;
  }) {
    return { ok: true };
  },
};
