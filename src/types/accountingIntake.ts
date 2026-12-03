export type AccountingDocumentClassification =
  | 'BANK_STATEMENT'
  | 'CREDIT_CARD_STATEMENT'
  | 'INVOICE'
  | 'RECEIPT'
  | 'PAYROLL_REPORT'
  | 'GENERAL_LEDGER'
  | 'PROFIT_AND_LOSS'
  | 'BALANCE_SHEET'
  | 'OTHER_ACCOUNTING'
  | string;

export interface CanonicalAccountingExtractionEnvelope {
  id?: string;
  documentId?: string;
  classification?: AccountingDocumentClassification;
  vendorName?: string;
  transactionDate?: string;
  totalAmount?: number;
  currency?: string;
  lineItems?: Array<Record<string, any>>;
  warnings?: string[];
  confidence?: number;
  [key: string]: any;
}

export interface AccountingReviewQueueItem {
  id: string;
  documentId?: string;
  fileName?: string;
  status: string;
  classification?: AccountingDocumentClassification;
  extraction?: CanonicalAccountingExtractionEnvelope;
  createdAt?: string;
  [key: string]: any;
}
