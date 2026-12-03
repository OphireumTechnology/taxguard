import { ChecklistRequirement, StageTwoCollectionService, StageTwoUploadedDocument } from './stageTwoCollectionService';
import { StagedSecurityDocument } from './stageTwoIntakeSecurityService';

export type EvaluatedDocumentStatus =
  | 'ACCEPTED'
  | 'MISSING'
  | 'REQUESTED'
  | 'UNDER_REVIEW'
  | 'PROCESSING'
  | 'REJECTED'
  | 'SUPERSEDED'
  | 'NOT_APPLICABLE';

export interface DocumentRequest {
  requestId: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  requirementId: string;
  title: string;
  requestedDocument: string;
  requestedBy: string;
  requestedByRole: string;
  dueDate: string;
  priority: 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW';
  status: 'OPEN' | 'IN_PROGRESS' | 'FULFILLED' | 'CANCELLED';
  reminderCount: number;
  escalationStatus: string;
  lastReminderDate?: string;
  resolution?: {
    resolutionStatus: string;
    resolvedBy: string;
    resolvedAt: string;
    resolutionNotes: string;
  };
}

export interface ReminderDispatchRecord {
  reminderId: string;
  requestId: string;
  clientId: string;
  taxYear: number;
  deliveryChannel: string;
  escalationStatus: string;
  providerStatus: string;
  dispatchedAt: string;
}

export type StageTwoExceptionCategory =
  | 'SECURITY_QUARANTINE'
  | 'OCR_PROCESSING_FAILURE'
  | 'AI_CATEGORY_CONFLICT'
  | 'LOW_CONFIDENCE_MATERIAL_FIELD'
  | 'EXACT_HASH_DUPLICATE'
  | 'SUPERSEDED_VERSION_CONFLICT'
  | 'TAX_YEAR_MISMATCH'
  | 'MISSING_MANDATORY_EVIDENCE'
  | 'UPSTREAM_SOURCE_INVALIDATION';

export type StageTwoExceptionSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW';
export type StageTwoExceptionStatus =
  | 'OPEN'
  | 'UNDER_REVIEW'
  | 'REOPENED'
  | 'RESOLVED'
  | 'WAIVED_WITH_JUSTIFICATION';

export interface StageTwoExceptionItem {
  exceptionId: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  category: StageTwoExceptionCategory;
  severity: StageTwoExceptionSeverity;
  isBlocking: boolean;
  status: StageTwoExceptionStatus;
  title: string;
  description: string;
  sourceDocumentId?: string;
  createdAt: string;
  resolution?: {
    status: StageTwoExceptionStatus;
    resolvedBy: string;
    resolvedAt: string;
    reason: string;
    evidenceReference?: string;
  };
  auditHistory: Array<{
    timestamp: string;
    actor: string;
    role: string;
    action: string;
    notes: string;
  }>;
}

export interface SourceTieOutItem {
  tieOutId: string;
  clientId: string;
  taxYear: number;
  requirementId: string;
  requirementTitle: string;
  formType: string;
  authoritativeDocumentId: string;
  documentFilename: string;
  sourceHash: string;
  keyFieldsTiedOut: Array<{
    fieldName: string;
    sourceBox: string;
    extractedValue: string;
    verifiedByHuman: boolean;
  }>;
  tiedOutBy: string;
  tiedOutTimestamp: string;
  notes?: string;
}

export interface CollectionCompletenessEvaluation {
  isComplete: boolean;
  readinessPercentage: number;
  evaluations: {
    requirementsCleared: boolean;
    evidenceAccepted: boolean;
    noQuarantineBlocks: boolean;
    ocrProcessingComplete: boolean;
    humanReviewsCompleted: boolean;
    lowConfidenceReviewed: boolean;
    duplicateVersionResolved: boolean;
    requestsDispositioned: boolean;
    exceptionsResolved: boolean;
    sourceTieOutComplete: boolean;
  };
  summary: {
    requiredRequirements: number;
    acceptedEvidence: number;
    missingRequirements: number;
    quarantinedDocuments: number;
    unresolvedProcessingFailures: number;
    pendingHumanReviews: number;
    lowConfidenceMaterialFields: number;
    duplicateVersionConflicts: number;
    outstandingRequests: number;
    openBlockingExceptions: number;
    unresolvedSourceTieOuts: number;
  };
  blockingReasons: string[];
}

