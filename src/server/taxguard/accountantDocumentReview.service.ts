export interface ExtractedReviewField {
  fieldId: string;
  fieldLabel: string;
  sourceValue?: string | number | null;
  proposedValue: string | number | null;
  correctedValue?: string | number | null;
  verifiedValue?: string | number | null;
  confidence: number;
  correctionReason?: string;
}

export interface ReviewItemException {
  exceptionId: string;
  title: string;
  status: 'OPEN' | 'RESOLVED' | 'WAIVED';
  description?: string;
}

export interface ReviewItemDetails {
  documentId: string;
  clientId: string;
  clientName: string;
  taxYear: number;
  fileName: string;
  fileSizeBytes: number;
  mimeType: string;
  sha256: string;
  proposedCategory: string;
  status: 'PENDING_REVIEW' | 'IN_REVIEW' | 'VERIFIED' | 'REJECTED';
  version: number;
  extractedFields: ExtractedReviewField[];
  exceptions: ReviewItemException[];
}

export interface ClientCaseRequestRecord {
  requestId: string;
  clientId: string;
  taxYear: number;
  title: string;
  message: string;
  status: 'OPEN' | 'CLIENT_RESPONDED' | 'RESOLVED' | 'CANCELLED';
  clientResponse?: string;
  clientRespondedAt?: string;
  createdByName: string;
  createdAt: string;
}
