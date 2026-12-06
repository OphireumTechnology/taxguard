export type TaxDocumentCategory =
  | 'W-2'
  | 'W2'
  | '1099-NEC'
  | '1099_NEC'
  | '1099-INT'
  | '1099_INT'
  | '1099-DIV'
  | '1099_DIV'
  | '1099-B'
  | '1099_B'
  | '1098'
  | 'K-1'
  | 'K1'
  | 'Prior Return'
  | 'PRIOR_RETURN'
  | 'Bank Statement'
  | 'BANK_STATEMENT'
  | 'OTHER'
  | string;

export const CONTROLLED_TAX_CATEGORIES: TaxDocumentCategory[] = [
  'W-2',
  '1099-NEC',
  '1099-INT',
  '1099-DIV',
  '1099-B',
  '1098',
  'K-1',
  'Prior Return',
  'Bank Statement',
  'OTHER',
];

export interface ExtractedFieldProvenance {
  fieldKey: string;
  fieldLabel?: string;
  extractedValue?: unknown;
  value?: unknown;
  confidence: number;
  confidenceTier?: 'HIGH_CONFIDENCE' | 'REVIEW_REQUIRED' | 'LOW_CONFIDENCE' | string;
  isMaterialField?: boolean;
  sourceReference?: string;
  page?: number;
}

export interface DocumentIntelligenceRecord {
  documentId: string;
  aiDetectedCategory: TaxDocumentCategory;
  category?: TaxDocumentCategory;
  classificationConfidence: number;
  confidence?: number;
  classificationConflict?: boolean;
  humanReviewRequired?: boolean;
  ocrState: 'COMPLETED' | 'FAILED' | 'PENDING_OCR' | string;
  ocrArtifact?: {
    pageCount: number;
    engine?: string;
  };
  duplicateDetection: {
    isDuplicate: boolean;
    duplicateType?: string;
    matchedDocumentId?: string;
  };
  versionIntelligence: {
    relationship: 'ORIGINAL' | 'CORRECTED' | 'SUPERSEDED' | string;
    versionNumber: number;
    requiresDownstreamRevalidation?: boolean;
  };
  extractedData?: Record<string, unknown>;
  extractedFields: ExtractedFieldProvenance[];
  status: string;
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
  | string;

export interface HumanReviewQueueItem {
  reviewItemId: string;
  reviewId?: string;
  documentId: string;
  filename: string;
  fileName?: string;
  clientClaimedCategory: string;
  aiDetectedCategory: TaxDocumentCategory;
  reviewReasons: string[];
  flaggedFields: ExtractedFieldProvenance[];
  status: 'PENDING_REVIEW' | 'IN_REVIEW' | 'ESCALATED' | 'REVIEWED' | string;
  reason?: string;
  priority?: 'HIGH' | 'MEDIUM' | 'LOW';
  createdAt: string;
}
