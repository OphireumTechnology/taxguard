import type { StagedSecurityDocument } from './stageTwoIntakeSecurityService';
import type { DocumentIntelligenceRecord, HumanReviewQueueItem } from './stageTwoDocumentIntelligenceService';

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
  | 'UNDER_REVIEW'
  | 'VERIFIED'
  | 'REJECTED'
  | 'WAIVED'
  | 'NOT_APPLICABLE';

export interface ChecklistRequirement {
  requirementId: string;
  clientId: string;
  taxYear: number;
  title: string;
  formNumber: string;
  category: string;
  priority: 'REQUIRED' | 'RECOMMENDED' | 'OPTIONAL' | string;
  status: CollectionDocumentStatus;
  description?: string;
  linkedDocumentIds?: string[];
  associatedDocumentId?: string;
  lastUpdated?: string;
  [key: string]: any;
}

export interface StageTwoUploadedDocument {
  documentId: string;
  clientId: string;
  engagementId?: string;
  taxYear: number;
  fileName?: string;
  originalFileName?: string;
  fileSizeBytes?: number;
  mimeType?: string;
  category?: string;
  claimedCategory?: string;
  associatedRequirementId?: string;
  status?: CollectionDocumentStatus;
  processingStatus?: string;
  isVerified?: boolean;
  securityCheckStatus?: string;
  sha256?: string;
  sha256Hash?: string;
  uploadedAt?: string;
  uploadTimestamp?: string;
  uploaderSource?: string;
  uploadedBy?: string;
  intelligenceRecord?: DocumentIntelligenceRecord;
  [key: string]: any;
}

export interface CollectionReadinessReport {
  clientId: string;
  taxYear: number;
  totalRequired: number;
  requiredCount: number;
  receivedCount: number;
  rejectedCount: number;
  missingCount: number;
  fulfilledCount: number;
  readinessScore: number;
  completionPercentage: number;
  isReadyForStageThree: boolean;
  readyForStageThree: boolean;
  blockers: string[];
  nextAction?: { message: string; supportingText?: string };
  [key: string]: any;
}

export interface TaxYearCollectionWorkspaceContext {
  clientId: string;
  taxYear: number;
  engagementId: string;
  entityName?: string;
  returnType?: string;
  requirements: ChecklistRequirement[];
  documents: StageTwoUploadedDocument[];
  readiness: CollectionReadinessReport;
  [key: string]: any;
}

export class StageTwoCollectionService {
  static inMemoryUploads: Map<string, StageTwoUploadedDocument[]> = new Map();
  private static inMemoryRequirements: Map<string, ChecklistRequirement[]> = new Map();
  private static inMemoryStaged: Map<string, StagedSecurityDocument[]> = new Map();
  private static inMemoryReviewQueue: Map<string, HumanReviewQueueItem[]> = new Map();
  private static inMemoryIntelligence: Map<string, DocumentIntelligenceRecord> = new Map();

  private static key(clientId: string, taxYear: number): string {
    return `${clientId}_${taxYear}`;
  }

  static getWorkspaceContext(clientId: string, taxYear: number): TaxYearCollectionWorkspaceContext {
    const requirements = this.getRequirements(clientId, taxYear);
    const documents = this.getUploadedDocuments(clientId, taxYear);
    const readiness = this.evaluateCollectionReadiness(clientId, taxYear);
    return {
      clientId,
      taxYear,
      engagementId: `eng_${clientId}_${taxYear}`,
      entityName: clientId || 'Client',
      returnType: '1040',
      requirements,
      documents,
      readiness,
    };
  }

  static getRequirements(clientId: string, taxYear: number): ChecklistRequirement[] {
    return this.inMemoryRequirements.get(this.key(clientId, taxYear)) ?? [];
  }

  static getChecklistRequirements(clientId: string, taxYear: number): ChecklistRequirement[] {
    return this.getRequirements(clientId, taxYear);
  }

  static saveRequirements(clientId: string, taxYear: number, reqs: ChecklistRequirement[]): void {
    this.inMemoryRequirements.set(this.key(clientId, taxYear), [...reqs]);
  }

  static updateRequirementStatus(
    clientId: string,
    taxYear: number,
    requirementId: string,
    status: CollectionDocumentStatus,
    _reasonOrActor?: string,
    _note?: string
  ): void {
    const reqs = this.getRequirements(clientId, taxYear);
    const target = reqs.find((r) => r.requirementId === requirementId);
    if (target) {
      target.status = status;
      target.lastUpdated = new Date().toISOString();
      this.saveRequirements(clientId, taxYear, reqs);
    }
  }

  static getUploadedDocuments(clientId: string, taxYear: number): StageTwoUploadedDocument[] {
    return this.inMemoryUploads.get(this.key(clientId, taxYear)) ?? [];
  }

  static getStagedSecurityDocuments(clientId: string, taxYear: number): StagedSecurityDocument[] {
    return this.inMemoryStaged.get(this.key(clientId, taxYear)) ?? [];
  }

