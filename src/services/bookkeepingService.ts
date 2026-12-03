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

export const bookkeepingService = {
  newIdempotencyKey(): string {
    return 'bk-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  },
  async listAccounts(clientId: string, ..._args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/accounts`);
  },
  async getChartOfAccounts(clientId: string, ..._args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/accounts`);
  },
  async listJournalEntries(clientId: string, ..._args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/journal-entries`);
  },
  async getJournalEntries(clientId: string, ...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/journal-entries${qs}`);
  },
  async searchJournal(clientId: string, ...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/journal-entries/search${qs}`);
  },
  async getGeneralLedger(clientId: string, ...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/general-ledger${qs}`);
  },
  async getLedgerHistory(clientId: string, ...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/ledger-history${qs}`);
  },
  async getTrialBalance(clientId: string, ...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/trial-balance${qs}`);
  },
  async getFinancialStatements(clientId: string, ...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/financial-statements${qs}`);
  },
  async getReports(clientId: string, taxYear?: number, ..._args: any[]) {
    const qs = taxYear ? `?taxYear=${taxYear}` : '';
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/reports${qs}`);
  },
  async getTransactions(clientId: string, ...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/transactions${qs}`);
  },
  async getWorkQueue(...args: any[]) {
    const params = args[0] && typeof args[0] === 'object' ? args[0] : undefined;
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/bookkeeping/work-queue${qs}`);
  },
  async getPeriods(clientId: string, ..._args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/periods`);
  },
  async openPeriod(clientId: string, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/periods/open`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async closePeriod(clientId: string, periodId: any, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/periods/${encodeURIComponent(String(periodId))}/close`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async reopenPeriod(clientId: string, periodId: any, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/periods/${encodeURIComponent(String(periodId))}/reopen`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async categorize(clientId: string, txId: any, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/transactions/${encodeURIComponent(String(txId))}/categorize`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async categorizeTransaction(clientId: string, txId: any, ...args: any[]) {
    return bookkeepingService.categorize(clientId, txId, ...args);
  },
  async postJournalEntry(clientId: string, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/journal-entries`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async approveJournalEntry(clientId: string, entryId: any, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/journal-entries/${encodeURIComponent(String(entryId))}/approve`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async rejectJournalEntry(clientId: string, entryId: any, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/journal-entries/${encodeURIComponent(String(entryId))}/reject`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async requestJournalCorrection(clientId: string, entryId: any, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/journal-entries/${encodeURIComponent(String(entryId))}/correction`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async reverseJournalEntry(clientId: string, entryId: any, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/journal-entries/${encodeURIComponent(String(entryId))}/reverse`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async startReconciliation(clientId: string, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/reconciliations`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async finalizeReconciliation(clientId: string, recId: any, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/reconciliations/${encodeURIComponent(String(recId))}/finalize`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
  async executeReadOnlySync(clientId: string, ...args: any[]) {
    return apiRequest(`/api/bookkeeping/${encodeURIComponent(clientId)}/sync`, {
      method: 'POST',
      body: typeof args[0] === 'object' && args[0] ? args[0] : { args },
    });
  },
};
