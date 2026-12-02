export interface ReviewExtractedField {
  fieldId: string;
  fieldLabel: string;
  proposedValue: unknown;
  verifiedValue?: unknown;
  correctionReason?: string;
  confidence: number;
  key?: string;
  label?: string;
  value?: string;
  [key: string]: any;
}

export interface ReviewItemDetails {
  id: string;
  documentId: string;
  fileName: string;
  category?: string;
  status: string;
  notes?: string;
  extractedFields?: ReviewExtractedField[];
  [key: string]: any;
}

export interface ClientCaseRequestRecord {
  id: string;
  clientId: string;
  title: string;
  description?: string;
  status: string;
  dueDate?: string;
  createdAt?: string;
  [key: string]: any;
}
