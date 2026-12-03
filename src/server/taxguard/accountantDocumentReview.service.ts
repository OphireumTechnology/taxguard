export interface ReviewItemDetails {
  id: string;
  documentId?: string;
  fileName?: string;
  category?: string;
  status: string;
  taxYear?: number;
  notes?: string;
  reviewedBy?: string;
  reviewedAt?: string;
  [key: string]: any;
}

export interface ClientCaseRequestRecord {
  id: string;
  clientId?: string;
  caseId?: string;
  title: string;
  description?: string;
  status: string;
  dueDate?: string;
  createdAt?: string;
  [key: string]: any;
}
