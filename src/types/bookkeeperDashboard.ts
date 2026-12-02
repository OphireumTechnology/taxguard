export interface BookkeeperTransaction {
  id: string;
  clientId?: string;
  date?: string;
  description?: string;
  amount?: number;
  classification: string;
  reconciliation: string;
  duplicate: string;
  [key: string]: any;
}

export interface BookkeeperReconciliation {
  id: string;
  accountName?: string;
  status?: string;
  exceptions: Array<{ id: string; status: string; message?: string; [key: string]: any }>;
  [key: string]: any;
}

export interface BookkeeperSnapshot {
  transactions: BookkeeperTransaction[];
  reconciliations: BookkeeperReconciliation[];
  accounts?: Array<Record<string, any>>;
  clients?: Array<Record<string, any>>;
  [key: string]: any;
}
