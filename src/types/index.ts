export type UserRole =
  | 'guest'
  | 'client'
  | 'prospective_client'
  | 'accountant'
  | 'bookkeeper'
  | 'reviewer'
  | 'senior_reviewer'
  | 'practice_manager'
  | 'operations'
  | 'client_service'
  | 'founder'
  | 'administrator'
  | 'admin'
  | 'super_admin'
  | 'super_administrator';

export interface User {
  id: string;
  uid?: string;
  email: string;
  name: string;
  role: UserRole;
  status: 'active' | 'pending' | 'disabled' | 'suspended' | 'invited' | string;
  clientId?: string;
  phone?: string;
  companyName?: string;
  company?: string;
  tenantId?: string;
  taxFilingType?: string;
  authorizedClientIds?: string[];
  mfaEnabled?: boolean;
  mfaVerified?: boolean;
  onboardingStatus?: string;
  onboardingCompletedAt?: string;
  createdAt?: string;
  updatedAt?: string;
  lastLoginAt?: string;
}

export interface AuditLog {
  id: string;
  timestamp: string;
  actorId?: string;
  actorName?: string;
  actorEmail?: string;
  actorRole?: string;
  action: string;
  target?: string;
  resource?: string;
  resourceId?: string;
  status?: 'success' | 'denied' | 'error' | string;
  details?: string | Record<string, unknown>;
}

export interface DocumentItem {
  id: string;
  clientId?: string;
  clientName?: string;
  engagementId?: string;
  name?: string;
  fileName?: string;
  fileSize?: string;
  fileType?: string;
  category: string;
  status: 'pending' | 'uploaded' | 'verified' | 'rejected' | 'quarantined' | 'Under Review' | 'Verified' | 'Accepted' | 'Rejected' | string;
  taxYear?: number;
  uploadedAt?: string;
  uploadedBy?: string;
  reviewedAt?: string;
  version?: number;
  sizeBytes?: number;
  mimeType?: string;
  notes?: string;
  isVerified?: boolean;
  verifiedBy?: string;
  sha256Hash?: string;
}

export interface RequiredDocumentChecklistItem {
  id: string;
  requirementId?: string;
  title: string;
  name?: string;
  category: string;
  required: boolean;
  status: 'missing' | 'uploaded' | 'verified' | 'not_applicable' | string;
  description?: string;
  submissionInstructions?: string;
  dueDate?: string;
  formCode?: string;
  formNumber?: string;
  clientId?: string;
  taxYear?: number;
}

export interface Engagement {
  id: string;
  clientId: string;
  clientName?: string;
  title?: string;
  serviceTitle?: string;
  taxYear: number;
  serviceType?: string;
  status: string;
  stageNumber?: number;
  stageLabel?: string;
  progressPercentage?: number;
  progressPercent?: number;
  assignedAccountant?: string;
  assignedReviewer?: string;
  dueDate?: string;
  updatedAt?: string;
}

export interface Appointment {
  id: string;
  clientId?: string;
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
  title?: string;
  serviceType?: string;
  scheduledAt?: string;
  date?: string;
  time?: string;
  timeSlot?: string;
  durationMinutes?: number;
  type?: string;
  mode?: 'video' | 'phone' | 'in_person' | 'virtual' | 'telephone' | 'in_office' | string;
  meetingType?: string;
  meetingLink?: string;
  location?: string;
  status: 'scheduled' | 'completed' | 'cancelled' | 'requested' | 'confirmed' | string;
  accountantId?: string;
  accountantName?: string;
  advisorName?: string;
  staffName?: string;
  requestedFounder?: boolean;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
}

export interface Invoice {
  id: string;
  invoiceId?: string;
  clientId?: string;
  clientName?: string;
  invoiceNumber: string;
  description?: string;
  service?: string;
  amount?: number;
  amountCents?: number;
  currency?: string;
  status: 'draft' | 'issued' | 'paid' | 'overdue' | 'void' | 'refunded' | 'unpaid' | 'pending' | string;
  dueDate: string;
  issuedAt?: string;
  issuedDate?: string;
  paidAt?: string;
}

export interface Message {
  id: string;
  threadId?: string;
  clientId?: string;
  engagementId?: string;
  senderId: string;
  senderName: string;
  senderRole?: string;
  recipientId?: string;
  subject?: string;
  body?: string;
  content?: string;
  createdAt: string;
  timestamp?: string;
  read?: boolean;
  isRead?: boolean;
  isInternalNote?: boolean;
  isInternalOnly?: boolean;
}

export interface AdvisorRequest {
  id: string;
  clientId?: string;
  title: string;
  category: string;
  status: 'open' | 'in_progress' | 'resolved' | string;
  priority?: 'normal' | 'high' | string;
  createdAt: string;
  dueDate?: string;
  notes?: string;
  advisorName?: string;
  taxYear?: number;
  question?: string;
  response?: string;
}

export interface NotificationItem {
  id: string;
  title: string;
  message: string;
  type?: 'info' | 'warning' | 'success' | 'alert' | string;
  timestamp: string;
  isRead: boolean;
  linkTarget?: string;
}

export interface TaxStrategy {
  id: string;
  title: string;
  category?: string;
  summary?: string;
  description?: string;
  codeCitation?: string;
  ircCode?: string;
  potentialSavings?: string;
  status?: string;
}

export type StrategyCategory =
  | 'individuals'
  | 'families'
  | 'self_employed'
  | 'small_business'
  | 's_corp'
  | 'c_corp'
  | 'partnerships'
  | 'real_estate'
  | 'retirement'
  | 'estates_trusts'
  | 'charitable'
  | 'credits_incentives'
  | 'payroll_benefits'
  | 'state_local'
  | 'international'
  | 'year_end';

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
  professionalReviewRequirement: boolean;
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

export interface JobPosting {
  id: string;
  title: string;
  department: string;
  location: string;
  workplace?: string;
  employmentType: string;
  type?: string;
  compensation: string;
  salaryRange?: string;
  summary: string;
  description?: string;
  responsibilities: string[];
  qualifications: string[];
  requirements?: string[];
  benefits?: string[];
  postedAt?: string;
  status?: 'open' | 'closed' | 'draft' | string;
  isActive?: boolean;
}

export interface IndustrySolutionRecord {
  id: string;
  slug: string;
  name: string;
  tagline: string;
  overview: string;
  entityTypes: string[];
  keyForms: string[];
  taxChallenges: string[];
  advisorySolutions: string[];
  bookkeepingFocus: string[];
  complianceNotes?: string;
}

export interface ServicePlan {
  id: string;
  name: string;
  price?: string | number;
  priceLabel: string;
  billingPeriod?: string;
  billingCycle?: string;
  summary: string;
  features: string[];
  highlighted?: boolean;
}
