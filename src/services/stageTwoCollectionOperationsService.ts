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

export const StageTwoCollectionOperationsService: Record<string, any> = new Proxy(
  {
    getRequests(): DocumentRequest[] {
      return [];
    },
    getExceptions(): StageTwoExceptionItem[] {
      return [];
    },
    getReminders(): ReminderDispatchRecord[] {
      return [];
    },
    getTieOuts(): SourceTieOutItem[] {
      return [];
    },
    evaluateCompleteness(): CollectionCompletenessEvaluation {
      return {
        percentComplete: 0,
        status: 'missing',
        missingItems: [],
        openExceptions: [],
        readyForExit: false,
      };
    },
    evaluateExitGate(): StageTwoExitGateRecord {
      return {
        passed: false,
        evaluatedAt: new Date().toISOString(),
        blockers: [],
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