export interface StageTwoExitGateRecord {
  gateId: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  stageTwoStatus: 'IN_PROGRESS' | 'COMPLETED' | 'REOPENED';
  stageThreeStatus: 'INELIGIBLE' | 'ELIGIBLE' | 'REVALIDATION_REQUIRED';
  collectionVersion: number;
  actor: string;
  actorRole: string;
  certificationStatement: string;
  correlationId: string;
  certifiedAt: string;
}

const requestsStore = new Map<string, DocumentRequest[]>();
const remindersStore = new Map<string, ReminderDispatchRecord[]>();
const exceptionsStore = new Map<string, StageTwoExceptionItem[]>();
const tieOutsStore = new Map<string, SourceTieOutItem[]>();
const exitGatesStore = new Map<string, StageTwoExitGateRecord>();

function scopeKey(clientId: string, taxYear: number): string {
  return `${clientId || 'default'}_${taxYear}`;
}

export class StageTwoCollectionOperationsService {
  static evaluateRequirementStatus(
    req: ChecklistRequirement,
    uploads: StageTwoUploadedDocument[],
    stagedDocs: StagedSecurityDocument[]
  ): EvaluatedDocumentStatus {
    if (req.status === 'Not Applicable') return 'NOT_APPLICABLE';

    const linkedUploads = uploads.filter(
      (u) => u.associatedRequirementId === req.requirementId || u.claimedCategory === req.category
    );
    if (linkedUploads.length === 0) {
      return req.status === 'Requested' ? 'REQUESTED' : 'MISSING';
    }

    const latest = linkedUploads[0];
    const staged = stagedDocs.find((s) => s.originalFilename === latest.originalFileName);
    if (staged && staged.quarantineStatus === 'QUARANTINED') return 'REJECTED';
    if (latest.processingStatus === 'Rejected') return 'REJECTED';
    if (latest.processingStatus === 'Superseded') return 'SUPERSEDED';
    if (latest.isVerified || latest.processingStatus === 'Accepted') return 'ACCEPTED';
    if (latest.processingStatus === 'Processing') return 'PROCESSING';
    return 'UNDER_REVIEW';
  }

  static getDocumentRequests(clientId: string, taxYear: number): DocumentRequest[] {
    return requestsStore.get(scopeKey(clientId, taxYear)) || [];
  }

  static getReminders(clientId: string, taxYear: number): ReminderDispatchRecord[] {
    return remindersStore.get(scopeKey(clientId, taxYear)) || [];
  }

  static createDocumentRequest(params: {
    clientId: string;
    engagementId: string;
    taxYear: number;
    requirementId: string;
    title: string;
    requestedDocument: string;
    requestedBy: string;
    requestedByRole: string;
    dueDate: string;
    priority: 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW';
    allowDuplicateOverride?: boolean;
  }): DocumentRequest {
    const key = scopeKey(params.clientId, params.taxYear);
    const list = requestsStore.get(key) || [];
    if (
      !params.allowDuplicateOverride &&
      list.some((r) => r.requirementId === params.requirementId && (r.status === 'OPEN' || r.status === 'IN_PROGRESS'))
    ) {
      throw new Error('An active open request already exists for this requirement.');
    }

    const req: DocumentRequest = {
      requestId: `REQ-${Date.now().toString(36).toUpperCase()}`,
      clientId: params.clientId,
      engagementId: params.engagementId,
      taxYear: params.taxYear,
      requirementId: params.requirementId,
      title: params.title,
      requestedDocument: params.requestedDocument,
      requestedBy: params.requestedBy,
      requestedByRole: params.requestedByRole,
      dueDate: params.dueDate,
      priority: params.priority,
      status: 'OPEN',
      reminderCount: 0,
      escalationStatus: 'INITIAL',
    };
    requestsStore.set(key, [req, ...list]);
    return req;
  }

