export type AccountingDocumentClassification =
  | 'INVOICE'
  | 'RECEIPT'
  | 'BANK_STATEMENT'
  | 'CREDIT_CARD_STATEMENT'
  | 'PAYROLL_REPORT'
  | 'TAX_FORM'
  | 'CONTRACT'
  | 'LEDGER_EXPORT'
  | 'OTHER'
  | string;

export interface CanonicalAccountingExtractionEnvelope {
  documentId?: string;
  classification: AccountingDocumentClassification;
  vendorOrPayee?: string;
  transactionDate?: string;
  totalAmount?: number;
  currency?: string;
  taxAmount?: number;
  categorySuggestion?: string;
  accountCode?: string;
  confidence?: number;
  lineItems?: Array<{ description: string; amount: number; quantity?: number }>;
  [key: string]: any;
}

export interface AccountingReviewQueueItem {
  id: string;
  documentId: string;
  filename: string;
  classification: AccountingDocumentClassification;
  status: 'PENDING_REVIEW' | 'APPROVED' | 'REJECTED' | string;
  confidence: number;
  extraction?: Partial<CanonicalAccountingExtractionEnvelope>;
  createdAt?: string;
  [key: string]: any;
}
