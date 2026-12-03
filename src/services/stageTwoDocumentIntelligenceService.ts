export const CONTROLLED_TAX_CATEGORIES = [
  'W-2',
  '1099-NEC',
  '1099-MISC',
  '1099-INT',
  '1099-DIV',
  '1099-B',
  '1099-R',
  '1099-K',
  '1098',
  '1098-T',
  '1095-A',
  'Schedule K-1',
  'Prior Year Tax Return',
  'Bank Statement',
  'Profit & Loss',
  'Balance Sheet',
  'Trial Balance',
  'Business Records',
  'Tax Return & Supporting Schedule',
] as const;

export type TaxDocumentCategory = (typeof CONTROLLED_TAX_CATEGORIES)[number] | string;

export type HumanReviewAction =
  | 'ACCEPT'
  | 'CORRECT'
  | 'RECLASSIFY'
  | 'MARK_DUPLICATE'
  | 'MARK_SUPERSEDED'
  | 'REQUEST_REPLACEMENT'
  | 'ESCALATE'
  | 'REJECT';

export interface ExtractedFieldProvenance {
  fieldKey: string;
  fieldLabel: string;
  extractedValue: string | number | null;
  confidence: number;
  confidenceTier: 'HIGH_CONFIDENCE' | 'REVIEW_REQUIRED' | 'LOW_CONFIDENCE';
  isMaterialField: boolean;
  sourceReference?: string;
}

export interface DocumentIntelligenceRecord {
  documentId: string;
  ocrState: 'COMPLETED' | 'PENDING_OCR' | 'FAILED';
  ocrArtifact: {
    pageCount: number;
    engine: string;
    completedAt: string;
  };
  aiDetectedCategory: TaxDocumentCategory;
  classificationConfidence: number;
  classificationConflict: boolean;
  humanReviewRequired: boolean;
  duplicateDetection: {
    isDuplicate: boolean;
    duplicateType: 'NONE' | 'EXACT_HASH' | 'SEMANTIC';
    matchedDocumentId?: string;
  };
  versionIntelligence: {
    versionNumber: number;
    relationship: 'ORIGINAL' | 'CORRECTED' | 'SUPERSEDED';
    requiresDownstreamRevalidation: boolean;
  };
  extractedData: {
    documentType: TaxDocumentCategory;
    [key: string]: ExtractedFieldProvenance | TaxDocumentCategory | unknown;
  };
}

export interface HumanReviewQueueItem {
  reviewItemId: string;
  documentId: string;
  clientId: string;
  taxYear: number;
  filename: string;
  clientClaimedCategory: string;
  aiDetectedCategory: TaxDocumentCategory;
  reviewReasons: Array<
    | 'CATEGORY_CONFLICT'
    | 'LOW_CONFIDENCE_MATERIAL_FIELD'
    | 'DUPLICATE_SUSPECTED'
    | 'VERSION_REVIEW'
  >;
  flaggedFields: ExtractedFieldProvenance[];
  status: 'PENDING_REVIEW' | 'IN_REVIEW' | 'ESCALATED' | 'REVIEWED' | 'REJECTED';
  reviewedBy?: string;
  reviewedAt?: string;
  justification?: string;
}
