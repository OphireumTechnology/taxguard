import {
  StageTwoIntakeSecurityService,
  StagedSecurityDocument,
} from './stageTwoIntakeSecurityService';
import {
  DocumentIntelligenceRecord,
  HumanReviewAction,
  HumanReviewQueueItem,
  TaxDocumentCategory,
} from './stageTwoDocumentIntelligenceService';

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
  | 'Not Applicable';

export interface ChecklistRequirement {
  requirementId: string;
  clientId: string;
  taxYear: number;
  title: string;
  formNumber: string;
  category: string;
  jurisdiction: string;
  description: string;
  priority: 'Required' | 'Optional';
  status: CollectionDocumentStatus;
  statutoryBasis?: string;
  associatedDocumentId?: string;
  notes?: string;
  lastUpdated?: string;
}

export interface StageTwoUploadedDocument {
  documentId: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  uploaderSource?: string;
  uploadedBy: string;
  originalFileName: string;
  fileSizeBytes: number;
  mimeType: string;
  claimedCategory: string;
  associatedRequirementId?: string;
  sha256Hash: string;
  uploadTimestamp: string;
  processingStatus: 'Received' | 'Processing' | 'Under Review' | 'Accepted' | 'Rejected' | 'Superseded';
  isVerified: boolean;
  securityCheckStatus: 'CLEAN' | 'QUARANTINED' | 'PENDING' | string;
  notes?: string;
  detectedType?: string;
  detectedTaxYear?: number;
  detectedEmployer?: string;
  intelligenceRecord?: DocumentIntelligenceRecord;
}

export interface TaxYearCollectionWorkspaceContext {
  clientId: string;
  engagementId: string;
  taxYear: number;
  entityName: string;
  returnType: string;
  filingStatus: string;
  jurisdictions: string[];
  assignedPreparer: string;
  assignedReviewer: string;
}

export interface CollectionReadinessReport {
  clientId: string;
  taxYear: number;
  requiredCount: number;
  receivedCount: number;
  acceptedCount: number;
  missingCount: number;
  rejectedCount: number;
  underReviewCount: number;
  readinessScore: number;
  isReadyForStageThree: boolean;
  nextAction?: {
    message: string;
    supportingText: string;
  };
}

const requirementsStore = new Map<string, ChecklistRequirement[]>();
const stagedStore = new Map<string, StagedSecurityDocument[]>();
const intelligenceStore = new Map<string, DocumentIntelligenceRecord>();
const reviewQueueStore = new Map<string, HumanReviewQueueItem[]>();

function scopeKey(clientId: string, taxYear: number): string {
  return `${clientId || 'default'}_${taxYear}`;
}

function buildDefaultRequirements(clientId: string, taxYear: number): ChecklistRequirement[] {
  const now = new Date().toISOString();
  return [
    {
      requirementId: `REQ-${taxYear}-W2`,
      clientId,
      taxYear,
      title: `Form W-2 Wage & Tax Statement (${taxYear})`,
      formNumber: 'Form W-2',
      category: 'Federal Documents',
      jurisdiction: 'IRS Federal',
      description: 'Official employer wage and tax withholding statement.',
      priority: 'Required',
      status: 'Required',
      statutoryBasis: 'IRC § 6051',
      lastUpdated: now,
    },
    {
      requirementId: `REQ-${taxYear}-PRIOR`,
      clientId,
      taxYear,
      title: `Prior-Year Federal & State Tax Return (${taxYear - 1})`,
      formNumber: 'Form 1040 / 1120-S',
      category: 'Prior-Year Tax Records',
      jurisdiction: 'Federal & State',
      description: 'Complete copy of prior-year filed tax return for carryovers.',
      priority: 'Required',
      status: 'Required',
      statutoryBasis: 'Circular 230 § 10.22',
      lastUpdated: now,
    },
    {
      requirementId: `REQ-${taxYear}-BANK`,
      clientId,
      taxYear,
      title: `Year-End Bank & Accounting Statements (${taxYear})`,
      formNumber: 'Bank Statement',
      category: 'Business / Accounting Records',
      jurisdiction: 'Federal (IRS)',
      description: 'Reconciled year-end bank statements and trial balance summary.',
      priority: 'Required',
      status: 'Required',
      statutoryBasis: 'IRC § 6001 Recordkeeping',
      lastUpdated: now,
    },
  ];
}

export class StageTwoCollectionService {
  static inMemoryUploads = new Map<string, StageTwoUploadedDocument[]>();

  static getWorkspaceContext(clientId: string | undefined, taxYear: number): TaxYearCollectionWorkspaceContext {
    const cid = clientId || 'cli_default';
    return {
      clientId: cid,
      engagementId: `ENG-${cid.toUpperCase()}-${taxYear}`,
      taxYear,
      entityName: cid === 'cli_perotti' ? 'Perotti Consulting Services, LLC' : `Taxpayer (${cid})`,
      returnType: 'Form 1040 / Business Schedule',
      filingStatus: 'Single',
      jurisdictions: ['Federal', 'SC'],
      assignedPreparer: 'Marcus Vance, EA',
      assignedReviewer: 'Sarah Jenkins, CPA',
    };
  }

