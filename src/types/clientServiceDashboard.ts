export interface ClientServiceCase {
  id: string;
  clientId: string;
  taxYear: number;
  engagementId: string;
  stage: number;
  status: string;
  documents: Record<string, number>;
  [key: string]: any;
}

export interface ClientServiceRequest {
  id: string;
  caseKey: string;
  clientId?: string;
  clientName?: string;
  type?: string;
  priority?: string;
  subject?: string;
  status: string;
  dueDate?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface ClientServiceSnapshot {
  tenantId: string;
  cases: ClientServiceCase[];
  requests: ClientServiceRequest[];
  threads: Array<{ id: string; caseKey?: string; unread: number; [key: string]: any }>;
  followUps: Array<{ id: string; caseKey: string; status: string; dueDate?: string; [key: string]: any }>;
  escalations: Array<{ id: string; caseKey?: string; [key: string]: any }>;
  clients?: Array<Record<string, any>>;
  [key: string]: any;
}