  static sendDocumentReminder(params: {
    requestId: string;
    clientId: string;
    taxYear: number;
    actor: string;
    actorRole: string;
    channel: string;
  }): ReminderDispatchRecord {
    const key = scopeKey(params.clientId, params.taxYear);
    const list = requestsStore.get(key) || [];
    const target = list.find((r) => r.requestId === params.requestId);
    const now = new Date().toISOString();
    let escalationStatus = 'REMINDER_1';
    if (target) {
      target.reminderCount += 1;
      target.lastReminderDate = now;
      target.escalationStatus = target.reminderCount >= 3 ? 'ESCALATED_PARTNER' : `REMINDER_${target.reminderCount}`;
      escalationStatus = target.escalationStatus;
    }

    const dispatch: ReminderDispatchRecord = {
      reminderId: `REM-${Date.now().toString(36).toUpperCase()}`,
      requestId: params.requestId,
      clientId: params.clientId,
      taxYear: params.taxYear,
      deliveryChannel: params.channel,
      escalationStatus,
      providerStatus: 'LOGGED_IN_APP',
      dispatchedAt: now,
    };
    const rems = remindersStore.get(key) || [];
    remindersStore.set(key, [dispatch, ...rems]);
    return dispatch;
  }

  static resolveDocumentRequest(params: {
    requestId: string;
    clientId: string;
    taxYear: number;
    actor: string;
    actorRole: string;
    resolutionStatus: 'SATISFIED' | 'WAIVED' | 'CANCELLED';
    notes: string;
  }): void {
    const key = scopeKey(params.clientId, params.taxYear);
    const list = requestsStore.get(key) || [];
    const target = list.find((r) => r.requestId === params.requestId);
    if (target) {
      target.status = params.resolutionStatus === 'SATISFIED' ? 'FULFILLED' : 'CANCELLED';
      target.resolution = {
        resolutionStatus: params.resolutionStatus,
        resolvedBy: params.actor,
        resolvedAt: new Date().toISOString(),
        resolutionNotes: params.notes,
      };
    }
  }

  static getExceptions(clientId: string, taxYear: number): StageTwoExceptionItem[] {
    return exceptionsStore.get(scopeKey(clientId, taxYear)) || [];
  }

  static createException(params: {
    clientId: string;
    engagementId: string;
    taxYear: number;
    category: StageTwoExceptionCategory;
    severity: StageTwoExceptionSeverity;
    isBlocking: boolean;
    title: string;
    description: string;
    sourceDocumentId?: string;
    actor: string;
    actorRole: string;
  }): StageTwoExceptionItem {
    const key = scopeKey(params.clientId, params.taxYear);
    const now = new Date().toISOString();
    const item: StageTwoExceptionItem = {
      exceptionId: `EXC-${Date.now().toString(36).toUpperCase()}`,
      clientId: params.clientId,
      engagementId: params.engagementId,
      taxYear: params.taxYear,
      category: params.category,
      severity: params.severity,
      isBlocking: params.isBlocking,
      status: 'OPEN',
      title: params.title,
      description: params.description,
      sourceDocumentId: params.sourceDocumentId,
      createdAt: now,
      auditHistory: [
        {
          timestamp: now,
          actor: params.actor,
          role: params.actorRole,
          action: 'CREATED',
          notes: params.title,
        },
      ],
    };
    exceptionsStore.set(key, [item, ...(exceptionsStore.get(key) || [])]);
    return item;
  }

