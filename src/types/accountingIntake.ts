export type AccountingDocumentClassification =
  | 'FORM_W2'
  | 'FORM_1099'
  | 'BANK_STATEMENT'
  | 'CREDIT_CARD_STATEMENT'
  | 'INVOICE_RECEIPT'
  | 'PROFIT_AND_LOSS'
  | 'BALANCE_SHEET'
  | 'GENERAL_LEDGER'
  | 'TRIAL_BALANCE'
  | 'PAYROLL_REPORT'
  | 'PRIOR_TAX_RETURN'
  | 'FORMATION_DOCUMENTS'
  | 'TAX_NOTICE'
  | 'OTHER_ACCOUNTING'
  | 'NON_ACCOUNTING'
  | string;

export interface CanonicalAccountingExtractionEnvelope {
  documentId?: string;
  extractedAt?: string;
  entityName?: string;
  taxYear?: number;
  payerName?: string;
  payerTINMasked?: string;
  vendorName?: string;
  invoiceNumber?: string;
  grossAmount?: number;
  wageAmount?: number;
  withholdingAmount?: number;
  confidence?: number;
  fields?: Record<string, string | number | boolean | null>;
  [key: string]: any;
}

export interface AccountingReviewQueueItem {
  id: string;
  documentId: string;
  clientId: string;
  status: 'pending' | 'approved' | 'flagged' | string;
  classification: AccountingDocumentClassification;
  extraction?: Partial<CanonicalAccountingExtractionEnvelope>;
}
