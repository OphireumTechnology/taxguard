export type StageTwoExceptionCategory =
  | 'missing_document'
  | 'unreadable_scan'
  | 'wrong_tax_year'
  | 'name_mismatch'
  | 'duplicate_upload'
  | 'incomplete_pages'
  | string;

export type StageTwoExceptionSeverity = 'low' | 'medium' | 'high' | 'critical' | string;
export type StageTwoExceptionStatus = 'open' | 'in_review' | 'resolved' | 'waived' | string;
export type EvaluatedDocumentStatus = 'complete' | 'partial' | 'missing' | 'exception' | 'waived' | string;

export interface DocumentRequest {
  id: string;
  clientId?: string;
  taxYear?: number;
  title: string;
  category?: string;
  status: string;
  dueDate?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface ReminderDispatchRecord {
  id: string;
  requestId?: string;
  channel?: string;
  sentAt: string;
  status: string;
  [key: string]: any;
}

export interface SourceTieOutItem {
  id: string;
  label: string;
  expectedAmount?: number;
  extractedAmount?: number;
  variance?: number;
  status: string;
  [key: string]: any;
}

export interface StageTwoExceptionItem {
  id: string;
  category: StageTwoExceptionCategory;
  severity: StageTwoExceptionSeverity;
  status: StageTwoExceptionStatus;
  title: string;
  description?: string;
  documentId?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface CollectionCompletenessEvaluation {
  percentComplete: number;
  status: EvaluatedDocumentStatus;
  missingItems: string[];
  openExceptions: StageTwoExceptionItem[];
  readyForExit: boolean;
  [key: string]: any;
}

export interface StageTwoExitGateRecord {
  passed: boolean;
  evaluatedAt: string;
  blockers: string[];
  signedOffBy?: string;
  [key: string]: any;
}

export const StageTwoCollectionOperationsService = {
  getRequests(..._args: any[]): DocumentRequest[] {
    return [];
  },
  getDocumentRequests(..._args: any[]): DocumentRequest[] {
    return [];
  },
  createDocumentRequest(...args: any[]): DocumentRequest {
    const payload = typeof args[1] === 'object' && args[1] ? args[1] : typeof args[0] === 'object' && args[0] ? args[0] : {};
    return {
      id: `req_${Date.now().toString(36)}`,
      title: payload.title || 'Document Request',
      status: 'open',
      ...payload,
    };
  },
  resolveDocumentRequest(..._args: any[]): Record<string, any> {
    return { resolved: false };
  },
  getExceptions(..._args: any[]): StageTwoExceptionItem[] {
    return [];
  },
  createException(...args: any[]): StageTwoExceptionItem {
    const payload = typeof args[1] === 'object' && args[1] ? args[1] : typeof args[0] === 'object' && args[0] ? args[0] : {};
    return {
      id: `exc_${Date.now().toString(36)}`,
      category: payload.category || 'missing_document',
      title: payload.title || 'Collection Exception',
      severity: payload.severity || 'medium',
      status: 'open',
      ...payload,
    };
  },
  resolveException(..._args: any[]): Record<string, any> {
    return { resolved: false };
  },
  getReminders(..._args: any[]): ReminderDispatchRecord[] {
    return [];
  },
  sendDocumentReminder(...args: any[]): ReminderDispatchRecord {
    return {
      id: `rem_${Date.now().toString(36)}`,
      channel: typeof args[2] === 'string' ? args[2] : 'email',
      sentAt: new Date().toISOString(),
      status: 'pending_dispatch',
    };
  },
  getTieOuts(..._args: any[]): SourceTieOutItem[] {
    return [];
  },
  getSourceTieOuts(..._args: any[]): SourceTieOutItem[] {
    return [];
  },
  recordSourceTieOut(...args: any[]): SourceTieOutItem {
    const payload = typeof args[1] === 'object' && args[1] ? args[1] : typeof args[0] === 'object' && args[0] ? args[0] : {};
    return {
      id: `tie_${Date.now().toString(36)}`,
      label: payload.label || payload.sourceName || 'Source Document',
      status: payload.status || 'pending',
      ...payload,
    };
  },
  evaluateCompleteness(..._args: any[]): CollectionCompletenessEvaluation {
    return {
      percentComplete: 0,
      status: 'missing',
      missingItems: [],
      openExceptions: [],
      readyForExit: false,
    };
  },
  evaluateCollectionCompleteness(...args: any[]): CollectionCompletenessEvaluation {
    return StageTwoCollectionOperationsService.evaluateCompleteness(...args);
  },
  evaluateRequirementStatus(req?: any, uploads: any[] = [], _stagedDocs: any[] = []): EvaluatedDocumentStatus {
    const matched = Array.isArray(uploads)
      ? uploads.filter(
          (d) =>
            (req?.requirementId && d?.associatedRequirementId === req.requirementId) ||
            (req?.category && d?.claimedCategory === req.category),
        )
      : [];
    if (matched.length === 0) return 'MISSING';
    if (matched.some((d) => String(d?.status || '').toUpperCase() === 'ACCEPTED' || String(d?.status || '').toUpperCase() === 'VERIFIED')) {
      return 'ACCEPTED';
    }
    if (matched.some((d) => String(d?.status || '').toUpperCase() === 'REJECTED')) {
      return 'REJECTED';
    }
    return 'UNDER_REVIEW';
  },
  evaluateExitGate(..._args: any[]): StageTwoExitGateRecord {
    return {
      passed: false,
      evaluatedAt: new Date().toISOString(),
      blockers: ['Server-side Stage 2 verification is required before exit gate passage.'],
    };
  },
  getExitGateStatus(...args: any[]): StageTwoExitGateRecord {
    return StageTwoCollectionOperationsService.evaluateExitGate(...args);
  },
  executeStageTwoExitGate(...args: any[]): StageTwoExitGateRecord {
    return StageTwoCollectionOperationsService.evaluateExitGate(...args);
  },
};
