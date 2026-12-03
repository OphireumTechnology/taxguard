import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export interface ChartOfAccountItem {
  id: string;
  accountNumber: string;
  accountName: string;
  accountType?: string;
  isActive?: boolean;
}

export interface JournalEntryLine {
  accountId: string;
  debit: number;
  credit: number;
  description?: string;
}

export interface JournalEntryItem {
  id: string;
  entryId: string;
  entryNumber: string;
  postingDate: string;
  description: string;
  totalDebit: number;
  totalCredit: number;
  creatorUid: string;
  status: string;
  version: number;
  source?: string;
  reviewNote?: string | null;
  reversedByEntryId?: string | null;
  reversalOfEntryId?: string | null;
  replacesEntryId?: string | null;
  lines?: JournalEntryLine[];
}

export interface BankTransactionItem {
  id: string;
  transactionId: string;
  accountId?: string;
  transactionDate: string;
  description: string;
  amount: number;
  amountCents: number;
  classificationStatus: string;
  duplicateStatus?: string;
  aiProposal?: {
    suggestedAccountId: string;
    reasoning: string;
  };
}

export interface TrialBalanceReportItem {
  accountId: string;
  accountNumber: string;
  accountName: string;
  accountType: string;
  debit: number;
  credit: number;
  balance: number;
}

export interface FinancialStatementsData {
  profitAndLoss: {
    grossRevenue: number;
    costOfGoodsSold: number;
    grossProfit: number;
    totalOperatingExpenses: number;
    netIncome: number;
  };
  balanceSheet: {
    assets: { totalCurrentAssets: number; totalAssets: number };
    liabilities: { totalLiabilities: number };
    equity: { totalEquity: number };
  };
}

export interface AccountingPeriodItem {
  id: string;
  periodId: string;
  periodName: string;
  startDate: string;
  endDate: string;
  status: string;
  preparedEntries?: number;
  uncategorizedTransactions?: number;
}

export interface GeneralLedgerLine {
  entryId: string;
  postingDate: string;
  entryNumber: string;
  description: string;
  debit: number;
  credit: number;
  runningBalance: number;
}

export interface GeneralLedgerAccountItem {
  accountId: string;
  accountNumber: string;
  accountName: string;
  endingBalance: number;
  lines: GeneralLedgerLine[];
}

export interface LedgerHistoryEvent {
  action: string;
  actorUid: string;
  actorRole?: string;
  at: string;
}

export interface OpenReconciliationItem {
  id: string;
  reconciliationId: string;
  accountId: string;
  statementDate: string;
  statementStart: string;
  statementEnd: string;
  endingBalance: number;
  clearedCount: number;
  varianceCents: number;
  status: string;
}

export interface LedgerWorkQueue {
  uncategorized: BankTransactionItem[];
  possibleDuplicates: number;
  awaitingReview: JournalEntryItem[];
  returnedToMe: JournalEntryItem[];
  openReconciliations: OpenReconciliationItem[];
  periods: AccountingPeriodItem[];
}

export class BookkeepingRequestError extends Error {
  status: number;
  code?: string;
  constructor(status: number, code?: string, message?: string) {
    super(message || code || 'Bookkeeping request failed.');
    this.name = 'BookkeepingRequestError';
    this.status = status;
    this.code = code;
  }
}

