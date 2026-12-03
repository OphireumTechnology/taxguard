export type UserRole =
  | 'guest'
  | 'client'
  | 'bookkeeper'
  | 'accountant'
  | 'senior_reviewer'
  | 'reviewer'
  | 'client_service'
  | 'practice_manager'
  | 'administrator'
  | 'founder'
  | 'super_admin'
  | string;

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: 'active' | 'pending_approval' | 'suspended' | 'disabled' | 'deactivated' | string;
  tenantId?: string;
  clientId?: string;
  onboardingStatus?: string;
  onboardingCompletedAt?: string;
  mfaEnabled?: boolean;
  phone?: string;
  verified?: boolean;
  [key: string]: any;
}

export interface ServicePlan {
  id: string;
  name: string;
  tagline: string;
  price: number;
  billingPeriod: 'monthly' | 'one-time' | 'annual' | string;
  idealFor: string;
  description: string;
  features: string[];
  isPopular?: boolean;
}

export interface JobPosting {
  id: string;
  title: string;
  department: string;
  type: string;
  workplace: string;
  location: string;
  salaryRange: string;
  description: string;
  responsibilities: string[];
  requirements: string[];
  status: 'open' | 'closed' | string;
  isActive?: boolean;
}

export type StrategyCategory =
  | 'individuals'
  | 'families'
  | 'self_employed'
  | 'small_businesses'
  | 's_corporations'
  | 'c_corporations'
  | 'partnerships'
  | 'real_estate'
  | 'retirement'
  | 'estates_trusts'
  | 'charitable_planning'
  | 'payroll_benefits'
  | 'credits_incentives'
  | 'state_local_tax'
  | 'international'
  | 'year_end_planning';

export interface TaxStrategyRecord {
  id: string;
  strategyName: string;
  category: StrategyCategory;
  plainLanguageSummary: string;
  eligibleTaxpayerType: string;
  taxObjective: string;
  applicableTaxYear: string;
  jurisdiction: string;
  requiredDocuments: string[];
  workflowChecklist: Array<{ id: string; step: string; requiredRole: string }>;
  potentialBenefits: string[];
  materialRisksAndLimitations: string[];
  officialAuthority: {
    title: string;
    codeCitation: string;
    url: string;
  };
  status: 'draft' | 'under_review' | 'approved' | 'active' | 'archived';
  assignedProfessional: string;
  clientSuitabilityAssessment: string;
  professionalReviewRequirement: boolean | string;
  approvalHistory: Array<{
    version: string;
    approvedBy: string;
    approvedDate: string;
    notes: string;
  }>;
  expirationDate: string;
  lastReviewedDate: string;
  version: string;
}

export interface TaxStrategy {
  id: string;
  title: string;
  ircCode: string;
  potentialSavings: string;
  status: 'active' | 'in_progress' | 'recommended' | string;
  description: string;
}

export interface IndustrySolutionRecord {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  description: string;
  keyChallenges: string[];
  strategicSolutions: string[];
  applicableForms: string[];
  recommendedServicePlan: string;
  clientCaseExample: string;
}

export interface AuditLog {
  id: string;
  actorId?: string;
  actorEmail?: string;
  actorRole?: string;
  action: string;
  entityType?: string;
  entityId?: string;
  details?: string;
  createdAt: string;
  timestamp?: string;
  [key: string]: any;
}

export interface DocumentItem {
  id: string;
  fileName: string;
  name?: string;
  category: string;
  taxYear: number;
  status: string;
  uploadedAt?: string;
  createdAt?: string;
  sizeBytes?: number;
  mimeType?: string;
  [key: string]: any;
}

export interface RequiredDocumentChecklistItem {
  id: string;
  title: string;
  category: string;
  status: string;
  required?: boolean;
  taxYear?: number;
  [key: string]: any;
}

export interface Engagement {
  id: string;
  clientId?: string;
  taxYear: number;
  returnType?: string;
  filingStatus?: string;
  status: string;
  activeStage?: number;
  updatedAt?: string;
  [key: string]: any;
}

export interface Invoice {
  id: string;
  invoiceNumber?: string;
  status: string;
  totalCents?: number;
  balanceDueCents?: number;
  amount?: number;
  dueDate?: string;
  issuedAt?: string;
  [key: string]: any;
}

export interface Message {
  id: string;
  threadId?: string;
  content: string;
  senderName?: string;
  senderRole?: string;
  createdAt?: string;
  timestamp?: string;
  read?: boolean;
  [key: string]: any;
}

export interface Appointment {
  id: string;
  title?: string;
  category?: string;
  mode?: string;
  status: string;
  scheduledAt?: string;
  startsAt?: string;
  endsAt?: string;
  timezone?: string;
  clientId?: string;
  staffId?: string;
  [key: string]: any;
}

export interface AdvisorRequest {
  id: string;
  title?: string;
  subject?: string;
  description?: string;
  status: string;
  priority?: string;
  taxYear?: number;
  dueDate?: string;
  createdAt?: string;
  [key: string]: any;
}