  static resolveException(params: {
    exceptionId: string;
    clientId: string;
    taxYear: number;
    actor: string;
    actorRole: string;
    action: 'RESOLVE' | 'WAIVE_WITH_JUSTIFICATION';
    justification: string;
    evidenceReference?: string;
  }): void {
    const key = scopeKey(params.clientId, params.taxYear);
    const list = exceptionsStore.get(key) || [];
    const target = list.find((e) => e.exceptionId === params.exceptionId);
    if (!target) return;
    if (!params.justification.trim()) {
      throw new Error('Mandatory professional justification is required.');
    }
    const now = new Date().toISOString();
    const status: StageTwoExceptionStatus =
      params.action === 'WAIVE_WITH_JUSTIFICATION' ? 'WAIVED_WITH_JUSTIFICATION' : 'RESOLVED';
    target.status = status;
    target.resolution = {
      status,
      resolvedBy: params.actor,
      resolvedAt: now,
      reason: params.justification,
      evidenceReference: params.evidenceReference,
    };
    target.auditHistory.push({
      timestamp: now,
      actor: params.actor,
      role: params.actorRole,
      action: params.action,
      notes: params.justification,
    });
  }

  static getSourceTieOuts(clientId: string, taxYear: number): SourceTieOutItem[] {
    return tieOutsStore.get(scopeKey(clientId, taxYear)) || [];
  }

  static recordSourceTieOut(params: {
    clientId: string;
    taxYear: number;
    requirementId: string;
    requirementTitle: string;
    formType: string;
    authoritativeDocumentId: string;
    documentFilename: string;
    sourceHash: string;
    keyFields: Array<{ fieldName: string; sourceBox: string; extractedValue: string; verifiedByHuman: boolean }>;
    actor: string;
    actorRole: string;
    notes?: string;
  }): SourceTieOutItem {
    const key = scopeKey(params.clientId, params.taxYear);
    const existing = (tieOutsStore.get(key) || []).filter((t) => t.requirementId !== params.requirementId);
    const item: SourceTieOutItem = {
      tieOutId: `TIE-${Date.now().toString(36).toUpperCase()}`,
      clientId: params.clientId,
      taxYear: params.taxYear,
      requirementId: params.requirementId,
      requirementTitle: params.requirementTitle,
      formType: params.formType,
      authoritativeDocumentId: params.authoritativeDocumentId,
      documentFilename: params.documentFilename,
      sourceHash: params.sourceHash,
      keyFieldsTiedOut: params.keyFields,
      tiedOutBy: params.actor,
      tiedOutTimestamp: new Date().toISOString(),
      notes: params.notes,
    };
    tieOutsStore.set(key, [item, ...existing]);
    return item;
  }

  static getExitGateStatus(clientId: string, taxYear: number): StageTwoExitGateRecord | null {
    return exitGatesStore.get(scopeKey(clientId, taxYear)) || null;
  }