async function call<T>(
  method: 'GET' | 'POST',
  path: string,
  options: { body?: unknown; key?: string } = {}
): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new BookkeepingRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/bookkeeping${path}`), {
    method,
    cache: 'no-store',
    headers: {
      Authorization: `Bearer ${token}`,
      'x-session-token': token,
      'Content-Type': 'application/json',
      ...(options.key ? { 'Idempotency-Key': options.key } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new BookkeepingRequestError(res.status, data?.code, data?.error || data?.message);
  }
  return data as T;
}

export const bookkeepingService = {
  newIdempotencyKey(): string {
    return 'bk-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
  },

  getWorkQueue(clientId: string, taxYear: number): Promise<LedgerWorkQueue> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/work-queue?taxYear=${taxYear}`);
  },

  getChartOfAccounts(clientId: string, taxYear: number): Promise<{ accounts: ChartOfAccountItem[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/chart-of-accounts?taxYear=${taxYear}`);
  },

  getTransactions(clientId: string): Promise<{ transactions: BankTransactionItem[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/transactions`);
  },

  getJournalEntries(clientId: string, taxYear: number): Promise<{ entries: JournalEntryItem[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/journal-entries?taxYear=${taxYear}`);
  },

  getTrialBalance(
    clientId: string,
    taxYear: number
  ): Promise<{
    trialBalance: {
      items: TrialBalanceReportItem[];
      isBalanced: boolean;
      totalEndingDebit: number;
      totalEndingCredit: number;
    };
  }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/trial-balance?taxYear=${taxYear}`);
  },

  getFinancialStatements(clientId: string, taxYear: number): Promise<{ statements: FinancialStatementsData }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/financial-statements?taxYear=${taxYear}`);
  },

  getPeriods(clientId: string, taxYear: number): Promise<{ periods: AccountingPeriodItem[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/periods?taxYear=${taxYear}`);
  },

  openPeriod(
    clientId: string,
    taxYear: number,
    periodName: string,
    startDate: string,
    endDate: string
  ): Promise<AccountingPeriodItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/periods/open`, {
      body: { taxYear, periodName, startDate, endDate },
    });
  },

  closePeriod(
    clientId: string,
    taxYear: number,
    periodId: string,
    status: 'SOFT_CLOSED' | 'HARD_CLOSED' | string
  ): Promise<AccountingPeriodItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/periods/${encodeURIComponent(periodId)}/close`, {
      body: { taxYear, status },
    });
  },

  reopenPeriod(clientId: string, taxYear: number, periodId: string, reason: string): Promise<AccountingPeriodItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/periods/${encodeURIComponent(periodId)}/reopen`, {
      body: { taxYear, reason },
    });
  },

  postJournalEntry(
    clientId: string,
    taxYear: number,
    payload: Record<string, unknown>,
    key?: string
  ): Promise<JournalEntryItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/journal-entries`, {
      body: { taxYear, ...payload },
      key: key || this.newIdempotencyKey(),
    });
  },

  approveJournalEntry(clientId: string, taxYear: number, entryId: string, version: number): Promise<JournalEntryItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/journal-entries/${encodeURIComponent(entryId)}/approve`, {
      body: { taxYear, version },
    });
  },

  rejectJournalEntry(
    clientId: string,
    taxYear: number,
    entryId: string,
    reason: string,
    version: number
  ): Promise<JournalEntryItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/journal-entries/${encodeURIComponent(entryId)}/reject`, {
      body: { taxYear, version, reason },
    });
  },

  requestJournalCorrection(
    clientId: string,
    taxYear: number,
    entryId: string,
    note: string,
    version: number
  ): Promise<JournalEntryItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/journal-entries/${encodeURIComponent(entryId)}/return`, {
      body: { taxYear, version, note },
    });
  },

  reverseJournalEntry(
    clientId: string,
    taxYear: number,
    entryId: string,
    postingDate: string,
    reason: string,
    key?: string
  ): Promise<JournalEntryItem> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/journal-entries/${encodeURIComponent(entryId)}/reverse`, {
      body: { taxYear, postingDate, reason },
      key: key || this.newIdempotencyKey(),
    });
  },

  categorize(
    clientId: string,
    taxYear: number,
    transactionId: string,
    accountId: string,
    note?: string
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/transactions/${encodeURIComponent(transactionId)}/categorize`, {
      body: { taxYear, accountId, ...(note ? { note } : {}) },
      key: this.newIdempotencyKey(),
    });
  },

  categorizeTransaction(
    clientId: string,
    taxYear: number,
    transactionId: string,
    accountId: string,
    note?: string
  ): Promise<unknown> {
    return this.categorize(clientId, taxYear, transactionId, accountId, note);
  },

  startReconciliation(clientId: string, taxYear: number, payload: Record<string, unknown>): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/reconciliations/start`, {
      body: { taxYear, ...payload },
    });
  },

  finalizeReconciliation(
    clientId: string,
    taxYear: number,
    reconciliationId: string,
    payload: Record<string, unknown> = {}
  ): Promise<unknown> {
    return call('POST', `/clients/${encodeURIComponent(clientId)}/reconciliations/${encodeURIComponent(reconciliationId)}/finalize`, {
      body: { taxYear, ...payload },
    });
  },

  searchJournal(
    clientId: string,
    taxYear: number,
    filter: string | { q?: string; status?: string; fromDate?: string; toDate?: string }
  ): Promise<{ entries: JournalEntryItem[] }> {
    const params = new URLSearchParams({ taxYear: String(taxYear) });
    if (typeof filter === 'string') {
      if (filter) params.set('q', filter);
    } else {
      if (filter.q) params.set('q', filter.q);
      if (filter.status) params.set('status', filter.status);
      if (filter.fromDate) params.set('fromDate', filter.fromDate);
      if (filter.toDate) params.set('toDate', filter.toDate);
    }
    return call('GET', `/clients/${encodeURIComponent(clientId)}/journal-entries/search?${params.toString()}`);
  },

  getGeneralLedger(
    clientId: string,
    taxYear: number,
    accountId?: string
  ): Promise<{ accounts: GeneralLedgerAccountItem[] }> {
    const q = new URLSearchParams({ taxYear: String(taxYear) });
    if (accountId) q.set('accountId', accountId);
    return call('GET', `/clients/${encodeURIComponent(clientId)}/general-ledger?${q.toString()}`);
  },

  getLedgerHistory(clientId: string, taxYear: number): Promise<{ events: LedgerHistoryEvent[] }> {
    return call('GET', `/clients/${encodeURIComponent(clientId)}/history?taxYear=${taxYear}`);
  },

  executeReadOnlySync(
    providerOrClientId: string,
    clientId?: string
  ): Promise<{ syncedCount: number; syncedAccounts: number; syncedTransactions: number }> {
    const targetClient = clientId || providerOrClientId;
    const provider = clientId ? providerOrClientId : undefined;
    return call('POST', `/clients/${encodeURIComponent(targetClient)}/sync`, {
      body: provider ? { provider } : {},
    });
  },
};
