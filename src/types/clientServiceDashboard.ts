export interface ClientServiceCase {
  id: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  stage: number;
  status: string;
  [key: string]: any;
}

export interface ClientServiceRequest {
  id: string;
  caseKey?: string;
  clientId?: string;
  clientName?: string;
  type?: string;
  category?: string;
  status: string;
  priority?: string;
  subject?: string;
  dueDate?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface ClientServiceSnapshot {
  tenantId?: string;
  cases: ClientServiceCase[];
  requests: ClientServiceRequest[];
  threads: Array<Record<string, any>>;
  followUps: Array<Record<string, any>>;
  clients?: Array<Record<string, any>>;
  appointments?: Array<Record<string, any>>;
  summary?: Record<string, any>;
  generatedAt?: string;
  [key: string]: any;
}
