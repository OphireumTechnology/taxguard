export interface PracticeManagerCase {
  id: string;
  caseId?: string;
  clientId: string;
  engagementId?: string;
  clientName?: string;
  taxYear: number;
  stage: number;
  status: string;
  owners: string[];
  dueDates: string[];
  waiting?: boolean;
  review?: boolean;
  updatedAt?: string;
  assignedAccountantId?: string;
  assignedAccountantName?: string;
  assignedReviewerId?: string;
  dueDate?: string;
  priority?: string;
  [key: string]: any;
}

export interface PracticeManagerStaffMember {
  id: string;
  role: string;
  name?: string;
  email?: string;
  [key: string]: any;
}

export interface PracticeManagerSnapshot {
  cases: PracticeManagerCase[];
  staff: PracticeManagerStaffMember[];
  deadlines: Array<Record<string, any>>;
  workload?: Array<Record<string, any>>;
  escalations?: Array<Record<string, any>>;
  summary?: Record<string, any>;
  generatedAt?: string;
  [key: string]: any;
}
