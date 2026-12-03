export type UserRole =
  | 'guest'
  | 'prospective_client'
  | 'client'
  | 'preparer'
  | 'accountant'
  | 'bookkeeper'
  | 'reviewer'
  | 'senior_reviewer'
  | 'operations'
  | 'practice_manager'
  | 'recruiter'
  | 'admin'
  | 'administrator'
  | 'founder'
  | 'super_admin'
  | 'super_administrator';

export type DocumentStatus = string;
export type EngagementStatus = string;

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

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  status: 'active' | 'inactive' | 'suspended' | 'pending' | string;
  phone?: string;
  companyName?: string;
  company?: string;
  clientType?: 'individual' | 'business' | string;
  clientId?: string;
  tenantId?: string;
  title?: string;
  credentials?: string[];
  mfaEnabled?: boolean;
  isVerified?: boolean;
  assignedAccountantId?: string;
  assignedReviewerId?: string;
  authorizedClientIds?: string[];
  onboardingStatus?: string;
  onboardingStep?: number;
  onboardingCompletedAt?: string;
  filingStatus?: string;
  taxYear?: number;
  state?: string;
  address?: string;
  createdAt?: string;
  updatedAt?: string;
  lastLoginAt?: string;
  [key: string]: any;
}

export interface Engagement {
  id: string;
  clientId?: string;
  taxYear?: number;
  type?: string;
  entityType?: string;
  status: EngagementStatus;
  stage?: number;
  assignedAccountantId?: string;
  assignedReviewerId?: string;
  progress?: number;
  dueDate?: string;
  filingDeadline?: string;
  estimatedRefund?: number;
  estimatedTaxDue?: number;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface DocumentItem {
  id: string;
  clientId?: string;
  engagementId?: string;
  name?: string;
  fileName?: string;
  category?: string;
  documentType?: string;
  taxYear?: number;
  status: DocumentStatus;
  size?: number | string;
  fileSize?: string;
  mimeType?: string;
  uploadedAt?: string;
  uploadedBy?: string;
  storagePath?: string;
  notes?: string;
  [key: string]: any;
}

export interface RequiredDocumentChecklistItem {
  id: string;
  name?: string;
  title?: string;
  category?: string;
  description?: string;
  required?: boolean;
  status: string;
  taxYear?: number;
  documentId?: string;
  [key: string]: any;
}

export interface Appointment {
  id: string;
  clientId?: string;
  advisorId?: string;
  advisorName?: string;
  title?: string;
  topic?: string;
  date?: string;
  startTime?: string;
  endTime?: string;
  scheduledAt?: string;
  timezone?: string;
  mode?: string;
  status: string;
  meetingUrl?: string;
  notes?: string;
  [key: string]: any;
}

export interface ServicePlan {
  id: string;
  name: string;
  category?: string;
  tagline?: string;
  description: string;
  price: number;
  billingCycle?: string;
  priceLabel?: string;
  features: string[];
  popular?: boolean;
  recommended?: boolean;
  ctaLabel?: string;
  [key: string]: any;
}

export interface Invoice {
  id: string;
  invoiceNumber?: string;
  clientId?: string;
  amount: number;
  amountDue?: number;
  amountPaid?: number;
  currency?: string;
  status: string;
  dueDate?: string;
  issuedAt?: string;
  paidAt?: string;
  description?: string;
  lineItems?: Array<{ description: string; quantity?: number; unitPrice?: number; amount: number }>;
  [key: string]: any;
}

export interface AccountingConnection {
  id: string;
  clientId?: string;
  provider: string;
  status: string;
  lastSyncedAt?: string;
  accountName?: string;
  [key: string]: any;
}

export interface Message {
  id: string;
  threadId?: string;
  clientId?: string;
  senderId?: string;
  senderName?: string;
  senderRole?: string;
  recipientId?: string;
  subject?: string;
  body?: string;
  content?: string;
  createdAt?: string;
  timestamp?: string;
  isRead?: boolean;
  [key: string]: any;
}

export interface JobPosting {
  id: string;
  title: string;
  department: string;
  location: string;
  type: string;
  salaryRange?: string;
  status?: string;
  summary?: string;
  description: string;
  responsibilities?: string[];
  requirements?: string[];
  qualifications?: string[];
  benefits?: string[];
  postedDate?: string;
  [key: string]: any;
}

export type JobListing = JobPosting;

export interface Applicant {
  id: string;
  jobId: string;
  jobTitle?: string;
  name?: string;
  fullName?: string;
  email: string;
  phone?: string;
  resumeUrl?: string;
  resumeFileName?: string;
  coverLetter?: string;
  linkedinUrl?: string;
  yearsExperience?: number;
  status: string;
  appliedDate?: string;
  appliedAt?: string;
  [key: string]: any;
}

export interface JobApplication {
  jobId: string;
  fullName?: string;
  name?: string;
  email: string;
  phone?: string;
  coverLetter?: string;
  resumeName?: string;
  linkedinUrl?: string;
  [key: string]: any;
}

export interface JobApplicationResult {
  success: boolean;
  applicationId?: string;
  applicantId?: string;
  message?: string;
  error?: string;
  [key: string]: any;
}

export interface AuditLog {
  id: string;
  action: string;
  actorId?: string;
  actorName?: string;
  actorRole?: string;
  userId?: string;
  userRole?: string;
  resource?: string;
  resourceId?: string;
  details?: string;
  timestamp: string;
  ipAddress?: string;
  severity?: string;
  [key: string]: any;
}

export interface OnboardingState {
  id?: string;
  clientId?: string;
  currentStep?: number;
  completedSteps?: number[];
  status?: string;
  data?: Record<string, any>;
  [key: string]: any;
}

export interface LegalCoordinationRecord {
  id: string;
  clientId?: string;
  matterType?: string;
  status: string;
  notes?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface SecurityTestResult {
  id: string;
  name: string;
  category?: string;
  status: string;
  details?: string;
  timestamp?: string;
  [key: string]: any;
}

export interface ServicePlanUpdateResult {
  success: boolean;
  plan?: ServicePlan;
  message?: string;
  error?: string;
  [key: string]: any;
}

export interface UserStatusUpdateResult {
  success: boolean;
  user?: User;
  message?: string;
  error?: string;
  [key: string]: any;
}

export interface ClientReassignmentResult {
  success: boolean;
  message?: string;
  error?: string;
  [key: string]: any;
}

export interface AdvisorRequest {
  id: string;
  title: string;
  description?: string;
  category?: string;
  priority?: string;
  status: string;
  dueDate?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface TaxStrategy {
  id: string;
  title?: string;
  strategyName?: string;
  category?: string;
  summary?: string;
  description?: string;
  estimatedSavings?: string | number;
  status?: string;
  applicability?: string;
  [key: string]: any;
}

export interface TaxStrategyRecord {
  id: string;
  slug?: string;
  title?: string;
  strategyName?: string;
  category: StrategyCategory;
  plainLanguageSummary?: string;
  shortDescription?: string;
  summary?: string;
  description?: string;
  whoItHelps?: string[];
  keyBenefits?: string[];
  requirements?: string[];
  ircReferences?: string[];
  ircCitation?: string;
  forms?: string[];
  estimatedImpact?: string;
  complexity?: string;
  [key: string]: any;
}

export interface IndustrySolutionRecord {
  id: string;
  name: string;
  slug: string;
  tagline: string;
  description: string;
  keyChallenges: string[];
  strategicSolutions: string[];
  applicableForms: string[];
  recommendedServicePlan: string;
  clientCaseExample?: string;
  [key: string]: any;
}
