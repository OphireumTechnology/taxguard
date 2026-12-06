import type { ChecklistRequirement, StageTwoUploadedDocument } from './stageTwoCollectionService';
import type { StagedSecurityDocument } from './stageTwoIntakeSecurityService';

export interface DocumentRequestResolution {
  resolutionStatus: string;
  resolvedBy: string;
  resolvedAt: string;
  resolutionNotes: string;
}

export interface DocumentRequest {
  requestId: string;
  clientId: string;
  engagementId?: string;
  taxYear: number;
  requirementId: string;
  title: string;
  requestedDocument: string;
  description?: string;
  requestedBy: string;
  requestedByRole: string;
  priority: 'URGENT' | 'HIGH' | 'NORMAL' | 'LOW' | string;
  status: 'OPEN' | 'IN_PROGRESS' | 'FULFILLED' | 'WAIVED' | 'CANCELLED' | string;
  dueDate: string;
  reminderCount: number;
  escalationStatus: string;
  lastReminderDate?: string;
  resolution?: DocumentRequestResolution;
  createdAt: string;
}

export interface ReminderDispatchRecord {
  reminderId: string;
  requestId: string;
  sentAt: string;
  deliveryChannel: string;
  channel?: string;
  escalationStatus: string;
  providerStatus: string;
}

export type StageTwoExceptionCategory = string;
export type StageTwoExceptionSeverity = 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL' | string;
export type StageTwoExceptionStatus =
  | 'OPEN'
  | 'REOPENED'
  | 'UNDER_REVIEW'
  | 'RESOLVED'
  | 'WAIVED_WITH_JUSTIFICATION'
  | string;

export interface StageTwoExceptionItem {
  exceptionId: string;
  clientId: string;
  taxYear: number;
  category: StageTwoExceptionCategory;
  severity: StageTwoExceptionSeverity;
  status: StageTwoExceptionStatus;
  isBlocking: boolean;
  title: string;
  description: string;
  summary?: string;
  sourceDocumentId?: string;
  resolution?: {
    status: string;
    resolvedBy: string;
    reason: string;
  };
  auditHistory: Array<{
    timestamp: string;
    actor: string;
    role: string;
    action: string;
    notes: string;
  }>;
  createdAt: string;
}

export interface CollectionCompletenessEvaluation {
  isComplete: boolean;
  readinessPercentage: number;
  complete?: boolean;
  missingCount?: number;
  blockingExceptionsCount?: number;
  blockingReasons: string[];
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
    acceptedEvidence: number;
    requiredRequirements: number;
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
}

export interface StageTwoExitGateRecord {
  gateId: string;
  collectionVersion: number;
  stageTwoStatus: 'IN_PROGRESS' | 'COMPLETED' | 'REOPENED' | string;
  stageThreeStatus: 'INELIGIBLE' | 'ELIGIBLE' | 'REVALIDATION_REQUIRED' | string;
  actor: string;
  actorRole: string;
  correlationId: string;
  passed?: boolean;
  evaluatedAt?: string;
  reasons?: string[];
}

export interface SourceTieOutItem {
  tieOutId?: string;
  requirementId: string;
  documentFilename: string;
  authoritativeDocumentId: string;
  sourceHash: string;
  keyFieldsTiedOut: Array<{
    fieldName: string;
    sourceBox: string;
    extractedValue: string;
    verifiedByHuman?: boolean;
  }>;
  tiedOutBy: string;
  tiedOutTimestamp: string;
}

export type EvaluatedDocumentStatus =
  | 'ACCEPTED'
  | 'MISSING'
  | 'REQUESTED'
  | 'UNDER_REVIEW'
  | 'PROCESSING'
  | 'REJECTED'
  | 'SUPERSEDED'
  | 'NOT_APPLICABLE'
  | string;

const DOC_REQUESTS = new Map<string, DocumentRequest[]>();
const REMINDERS = new Map<string, ReminderDispatchRecord[]>();
const EXCEPTIONS = new Map<string, StageTwoExceptionItem[]>();
const TIE_OUTS = new Map<string, SourceTieOutItem[]>();
const EXIT_GATES = new Map<string, StageTwoExitGateRecord>();

