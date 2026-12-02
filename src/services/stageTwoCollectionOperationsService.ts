import type { ChecklistRequirement, StageTwoUploadedDocument } from './stageTwoCollectionService';
import type { StagedSecurityDocument } from './stageTwoIntakeSecurityService';

export type StageTwoExceptionCategory =
  | 'TAX_YEAR_MISMATCH'
  | 'MISSING_REQUIRED'
  | 'ILLEGIBLE_SCAN'
  | 'MISMATCHED_YEAR'
  | 'MISMATCHED_TIN'
  | 'DUPLICATE_UPLOAD'
  | 'INCOMPLETE_PAGES'
  | string;

export type StageTwoExceptionSeverity = 'CRITICAL' | 'HIGH' | 'MEDIUM' | 'LOW' | 'BLOCKING';

export type StageTwoExceptionStatus =
  | 'OPEN'
  | 'REOPENED'
  | 'UNDER_REVIEW'
  | 'IN_PROGRESS'
  | 'RESOLVED'
  | 'WAIVED'
  | 'WAIVED_WITH_JUSTIFICATION';

export type EvaluatedDocumentStatus =
  | 'ACCEPTED'
  | 'MISSING'
  | 'REQUESTED'
  | 'UNDER_REVIEW'
  | 'PROCESSING'
  | 'REJECTED'
  | 'SUPERSEDED'
  | 'NOT_APPLICABLE';

export interface StageTwoExceptionItem {
  exceptionId: string;
  clientId: string;
  taxYear: number;
  category: StageTwoExceptionCategory;
  severity: StageTwoExceptionSeverity;
  status: StageTwoExceptionStatus;
  isBlocking?: boolean;
  sourceDocumentId?: string;
  title: string;
  description: string;
  createdAt: string;
  [key: string]: any;
}

export interface DocumentRequest {
  requestId: string;
  clientId: string;
  engagementId?: string;
  taxYear: number;
  requirementId?: string;
  title: string;
  requestedDocument?: string;
  status: string;
  dueDate?: string;
  priority?: string;
  [key: string]: any;
}

export interface ReminderDispatchRecord {
  reminderId: string;
  requestId?: string;
  sentAt: string;
  channel: string;
  deliveryChannel?: string;
  escalationStatus?: string;
  providerStatus?: string;
  [key: string]: any;
}

export interface SourceTieOutItem {
  sourceName: string;
  requirementId?: string;
  authoritativeDocumentId?: string;
  expectedAmount?: number;
  actualAmount?: number;
  reconciled: boolean;
  [key: string]: any;
}

export interface CollectionCompletenessEvaluation {
  clientId: string;
  taxYear: number;
  score: number;
  blockingItems: string[];
  ready: boolean;
  [key: string]: any;
}

export interface StageTwoExitGateRecord {
  gateId: string;
  engagementId?: string;
  passed: boolean;
  evaluatedAt: string;
  reasons: string[];
  [key: string]: any;
}

export class StageTwoCollectionOperationsService {
  private static requests: DocumentRequest[] = [];
  private static reminders: ReminderDispatchRecord[] = [];
  private static exceptions: StageTwoExceptionItem[] = [];
  private static tieOuts: SourceTieOutItem[] = [];
  private static exitGates: Map<string, StageTwoExitGateRecord> = new Map();

  static getDocumentRequests(clientId: string, taxYear: number): DocumentRequest[] {
    return this.requests.filter((r) => r.clientId === clientId && r.taxYear === taxYear);
  }

  static getReminders(_clientId: string, _taxYear: number): ReminderDispatchRecord[] {
    return this.reminders;
  }

  static createDocumentRequest(input: Record<string, any>): DocumentRequest {
    const item: DocumentRequest = {
      requestId: `req_${Date.now()}`,
      clientId: String(input.clientId || ''),
      engagementId: input.engagementId,
      taxYear: Number(input.taxYear || 2025),
      requirementId: input.requirementId,
      title: String(input.title || 'Document Request'),
      requestedDocument: input.requestedDocument,
      status: 'OPEN',
      dueDate: input.dueDate,
      priority: input.priority || 'NORMAL',
    };
    this.requests.push(item);
    return item;
  }

  static sendDocumentReminder(input: Record<string, any>): ReminderDispatchRecord {
    const rec: ReminderDispatchRecord = {
      reminderId: `rem_${Date.now()}`,
      requestId: input.requestId,
      sentAt: new Date().toISOString(),
      channel: String(input.channel || 'EMAIL'),
      deliveryChannel: String(input.channel || 'EMAIL'),
      escalationStatus: 'NOTIFIED',
      providerStatus: 'RECORDED',
    };
    this.reminders.push(rec);
    return rec;
  }

