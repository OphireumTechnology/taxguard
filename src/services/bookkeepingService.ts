import { apiRequest } from './api';

export interface ChartOfAccountItem {
  id: string;
  accountNumber: string;
  accountName: string;
  code?: string;
  name?: string;
  type?: string;
  accountType?: string;
  balanceCents?: number;
  active?: boolean;
  [key: string]: any;
}

export interface GeneralLedgerAccountItem extends ChartOfAccountItem {
  debitCents?: number;
  creditCents?: number;
}

export interface JournalEntryItem {
  id: string;
  entryNumber?: string;
  date?: string;
  postingDate?: string;
  description: string;
  status: string;
  lines?: Array<Record<string, any>>;
  [key: string]: any;
}

export interface BankTransactionItem {
  id: string;
  transactionId?: string;
  date?: string;
  transactionDate?: string;
  description: string;
  amountCents: number;
  status?: string;
  accountId?: string;
  [key: string]: any;
}

export interface TrialBalanceReportItem {
  accountId: string;
  accountCode?: string;
  accountNumber?: string;
  accountName: string;
  accountType?: string;
  debitCents: number;
  creditCents: number;
  [key: string]: any;
}

export interface FinancialStatementsData {
  incomeStatement?: Record<string, any>;
  balanceSheet?: Record<string, any>;
  trialBalance?: TrialBalanceReportItem[];
  [key: string]: any;
}

export interface AccountingPeriodItem {
  id: string;
  taxYear: number;
  periodName?: string;
  status: string;
  closedAt?: string | null;
  [key: string]: any;
}

export interface LedgerHistoryEvent {
  id: string;
  action: string;
  actorName?: string;
  timestamp: string;
  details?: string;
  [key: string]: any;
}

export interface LedgerWorkQueue {
  items?: Array<Record<string, any>>;
  uncategorized?: Array<Record<string, any>>;
  pendingReview?: Array<Record<string, any>>;
  [key: string]: any;
}

export class BookkeepingRequestError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'BOOKKEEPING_ERROR') {
    super(message);
    this.name = 'BookkeepingRequestError';
    this.status = status;
    this.code = code;
  }
}

export const bookkeepingService: Record<string, any> = new Proxy(
  {
    async listAccounts(clientId: string) {
      return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/accounts`);
    },
    async listJournalEntries(clientId: string) {
      return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/journal-entries`);
    },
    async getReports(clientId: string, taxYear?: number) {
      const qs = taxYear ? `?taxYear=${taxYear}` : '';
      return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/reports${qs}`);
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return async (..._args: any[]) => apiRequest(`/api/bookkeeping/${prop}`);
    },
  }
);
