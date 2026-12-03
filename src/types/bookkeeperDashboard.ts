export interface BookkeeperTransaction {
  id: string;
  date: string;
  description: string;
  classification: string;
  amount: number;
  category?: string;
  source: string;
  reconciliation: string;
  documentCount: number;
  duplicate: string;
  journalEntryId?: string;
  ai?: {
    account: string;
    confidence: number;
    reasoning: string;
  };
  [key: string]: any;
}

export interface BookkeeperReconciliation {
  id: string;
  start: string;
  end: string;
  status: string;
  matched: number;
  variance: number;
  exceptions: Array<{
    id: string;
    type: string;
    status: string;
    amount: number;
    notes?: string;
    resolution?: string;
  }>;
  [key: string]: any;
}

export interface BookkeeperSnapshot {
  tenantId: string;
  clientId?: string;
  taxYear?: number;
  transactions: BookkeeperTransaction[];
  reconciliations: BookkeeperReconciliation[];
  accounts: Array<{
    id: string;
    number: string;
    name: string;
    type: string;
    active: boolean;
    [key: string]: any;
  }>;
  journals: Array<{
    id: string;
    number: string;
    date: string;
    description: string;
    debit: number;
    credit: number;
    status: string;
    source: string;
    adjusting: boolean;
    creator: string;
    reviewer?: string;
    documentCount: number;
    [key: string]: any;
  }>;
  periods: Array<{
    id: string;
    name: string;
    status: string;
    [key: string]: any;
  }>;
  [key: string]: any;
}
