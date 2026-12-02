export type TaxDocumentCategory = string;

export const CONTROLLED_TAX_CATEGORIES: readonly TaxDocumentCategory[] = [
  'W-2',
  '1099-NEC',
  '1099-MISC',
  '1099-INT',
  '1099-DIV',
  '1099-B',
  '1099-R',
  'K-1',
  '1098',
  'Bank Statement',
  'Profit & Loss',
  'Balance Sheet',
  'Government ID',
  'Prior-Year Tax Return',
  'Business Records',
  'Tax Return & Supporting Schedule',
  'Other',
];

export interface ExtractedFieldProvenance {
  fieldKey: string;
  fieldLabel?: string;
  label: string;
  value: unknown;
  extractedValue?: unknown;
  confidence: number;
  isMaterialField?: boolean;
  pageNumber?: number;
  boundingBox?: number[];
  verified?: boolean;
  verifiedBy?: string;
  [key: string]: any;
}

export interface DocumentIntelligenceRecord {
  documentId: string;
  category: TaxDocumentCategory;
  aiDetectedCategory?: TaxDocumentCategory;
  confidence: number;
  extractedFields: ExtractedFieldProvenance[];
  processedAt: string;
  [key: string]: any;
}

export type HumanReviewAction =
  | 'ACCEPT'
  | 'CORRECT'
  | 'RECLASSIFY'
  | 'MARK_DUPLICATE'
  | 'MARK_SUPERSEDED'
  | 'REQUEST_REPLACEMENT'
  | 'ESCALATE'
  | 'REJECT'
  | 'APPROVE';

export interface HumanReviewQueueItem {
  itemId: string;
  documentId: string;
  fileName: string;
  filename?: string;
  category: TaxDocumentCategory;
  aiDetectedCategory: TaxDocumentCategory;
  reason: string;
  reviewReasons: string[];
  flaggedFields: Array<{
    fieldKey: string;
    fieldLabel?: string;
    extractedValue?: unknown;
    confidence: number;
    isMaterialField?: boolean;
  }>;
  status: 'PENDING_REVIEW' | 'IN_REVIEW' | 'ESCALATED' | 'REVIEWED' | 'PENDING' | 'APPROVED' | 'REJECTED' | string;
  createdAt: string;
  [key: string]: any;
}
