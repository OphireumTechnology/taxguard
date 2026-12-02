export type AccountingDocumentClassification =
  | 'BANK_STATEMENT'
  | 'CREDIT_CARD_STATEMENT'
  | 'GENERAL_LEDGER'
  | 'TRIAL_BALANCE'
  | 'PROFIT_AND_LOSS'
  | 'BALANCE_SHEET'
  | 'PAYROLL_REGISTER'
  | 'INVOICE'
  | 'RECEIPT'
  | 'EXPENSE_RECEIPT'
  | 'FORM_W2'
  | 'FORM_1099'
  | 'TAX_DOCUMENT'
  | 'NON_ACCOUNTING'
  | 'OTHER_ACCOUNTING'
  | 'W2'
  | '1099'
  | 'OTHER';

export interface CanonicalAccountingExtractionEnvelope {
  id: string;
  documentId: string;
  classification: AccountingDocumentClassification;
  confidence: number;
  fields: Record<string, unknown>;
  extractedAt: string;
  [key: string]: any;
}

export interface AccountingReviewQueueItem {
  id: string;
  documentId: string;
  fileName: string;
  classification: AccountingDocumentClassification;
  status: 'PENDING' | 'APPROVED' | 'REJECTED' | 'NEEDS_REVIEW';
  confidence?: number;
  createdAt?: string;
  [key: string]: any;
}