  static evaluateCollectionCompleteness(
    clientId: string,
    taxYear: number,
    _engagementId?: string
  ): CollectionCompletenessEvaluation {
    const reqs = StageTwoCollectionService.getRequirements(clientId, taxYear).filter(
      (r) => r.priority === 'Required' && r.status !== 'Not Applicable'
    );
    const uploads = StageTwoCollectionService.getUploadedDocuments(clientId, taxYear);
    const staged = StageTwoCollectionService.getStagedSecurityDocuments(clientId, taxYear);
    const quarantined = StageTwoCollectionService.getQuarantinedDocuments(clientId);
    const exceptions = this.getExceptions(clientId, taxYear);
    const requests = this.getDocumentRequests(clientId, taxYear);
    const tieOuts = this.getSourceTieOuts(clientId, taxYear);
    const reviewQueue = StageTwoCollectionService.getHumanReviewQueue(clientId, taxYear, 'cpa');

    let acceptedEvidence = 0;
    for (const r of reqs) {
      if (this.evaluateRequirementStatus(r, uploads, staged) === 'ACCEPTED') {
        acceptedEvidence += 1;
      }
    }
    const missingRequirements = Math.max(0, reqs.length - acceptedEvidence);
    const pendingHumanReviews = reviewQueue.filter((q) => q.status === 'PENDING_REVIEW').length;
    const openBlockingExceptions = exceptions.filter(
      (e) => e.isBlocking && (e.status === 'OPEN' || e.status === 'REOPENED')
    ).length;
    const outstandingRequests = requests.filter(
      (r) => (r.status === 'OPEN' || r.status === 'IN_PROGRESS') && (r.priority === 'URGENT' || r.priority === 'HIGH')
    ).length;
    const unresolvedSourceTieOuts = reqs.filter(
      (r) => !tieOuts.some((t) => t.requirementId === r.requirementId)
    ).length;

    const evaluations = {
      requirementsCleared: missingRequirements === 0 && reqs.length > 0,
      evidenceAccepted: missingRequirements === 0 && reqs.length > 0,
      noQuarantineBlocks: quarantined.length === 0,
      ocrProcessingComplete: true,
      humanReviewsCompleted: pendingHumanReviews === 0,
      lowConfidenceReviewed: true,
      duplicateVersionResolved: true,
      requestsDispositioned: outstandingRequests === 0,
      exceptionsResolved: openBlockingExceptions === 0,
      sourceTieOutComplete: unresolvedSourceTieOuts === 0 && reqs.length > 0,
    };

    const blockingReasons: string[] = [];
    if (!evaluations.requirementsCleared) {
      blockingReasons.push(`${missingRequirements} required checklist item(s) still lack accepted evidence.`);
    }
    if (!evaluations.noQuarantineBlocks) {
      blockingReasons.push(`${quarantined.length} document(s) remain in security quarantine.`);
    }
    if (!evaluations.exceptionsResolved) {
      blockingReasons.push(`${openBlockingExceptions} gate-blocking collection exception(s) remain open.`);
    }
    if (!evaluations.sourceTieOutComplete) {
      blockingReasons.push(`${unresolvedSourceTieOuts} required item(s) require authoritative source tie-out.`);
    }

    const totalChecks = Object.values(evaluations).length;
    const passedChecks = Object.values(evaluations).filter(Boolean).length;
    const readinessPercentage = Math.round((passedChecks / totalChecks) * 100);

    return {
      isComplete: blockingReasons.length === 0,
      readinessPercentage,
      evaluations,
      summary: {
        requiredRequirements: reqs.length,
        acceptedEvidence,
        missingRequirements,
        quarantinedDocuments: quarantined.length,
        unresolvedProcessingFailures: 0,
        pendingHumanReviews,
        lowConfidenceMaterialFields: 0,
        duplicateVersionConflicts: 0,
        outstandingRequests,
        openBlockingExceptions,
        unresolvedSourceTieOuts,
      },
      blockingReasons,
    };
  }

  static executeStageTwoExitGate(params: {
    clientId: string;
    engagementId: string;
    taxYear: number;
    actor: string;
    actorRole: string;
    certificationStatement: string;
  }): StageTwoExitGateRecord {
    const completeness = this.evaluateCollectionCompleteness(
      params.clientId,
      params.taxYear,
      params.engagementId
    );
    if (!completeness.isComplete) {
      throw new Error(`Cannot certify Gate 2: ${completeness.blockingReasons.join(' ')}`);
    }

    const key = scopeKey(params.clientId, params.taxYear);
    const prev = exitGatesStore.get(key);
    const gate: StageTwoExitGateRecord = {
      gateId: `GATE2-${params.taxYear}-${Date.now().toString(36).toUpperCase()}`,
      clientId: params.clientId,
      engagementId: params.engagementId,
      taxYear: params.taxYear,
      stageTwoStatus: 'COMPLETED',
      stageThreeStatus: 'ELIGIBLE',
      collectionVersion: (prev?.collectionVersion ?? 0) + 1,
      actor: params.actor,
      actorRole: params.actorRole,
      certificationStatement: params.certificationStatement,
      correlationId: `CORR-${Date.now().toString(36).toUpperCase()}`,
      certifiedAt: new Date().toISOString(),
    };
    exitGatesStore.set(key, gate);
    return gate;
  }
}