  static getRequirements(clientId: string, taxYear: number): ChecklistRequirement[] {
    const key = scopeKey(clientId, taxYear);
    if (!requirementsStore.has(key)) {
      requirementsStore.set(key, buildDefaultRequirements(clientId, taxYear));
    }
    return requirementsStore.get(key)!;
  }

  static saveRequirements(clientId: string, taxYear: number, reqs: ChecklistRequirement[]): void {
    requirementsStore.set(scopeKey(clientId, taxYear), reqs);
  }

  static getUploadedDocuments(clientId: string, taxYear: number): StageTwoUploadedDocument[] {
    const key = scopeKey(clientId, taxYear);
    return StageTwoCollectionService.inMemoryUploads.get(key) || [];
  }

  static getStagedSecurityDocuments(clientId: string, taxYear: number): StagedSecurityDocument[] {
    return stagedStore.get(scopeKey(clientId, taxYear)) || [];
  }

  static getQuarantinedDocuments(clientId: string): StagedSecurityDocument[] {
    const results: StagedSecurityDocument[] = [];
    stagedStore.forEach((docs, key) => {
      if (key.startsWith(`${clientId || 'default'}_`)) {
        docs.forEach((doc) => {
          if (doc.quarantineStatus === 'QUARANTINED') results.push(doc);
        });
      }
    });
    return results;
  }

  static dispositionQuarantinedDocument(params: {
    documentId: string;
    actor: string;
    actorRole: 'admin' | 'cpa' | 'compliance';
    disposition: 'CLEARED' | 'REJECTED' | 'DELETED_DISPOSED';
    reason: string;
  }): void {
    stagedStore.forEach((docs) => {
      const target = docs.find((d) => d.documentId === params.documentId);
      if (target) {
        target.quarantineStatus = params.disposition;
        target.quarantineReason = `${target.quarantineReason || ''} [${params.disposition} by ${params.actor}: ${params.reason}]`;
        if (params.disposition === 'CLEARED') {
          target.pipelineStage = 'READY_FOR_OCR';
          target.isReadyForOcr = true;
        }
      }
    });
  }

  static getIntelligenceRecord(documentId: string): DocumentIntelligenceRecord | undefined {
    return intelligenceStore.get(documentId);
  }

  static getHumanReviewQueue(clientId: string, taxYear: number, _role: string): HumanReviewQueueItem[] {
    return reviewQueueStore.get(scopeKey(clientId, taxYear)) || [];
  }

  static executeHumanReviewAction(params: {
    documentId: string;
    actor: string;
    actorRole: string;
    action: HumanReviewAction;
    justification: string;
    fieldCorrections?: Record<string, unknown>;
    reclassifiedCategory?: TaxDocumentCategory;
  }): void {
    reviewQueueStore.forEach((items) => {
      const item = items.find((i) => i.documentId === params.documentId);
      if (item) {
        item.status = params.action === 'ESCALATE' ? 'ESCALATED' : params.action === 'REJECT' ? 'REJECTED' : 'REVIEWED';
        item.reviewedBy = params.actor;
        item.reviewedAt = new Date().toISOString();
        item.justification = params.justification;
        if (params.action === 'RECLASSIFY' && params.reclassifiedCategory) {
          item.aiDetectedCategory = params.reclassifiedCategory;
        }
      }
    });
  }

  static updateRequirementStatus(
    clientId: string,
    taxYear: number,
    requirementId: string,
    newStatus: CollectionDocumentStatus,
    _actorRole: string,
    notes?: string
  ): void {
    const reqs = this.getRequirements(clientId, taxYear);
    const updated = reqs.map((r) =>
      r.requirementId === requirementId
        ? { ...r, status: newStatus, notes: notes ?? r.notes, lastUpdated: new Date().toISOString() }
        : r
    );
    requirementsStore.set(scopeKey(clientId, taxYear), updated);
  }