  static getQuarantinedDocuments(clientId: string): StagedSecurityDocument[] {
    const out: StagedSecurityDocument[] = [];
    for (const [k, docs] of this.inMemoryStaged.entries()) {
      if (k.startsWith(`${clientId}_`)) {
        out.push(...docs.filter((d) => d.quarantined));
      }
    }
    return out;
  }

  static dispositionQuarantinedDocument(input: {
    documentId: string;
    actor: string;
    actorRole: string;
    disposition: 'CLEARED' | 'REJECTED' | 'DELETED_DISPOSED';
    reason: string;
  }): void {
    for (const [k, docs] of this.inMemoryStaged.entries()) {
      const idx = docs.findIndex((d) => d.documentId === input.documentId || d.id === input.documentId);
      if (idx >= 0) {
        if (input.disposition === 'DELETED_DISPOSED') {
          docs.splice(idx, 1);
        } else {
          docs[idx] = {
            ...docs[idx],
            quarantined: false,
            malwareStatus: input.disposition === 'CLEARED' ? 'CLEAN' : 'BLOCKED',
            pipelineStage: input.disposition,
          };
        }
        this.inMemoryStaged.set(k, docs);
      }
    }
  }

  static getHumanReviewQueue(clientId: string, taxYear: number, _role?: string): HumanReviewQueueItem[] {
    return this.inMemoryReviewQueue.get(this.key(clientId, taxYear)) ?? [];
  }

  static executeHumanReviewAction(input: {
    documentId: string;
    actor: string;
    actorRole: string;
    action: string;
    justification: string;
    fieldCorrections?: Record<string, any>;
    reclassifiedCategory?: string;
  }): void {
    for (const [k, items] of this.inMemoryReviewQueue.entries()) {
      const item = items.find((i) => i.documentId === input.documentId);
      if (item) {
        item.status = input.action === 'REJECT' ? 'REJECTED' : 'REVIEWED';
        this.inMemoryReviewQueue.set(k, items);
      }
    }
  }

  static getIntelligenceRecord(documentId: string): DocumentIntelligenceRecord | undefined {
    return this.inMemoryIntelligence.get(documentId);
  }

  static async ingestDocumentUpload(input: Record<string, any>): Promise<StageTwoUploadedDocument> {
    const clientId = String(input.clientId || '');
    const taxYear = Number(input.taxYear || 2025);
    const sha256Hash = String(input.sha256Hash || `sha_${Date.now()}`);
    const docId = `DOC-${Date.now()}`;
    const doc: StageTwoUploadedDocument = {
      documentId: docId,
      clientId,
      engagementId: String(input.engagementId || `eng_${clientId}_${taxYear}`),
      taxYear,
      uploaderSource: String(input.uploaderSource || 'client_portal'),
      uploadedBy: String(input.uploadedBy || 'Client'),
      fileName: String(input.originalFileName || input.fileName || 'document'),
      originalFileName: String(input.originalFileName || input.fileName || 'document'),
      fileSizeBytes: Number(input.fileSizeBytes || 0),
      mimeType: String(input.mimeType || 'application/pdf'),
      category: String(input.claimedCategory || 'Other'),
      claimedCategory: String(input.claimedCategory || 'Other'),
      associatedRequirementId: input.associatedRequirementId,
      status: 'Received',
      processingStatus: 'Received',
      isVerified: false,
      securityCheckStatus: 'Passed',
      sha256: sha256Hash,
      sha256Hash,
      uploadedAt: new Date().toISOString(),
      uploadTimestamp: new Date().toISOString(),
    };
    const key = this.key(clientId, taxYear);
    const existing = this.inMemoryUploads.get(key) ?? [];
    this.inMemoryUploads.set(key, [doc, ...existing]);
    return doc;
  }

  static evaluateCollectionReadiness(clientId: string, taxYear: number): CollectionReadinessReport {
    const reqs = this.getRequirements(clientId, taxYear);
    const totalRequired = reqs.length;
    const receivedCount = reqs.filter((r) =>
      ['Accepted', 'Received', 'Under Review', 'VERIFIED', 'UPLOADED', 'UNDER_REVIEW'].includes(r.status)
    ).length;
    const rejectedCount = reqs.filter((r) => ['Rejected', 'REJECTED'].includes(r.status)).length;
    const missingCount = Math.max(0, totalRequired - receivedCount);
    const score = totalRequired > 0 ? Math.round((receivedCount / totalRequired) * 100) : 0;
    const ready = totalRequired > 0 && missingCount === 0 && rejectedCount === 0;
    return {
      clientId,
      taxYear,
      totalRequired,
      requiredCount: totalRequired,
      receivedCount,
      rejectedCount,
      missingCount,
      fulfilledCount: receivedCount,
      readinessScore: score,
      completionPercentage: score,
      isReadyForStageThree: ready,
      readyForStageThree: ready,
      blockers: [],
    };
  }
}
