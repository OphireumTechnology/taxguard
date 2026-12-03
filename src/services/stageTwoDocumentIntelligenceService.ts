export const CONTROLLED_TAX_CATEGORIES = [
  'w2',
  '1099_nec',
  '1099_misc',
  '1099_int',
  '1099_div',
  '1099_b',
  '1099_r',
  '1098_mortgage',
  'k1_passthrough',
  'business_ledger',
  'bank_statement',
  'receipts_expenses',
  'prior_year_return',
  'identity_verification',
  'irs_notice',
  'other',
] as const;

export type TaxDocumentCategory = (typeof CONTROLLED_TAX_CATEGORIES)[number] | string;

export type HumanReviewAction = 'approve' | 'reject' | 'reclassify' | 'request_replacement' | string;

export interface ExtractedFieldProvenance {
  field: string;
  value: string | number | null;
  confidence: number;
  page?: number;
  sourceSnippet?: string;
  [key: string]: any;
}

export interface DocumentIntelligenceRecord {
  id: string;
  documentId: string;
  category: TaxDocumentCategory;
  confidence: number;
  fields: ExtractedFieldProvenance[];
  warnings?: string[];
  analyzedAt?: string;
  [key: string]: any;
}

export interface HumanReviewQueueItem {
  id: string;
  documentId: string;
  fileName: string;
  suggestedCategory: TaxDocumentCategory;
  confidence: number;
  status: string;
  intelligence?: DocumentIntelligenceRecord;
  [key: string]: any;
}