  static async ingestDocumentUpload(params: {
    clientId: string;
    engagementId: string;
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
  }): Promise<StageTwoUploadedDocument> {
    const source = params.uploaderSource || 'client_portal';
    const bytes =
      params.fileBytes ||
      (params.file ? new Uint8Array(await params.file.arrayBuffer()) : new Uint8Array([0x25, 0x50, 0x44, 0x46]));

    const staged =
      params.stagedSecurityDoc ||
      (await StageTwoIntakeSecurityService.executeIntakeSecurityPipeline({
        clientId: params.clientId,
        engagementId: params.engagementId,
        taxYear: params.taxYear,
        uploader: params.uploadedBy,
        uploaderSource: source,
        originalFilename: params.originalFileName,
        fileBytes: bytes,
        claimedMimeType: params.mimeType,
        claimedCategory: params.claimedCategory,
        notes: params.notes,
      }));

    const key = scopeKey(params.clientId, params.taxYear);
    const currentStaged = stagedStore.get(key) || [];
    stagedStore.set(key, [staged, ...currentStaged]);

    const sha256 = params.sha256Hash || staged.integrityRecord.originalHash;
    const documentId = `DOC-${params.taxYear}-${Date.now().toString(36).toUpperCase()}`;
    const now = new Date().toISOString();

    const intel: DocumentIntelligenceRecord = {
      documentId,
      ocrState: staged.isReadyForOcr ? 'COMPLETED' : 'PENDING_OCR',
      ocrArtifact: {
        pageCount: 1,
        engine: 'TaxGuard OCR-Pipeline',
        completedAt: now,
      },
      aiDetectedCategory: params.claimedCategory || 'Tax Return & Supporting Schedule',
      classificationConfidence: 0.94,
      classificationConflict: false,
      humanReviewRequired: false,
      duplicateDetection: {
        isDuplicate: false,
        duplicateType: 'NONE',
      },
      versionIntelligence: {
        versionNumber: 1,
        relationship: 'ORIGINAL',
        requiresDownstreamRevalidation: false,
      },
      extractedData: {
        documentType: params.claimedCategory || 'Tax Return & Supporting Schedule',
      },
    };
    intelligenceStore.set(documentId, intel);

    const doc: StageTwoUploadedDocument = {
      documentId,
      clientId: params.clientId,
      engagementId: params.engagementId,
      taxYear: params.taxYear,
      uploaderSource: source,
      uploadedBy: params.uploadedBy,
      originalFileName: params.originalFileName,
      fileSizeBytes: params.fileSizeBytes,
      mimeType: params.mimeType,
      claimedCategory: params.claimedCategory,
      associatedRequirementId: params.associatedRequirementId,
      sha256Hash: sha256,
      uploadTimestamp: now,
      processingStatus: 'Under Review',
      isVerified: false,
      securityCheckStatus: staged.quarantineStatus === 'QUARANTINED' ? 'QUARANTINED' : 'CLEAN',
      notes: params.notes,
      detectedType: params.claimedCategory,
      detectedTaxYear: params.taxYear,
      intelligenceRecord: intel,
    };

    const existing = StageTwoCollectionService.inMemoryUploads.get(key) || [];
    StageTwoCollectionService.inMemoryUploads.set(key, [doc, ...existing]);

    if (params.associatedRequirementId) {
      this.updateRequirementStatus(
        params.clientId,
        params.taxYear,
        params.associatedRequirementId,
        'Under Review',
        'client_portal',
        `Linked uploaded document ${documentId}`
      );
    }

    return doc;
  }

  static evaluateCollectionReadiness(clientId: string, taxYear: number): CollectionReadinessReport {
    const reqs = this.getRequirements(clientId, taxYear);
    const uploads = this.getUploadedDocuments(clientId, taxYear);
    const required = reqs.filter((r) => r.priority === 'Required' && r.status !== 'Not Applicable');
    const acceptedCount = required.filter((r) => r.status === 'Accepted').length;
    const underReviewCount = required.filter(
      (r) => r.status === 'Under Review' || r.status === 'Received' || r.status === 'Processing'
    ).length;
    const rejectedCount = required.filter((r) => r.status === 'Rejected').length;
    const receivedCount = required.filter((r) =>
      ['Accepted', 'Under Review', 'Received', 'Processing'].includes(r.status)
    ).length;
    const missingCount = Math.max(0, required.length - receivedCount);
    const readinessScore =
      required.length === 0 ? 100 : Math.round((receivedCount / required.length) * 100);

    const isReadyForStageThree =
      required.length > 0 && acceptedCount === required.length && rejectedCount === 0 && uploads.length > 0;

    return {
      clientId,
      taxYear,
      requiredCount: required.length,
      receivedCount,
      acceptedCount,
      missingCount,
      rejectedCount,
      underReviewCount,
      readinessScore,
      isReadyForStageThree,
      nextAction: isReadyForStageThree
        ? {
            message: 'All required tax documentation has been verified and accepted.',
            supportingText: 'All required tax records have been verified. Your return is ready for Stage 03 validation.',
          }
        : rejectedCount > 0
        ? {
            message: 'One or more documents could not be accepted.',
            supportingText: 'Please review the rejection reason and upload an updated document.',
          }
        : missingCount === 0
        ? {
            message: "We've received everything currently requested. DESTRIA TAX SERVICES, LLC is reviewing your documents.",
            supportingText: 'DESTRIA TAX SERVICES, LLC is reviewing your documents. No additional documents are required right now.',
          }
        : undefined,
    };
  }
}