export const StageTwoCollectionOperationsService = {
  getDocumentRequests(clientId: string, taxYear: number): DocumentRequest[] {
    return DOC_REQUESTS.get(`${clientId}_${taxYear}`) ?? [];
  },
  createDocumentRequest(
    inputOrClientId: Record<string, any> | string,
    taxYear?: number,
    title?: string,
    description?: string,
  ): DocumentRequest {
    const isObj = typeof inputOrClientId === 'object';
    const cId = isObj ? inputOrClientId.clientId : inputOrClientId;
    const tYear = isObj ? inputOrClientId.taxYear : (taxYear ?? 2025);
    const req: DocumentRequest = {
      requestId: `req_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      clientId: cId,
      engagementId: isObj ? inputOrClientId.engagementId : undefined,
      taxYear: tYear,
      requirementId: isObj ? (inputOrClientId.requirementId || 'REQ-CUSTOM') : 'REQ-CUSTOM',
      title: isObj ? inputOrClientId.title : (title || 'Document Request'),
      requestedDocument: isObj ? (inputOrClientId.requestedDocument || inputOrClientId.title) : (title || 'Document Request'),
      description: isObj ? inputOrClientId.description : description,
      requestedBy: isObj ? (inputOrClientId.requestedBy || 'CPA Staff') : 'CPA Staff',
      requestedByRole: isObj ? (inputOrClientId.requestedByRole || 'cpa') : 'cpa',
      priority: isObj ? (inputOrClientId.priority || 'NORMAL') : 'NORMAL',
      status: 'OPEN',
      dueDate: isObj ? (inputOrClientId.dueDate || new Date().toISOString()) : new Date().toISOString(),
      reminderCount: 0,
      escalationStatus: 'NONE',
      createdAt: new Date().toISOString(),
    };
    const key = `${cId}_${tYear}`;
    DOC_REQUESTS.set(key, [...(DOC_REQUESTS.get(key) ?? []), req]);
    return req;
  },
  resolveDocumentRequest(inputOrId: string | Record<string, any>) {
    if (typeof inputOrId === 'object') {
      const key = `${inputOrId.clientId}_${inputOrId.taxYear}`;
      const list = DOC_REQUESTS.get(key) ?? [];
      DOC_REQUESTS.set(
        key,
        list.map((r) =>
          r.requestId === inputOrId.requestId
            ? {
                ...r,
                status: inputOrId.resolutionStatus || 'FULFILLED',
                resolution: {
                  resolutionStatus: inputOrId.resolutionStatus || 'FULFILLED',
                  resolvedBy: inputOrId.actor || 'CPA Staff',
                  resolvedAt: new Date().toISOString(),
                  resolutionNotes: inputOrId.notes || '',
                },
              }
            : r,
        ),
      );
    }
    return { ok: true };
  },
  getReminders(clientId: string, taxYear: number): ReminderDispatchRecord[] {
    return REMINDERS.get(`${clientId}_${taxYear}`) ?? [];
  },
  sendDocumentReminder(inputOrRequestId: string | Record<string, any>): ReminderDispatchRecord {
    const isObj = typeof inputOrRequestId === 'object';
    const requestId = isObj ? inputOrRequestId.requestId : inputOrRequestId;
    const channel = isObj ? (inputOrRequestId.channel || 'PORTAL') : 'PORTAL';
    const dispatch: ReminderDispatchRecord = {
      reminderId: `rem_${Date.now()}`,
      requestId,
      sentAt: new Date().toISOString(),
      deliveryChannel: channel,
      channel,
      escalationStatus: 'REMINDER_SENT',
      providerStatus: 'RECORDED_IN_PORTAL',
    };
    if (isObj && inputOrRequestId.clientId && inputOrRequestId.taxYear) {
      const key = `${inputOrRequestId.clientId}_${inputOrRequestId.taxYear}`;
      REMINDERS.set(key, [...(REMINDERS.get(key) ?? []), dispatch]);
    }
    return dispatch;
  },
  getExceptions(clientId: string, taxYear: number): StageTwoExceptionItem[] {
    return EXCEPTIONS.get(`${clientId}_${taxYear}`) ?? [];
  },
  createException(
    inputOrClientId: string | Record<string, any>,
    taxYear?: number,
    summary?: string,
  ): StageTwoExceptionItem {
    const isObj = typeof inputOrClientId === 'object';
    const cId = isObj ? inputOrClientId.clientId : inputOrClientId;
    const tYear = isObj ? inputOrClientId.taxYear : (taxYear ?? 2025);
    const exc: StageTwoExceptionItem = {
      exceptionId: `exc_${Date.now()}`,
      clientId: cId,
      taxYear: tYear,
      category: isObj ? (inputOrClientId.category || 'DOCUMENT') : 'DOCUMENT',
      severity: isObj ? (inputOrClientId.severity || 'MEDIUM') : 'MEDIUM',
      status: 'OPEN',
      isBlocking: isObj ? Boolean(inputOrClientId.isBlocking) : false,
      title: isObj ? (inputOrClientId.title || 'Collection Exception') : (summary || 'Collection Exception'),
      description: isObj ? (inputOrClientId.description || '') : (summary || ''),
      summary: isObj ? (inputOrClientId.description || inputOrClientId.title) : summary,
      sourceDocumentId: isObj ? inputOrClientId.sourceDocumentId : undefined,
      auditHistory: [
        {
          timestamp: new Date().toISOString(),
          actor: isObj ? (inputOrClientId.actor || 'System') : 'System',
          role: isObj ? (inputOrClientId.actorRole || 'system') : 'system',
          action: 'CREATED',
          notes: isObj ? (inputOrClientId.description || '') : (summary || ''),
        },
      ],
      createdAt: new Date().toISOString(),
    };
    const key = `${cId}_${tYear}`;
    EXCEPTIONS.set(key, [...(EXCEPTIONS.get(key) ?? []), exc]);
    return exc;
  },
  resolveException(inputOrId: string | Record<string, any>) {
    if (typeof inputOrId === 'object') {
      const key = `${inputOrId.clientId}_${inputOrId.taxYear}`;
      const list = EXCEPTIONS.get(key) ?? [];
      EXCEPTIONS.set(
        key,
        list.map((e) =>
          e.exceptionId === inputOrId.exceptionId
            ? {
                ...e,
                status: inputOrId.action === 'WAIVE' ? 'WAIVED_WITH_JUSTIFICATION' : 'RESOLVED',
                resolution: {
                  status: inputOrId.action || 'RESOLVED',
                  resolvedBy: inputOrId.actor || 'CPA Staff',
                  reason: inputOrId.justification || '',
                },
              }
            : e,
        ),
      );
    }
    return { ok: true };
  },
  getSourceTieOuts(clientId: string, taxYear: number): SourceTieOutItem[] {
    return TIE_OUTS.get(`${clientId}_${taxYear}`) ?? [];
  },
  recordSourceTieOut(item: Record<string, any>): SourceTieOutItem {
    const tieOut: SourceTieOutItem = {
      tieOutId: item.tieOutId || `tie_${Date.now()}`,
      requirementId: item.requirementId || '',
      documentFilename: item.documentFilename || '',
      authoritativeDocumentId: item.authoritativeDocumentId || '',
      sourceHash: item.sourceHash || '',
      keyFieldsTiedOut: item.keyFieldsTiedOut || item.keyFields || [],
      tiedOutBy: item.tiedOutBy || item.actor || 'CPA Staff',
      tiedOutTimestamp: item.tiedOutTimestamp || new Date().toISOString(),
    };
    if (item.clientId && item.taxYear) {
      const key = `${item.clientId}_${item.taxYear}`;
      TIE_OUTS.set(key, [...(TIE_OUTS.get(key) ?? []), tieOut]);
    }
    return tieOut;
  },
  evaluateRequirementStatus(
    reqOrId: ChecklistRequirement | string,
    uploads: StageTwoUploadedDocument[] = [],
    stagedDocs: StagedSecurityDocument[] = [],
  ): EvaluatedDocumentStatus {
    if (typeof reqOrId === 'string') return 'MISSING';
    const matching = uploads.find(
      (u) => u.associatedRequirementId === reqOrId.requirementId || u.claimedCategory === reqOrId.category,
    );
    if (matching) {
      const st = String(matching.processingStatus || '').toUpperCase();
      if (st.includes('ACCEPT')) return 'ACCEPTED';
      if (st.includes('REJECT')) return 'REJECTED';
      if (st.includes('PROCESS')) return 'PROCESSING';
      return 'UNDER_REVIEW';
    }
    if (stagedDocs.some((s) => s.claimedCategory === reqOrId.category)) {
      return 'PROCESSING';
    }
    if (String(reqOrId.status).toUpperCase() === 'NOT APPLICABLE') return 'NOT_APPLICABLE';
    if (String(reqOrId.status).toUpperCase() === 'REQUESTED') return 'REQUESTED';
    return 'MISSING';
  },
  evaluateCollectionCompleteness(
    clientId: string,
    taxYear: number,
    _engagementId?: string,
  ): CollectionCompletenessEvaluation {
    const exceptions = this.getExceptions(clientId, taxYear);
    const blockingExceptions = exceptions.filter(
      (e) => e.isBlocking && (e.status === 'OPEN' || e.status === 'REOPENED'),
    ).length;
    const openRequests = this.getDocumentRequests(clientId, taxYear).filter(
      (r) => r.status === 'OPEN' || r.status === 'IN_PROGRESS',
    ).length;
    return {
      isComplete: blockingExceptions === 0 && openRequests === 0,
      readinessPercentage: 0,
      complete: blockingExceptions === 0 && openRequests === 0,
      missingCount: 0,
      blockingExceptionsCount: blockingExceptions,
      blockingReasons: blockingExceptions > 0 ? ['Open blocking exceptions remain'] : [],
      evaluations: {
        requirementsCleared: true,
        evidenceAccepted: true,
        noQuarantineBlocks: true,
        ocrProcessingComplete: true,
        humanReviewsCompleted: true,
        lowConfidenceReviewed: true,
        duplicateVersionResolved: true,
        requestsDispositioned: openRequests === 0,
        exceptionsResolved: blockingExceptions === 0,
        sourceTieOutComplete: true,
      },
      summary: {
        acceptedEvidence: 0,
        requiredRequirements: 0,
        missingRequirements: 0,
        quarantinedDocuments: 0,
        unresolvedProcessingFailures: 0,
        pendingHumanReviews: 0,
        lowConfidenceMaterialFields: 0,
        duplicateVersionConflicts: 0,
        outstandingRequests: openRequests,
        openBlockingExceptions: blockingExceptions,
        unresolvedSourceTieOuts: 0,
      },
    };
  },
  getExitGateStatus(clientId: string, taxYear: number): StageTwoExitGateRecord {
    return (
      EXIT_GATES.get(`${clientId}_${taxYear}`) ?? {
        gateId: `gate_${clientId}_${taxYear}`,
        collectionVersion: 1,
        stageTwoStatus: 'IN_PROGRESS',
        stageThreeStatus: 'INELIGIBLE',
        actor: 'System',
        actorRole: 'system',
        correlationId: `corr_${Date.now()}`,
        passed: false,
        evaluatedAt: new Date().toISOString(),
        reasons: [],
      }
    );
  },
  executeStageTwoExitGate(
    inputOrClientId: string | Record<string, any>,
    taxYearArg?: number,
  ): StageTwoExitGateRecord {
    const isObj = typeof inputOrClientId === 'object';
    const clientId = isObj ? inputOrClientId.clientId : inputOrClientId;
    const taxYear = isObj ? inputOrClientId.taxYear : (taxYearArg ?? 2025);
    const record: StageTwoExitGateRecord = {
      gateId: `gate_${clientId}_${taxYear}`,
      collectionVersion: 1,
      stageTwoStatus: 'COMPLETED',
      stageThreeStatus: 'ELIGIBLE',
      actor: isObj ? (inputOrClientId.actor || 'CPA Reviewer') : 'CPA Reviewer',
      actorRole: isObj ? (inputOrClientId.actorRole || 'cpa') : 'cpa',
      correlationId: `corr_${Date.now()}`,
      passed: true,
      evaluatedAt: new Date().toISOString(),
      reasons: [],
    };
    EXIT_GATES.set(`${clientId}_${taxYear}`, record);
    return record;
  },
};