  static resolveDocumentRequest(input: Record<string, any>): void {
    const target = this.requests.find((r) => r.requestId === input.requestId);
    if (target) {
      target.status = String(input.resolutionStatus || 'SATISFIED');
    }
  }

  static getExceptions(clientId: string, taxYear: number): StageTwoExceptionItem[] {
    return this.exceptions.filter((e) => e.clientId === clientId && e.taxYear === taxYear);
  }

  static createException(input: Record<string, any>): StageTwoExceptionItem {
    const exc: StageTwoExceptionItem = {
      exceptionId: `exc_${Date.now()}`,
      clientId: String(input.clientId || ''),
      taxYear: Number(input.taxYear || 2025),
      category: input.category || 'MISSING_REQUIRED',
      severity: input.severity || 'HIGH',
      status: 'OPEN',
      isBlocking: Boolean(input.isBlocking),
      sourceDocumentId: input.sourceDocumentId,
      title: String(input.title || 'Collection Exception'),
      description: String(input.description || ''),
      createdAt: new Date().toISOString(),
    };
    this.exceptions.push(exc);
    return exc;
  }

  static resolveException(input: Record<string, any>): void {
    const exc = this.exceptions.find((e) => e.exceptionId === input.exceptionId);
    if (exc) {
      exc.status =
        input.action === 'WAIVE_WITH_JUSTIFICATION' ? 'WAIVED_WITH_JUSTIFICATION' : 'RESOLVED';
    }
  }

  static evaluateRequirementStatus(
    req: ChecklistRequirement,
    uploads: StageTwoUploadedDocument[],
    stagedDocs: StagedSecurityDocument[]
  ): EvaluatedDocumentStatus {
    if (req.status === 'Not Applicable' || req.status === 'NOT_APPLICABLE') return 'NOT_APPLICABLE';
    const matching = uploads.filter(
      (u) => u.associatedRequirementId === req.requirementId || u.claimedCategory === req.category
    );
    if (matching.some((u) => u.isVerified || u.processingStatus === 'Accepted' || u.status === 'Accepted')) {
      return 'ACCEPTED';
    }
    if (matching.some((u) => u.processingStatus === 'Under Review' || u.status === 'Under Review')) {
      return 'UNDER_REVIEW';
    }
    if (matching.some((u) => u.processingStatus === 'Rejected' || u.status === 'Rejected')) {
      return 'REJECTED';
    }
    if (matching.length > 0 || stagedDocs.some((s) => s.pipelineStage === 'READY_FOR_OCR')) {
      return matching.length > 0 ? 'PROCESSING' : 'MISSING';
    }
    if (req.status === 'Requested') return 'REQUESTED';
    return 'MISSING';
  }

  static evaluateCompleteness(clientId: string, taxYear: number): CollectionCompletenessEvaluation {
    return {
      clientId,
      taxYear,
      score: 0,
      blockingItems: [],
      ready: false,
    };
  }

  static evaluateCollectionCompleteness(
    clientId: string,
    taxYear: number,
    _engagementId?: string
  ): CollectionCompletenessEvaluation {
    return this.evaluateCompleteness(clientId, taxYear);
  }

  static getExitGateStatus(clientId: string, taxYear: number): StageTwoExitGateRecord | null {
    return this.exitGates.get(`${clientId}_${taxYear}`) ?? null;
  }

  static getSourceTieOuts(_clientId: string, _taxYear: number): SourceTieOutItem[] {
    return this.tieOuts;
  }

  static executeStageTwoExitGate(input: Record<string, any>): StageTwoExitGateRecord {
    const rec: StageTwoExitGateRecord = {
      gateId: `gate_${Date.now()}`,
      engagementId: input.engagementId,
      passed: true,
      evaluatedAt: new Date().toISOString(),
      reasons: [],
    };
    this.exitGates.set(`${input.clientId}_${input.taxYear}`, rec);
    return rec;
  }

  static recordSourceTieOut(input: Record<string, any>): SourceTieOutItem {
    const item: SourceTieOutItem = {
      sourceName: String(input.requirementTitle || input.formType || 'Source'),
      requirementId: input.requirementId,
      authoritativeDocumentId: input.authoritativeDocumentId,
      reconciled: true,
    };
    this.tieOuts.push(item);
    return item;
  }
}
