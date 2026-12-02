import { apiRequest } from './api';

export interface ChartOfAccountItem {
  id: string;
  accountNumber: string;
  accountName: string;
  accountType: string;
  isActive?: boolean;
  [key: string]: any;
}

export interface JournalEntryItem {
  id: string;
  entryNumber: string;
  postingDate: string;
  description: string;
  status: string;
  totalDebit: number;
  totalCredit: number;
  version: number;
  creatorUid?: string;
  reviewNote?: string | null;
  replacesEntryId?: string | null;
  reversedByEntryId?: string | null;
  reversalOfEntryId?: string | null;
  [key: string]: any;
}

export interface BankTransactionItem {
  id: string;
  transactionId?: string;
  date: string;
  description: string;
  amount: number;
  status?: string;
  aiProposal?: {
    suggestedAccountId: string;
    confidence?: number;
    reasoning?: string;
  };
  [key: string]: any;
}

export interface TrialBalanceReportItem {
  accountId: string;
  accountNumber: string;
  accountName: string;
  debit: number;
  credit: number;
  [key: string]: any;
}

export interface FinancialStatementsData {
  profitAndLoss: { netIncome: number; [key: string]: any };
  balanceSheet: { assets: { totalAssets: number; [key: string]: any }; [key: string]: any };
  [key: string]: any;
}

export interface AccountingPeriodItem {
  id: string;
  periodName: string;
  startDate: string;
  endDate: string;
  status: string;
  version?: number;
  [key: string]: any;
}

export interface GeneralLedgerAccountItem {
  accountId: string;
  accountNumber: string;
  accountName: string;
  endingBalance: number;
  lines: Array<{
    entryId: string;
    postingDate: string;
    entryNumber: string;
    description: string;
    debit: number;
    credit: number;
    runningBalance: number;
  }>;
}

export interface LedgerHistoryEvent {
  eventId?: string;
  action: string;
  actorUid?: string;
  at: string;
  details?: Record<string, unknown>;
  [key: string]: any;
}

export interface LedgerWorkQueue {
  uncategorizedTransactions: Array<Record<string, any>>;
  preparedEntries: JournalEntryItem[];
  openReconciliations: Array<Record<string, any>>;
  [key: string]: any;
}

export class BookkeepingRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'BookkeepingRequestError';
  }
}

export const bookkeepingService = {
  newIdempotencyKey(): string {
    return `bk_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
  },
  async getWorkQueue(clientId: string, taxYear: number): Promise<LedgerWorkQueue> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/work-queue`);
  },
  async getChartOfAccounts(clientId: string, taxYear: number): Promise<{ accounts: ChartOfAccountItem[] }> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/accounts`);
  },
  async getTransactions(clientId: string, taxYear?: number): Promise<{ transactions: BankTransactionItem[] }> {
    const qs = taxYear ? `?taxYear=${taxYear}` : '';
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/transactions${qs}`);
  },
  async getJournalEntries(clientId: string, taxYear: number): Promise<{ entries: JournalEntryItem[] }> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/journal`);
  },
  async searchJournal(
    clientId: string,
    taxYear: number,
    filter: Record<string, string>
  ): Promise<{ entries: JournalEntryItem[] }> {
    const qs = new URLSearchParams(filter);
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/journal/search?${qs.toString()}`);
  },
  async getGeneralLedger(
    clientId: string,
    taxYear: number,
    accountId?: string
  ): Promise<{ accounts: GeneralLedgerAccountItem[] }> {
    const qs = accountId ? `?accountId=${encodeURIComponent(accountId)}` : '';
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/general-ledger${qs}`);
  },
  async getHistory(clientId: string, taxYear: number): Promise<{ events: LedgerHistoryEvent[] }> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/history`);
  },
  async getLedgerHistory(clientId: string, taxYear: number, _filter?: Record<string, any>): Promise<{ events: LedgerHistoryEvent[] }> {
    return this.getHistory(clientId, taxYear);
  },
  async getTrialBalance(
    clientId: string,
    taxYear: number
  ): Promise<{ trialBalance: { isBalanced: boolean; items: TrialBalanceReportItem[] } }> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/trial-balance`);
  },
  async getFinancialStatements(
    clientId: string,
    taxYear: number
  ): Promise<{ statements: FinancialStatementsData | null }> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/financial-statements`);
  },
  async getPeriods(clientId: string, taxYear: number): Promise<{ periods: AccountingPeriodItem[] }> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/periods`);
  },
  async openPeriod(
    clientId: string,
    taxYear: number,
    periodName: string,
    startDate: string,
    endDate: string
  ): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/periods`, {
      method: 'POST',
      body: JSON.stringify({ periodName, startDate, endDate }),
    });
  },
  async closePeriod(
    clientId: string,
    taxYear: number,
    periodId: string,
    targetStatus: 'SOFT_CLOSED' | 'HARD_CLOSED'
  ): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/periods/${encodeURIComponent(periodId)}/close`, {
      method: 'POST',
      body: JSON.stringify({ status: targetStatus }),
    });
  },
  async reopenPeriod(
    clientId: string,
    taxYear: number,
    periodId: string,
    reason: string
  ): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/periods/${encodeURIComponent(periodId)}/reopen`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
  async transitionPeriod(clientId: string, taxYear: number, periodId: string, action: string, reason?: string): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/periods/${encodeURIComponent(periodId)}/${action}`, {
      method: 'POST',
      body: JSON.stringify({ reason }),
    });
  },
  async categorizeTransaction(
    clientId: string,
    taxYear: number,
    transactionId: string,
    accountId: string,
    note?: string
  ): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/transactions/${encodeURIComponent(transactionId)}/categorize`, {
      method: 'POST',
      body: JSON.stringify({ accountId, note }),
    });
  },
  async categorize(clientId: string, taxYear: number, transactionId: string, accountId: string): Promise<unknown> {
    return this.categorizeTransaction(clientId, taxYear, transactionId, accountId);
  },
  async postJournalEntry(
    clientId: string,
    taxYear: number,
    payload: Record<string, unknown>,
    idempotencyKey?: string
  ): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/journal`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, ...(idempotencyKey ? { idempotencyKey } : {}) }),
    });
  },
  async approveJournalEntry(clientId: string, taxYear: number, entryId: string, version: number): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/journal/${encodeURIComponent(entryId)}/approve`, {
      method: 'POST',
      body: JSON.stringify({ version }),
    });
  },
  async rejectJournalEntry(clientId: string, taxYear: number, entryId: string, note: string, version: number): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/journal/${encodeURIComponent(entryId)}/reject`, {
      method: 'POST',
      body: JSON.stringify({ note, version }),
    });
  },
  async requestJournalCorrection(clientId: string, taxYear: number, entryId: string, note: string, version: number): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/journal/${encodeURIComponent(entryId)}/request-correction`, {
      method: 'POST',
      body: JSON.stringify({ note, version }),
    });
  },
  async reverseJournalEntry(
    clientId: string,
    taxYear: number,
    entryId: string,
    postingDate: string,
    reason: string,
    idempotencyKey: string
  ): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/journal/${encodeURIComponent(entryId)}/reverse`, {
      method: 'POST',
      body: JSON.stringify({ postingDate, reason, idempotencyKey }),
    });
  },
  async startReconciliation(clientId: string, taxYear: number, payload: Record<string, unknown>): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/reconciliations`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async finalizeReconciliation(clientId: string, taxYear: number, reconciliationId: string): Promise<unknown> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/${taxYear}/reconciliations/${encodeURIComponent(reconciliationId)}/finalize`, {
      method: 'POST',
    });
  },
  async executeReadOnlySync(provider: string, clientId: string): Promise<Record<string, any>> {
    return apiRequest(`/bookkeeping/${encodeURIComponent(clientId)}/sync/${encodeURIComponent(provider)}`, {
      method: 'POST',
    });
  },
};
