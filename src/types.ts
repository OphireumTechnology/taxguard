export type UserRole =
  | 'client'
  | 'prospective_client'
  | 'accountant'
  | 'preparer'
  | 'bookkeeper'
  | 'reviewer'
  | 'senior_reviewer'
  | 'practice_manager'
  | 'operations'
  | 'recruiter'
  | 'founder'
  | 'admin'
  | 'administrator'
  | 'super_admin'
  | 'super_administrator';

export type DocumentStatus =
  | 'requested'
  | 'pending'
  | 'pending_review'
  | 'uploaded'
  | 'scanning'
  | 'needs_review'
  | 'needs_correction'
  | 'client_action_required'
  | 'accountant_reviewing'
  | 'verified'
  | 'accepted'
  | 'approved'
  | 'rejected'
  | 'archived';

export type EngagementStatus =
  | 'intake'
  | 'document_collection'
  | 'in_preparation'
  | 'in_progress'
  | 'on_hold'
  | 'under_review'
  | 'awaiting_signature'
  | 'completed'
  | 'filed'
  | 'delivered'
  | 'archived';

export interface User {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  phone?: string;
  companyName?: string;
  company?: string;
  clientType?: 'individual' | 'business' | 'trust' | 'nonprofit';
  clientId?: string;
  tenantId?: string;
  title?: string;
  credentials?: string[];
  mfaEnabled?: boolean;
  status: 'active' | 'pending' | 'disabled' | 'suspended';
  isVerified?: boolean;
  assignedAccountantId?: string;
  assignedReviewerId?: string;
  authorizedClientIds?: string[];
  onboardingStatus?: string;
  onboardingStep?: number;
  onboardingCompletedAt?: string;
  taxFilingType?: string;
  createdAt?: string;
  updatedAt?: string;
  lastLoginAt?: string;
  [key: string]: any;
}

export interface EngagementTask {
  id: string;
  title: string;
  completed: boolean;
  requiredRole: string;
  dueDate?: string;
}

export interface Engagement {
  id: string;
  clientId: string;
  clientName?: string;
  businessName?: string;
  taxYear: number;
  serviceType?: string;
  serviceTitle: string;
  status: EngagementStatus;
  priority?: 'low' | 'normal' | 'high' | 'urgent';
  assignedAccountantId?: string;
  assignedAccountantName?: string;
  reviewerId?: string;
  reviewerName?: string;
  dueDate?: string;
  progressPercent?: number;
  internalNotes?: string;
  clientNotes?: string;
  createdAt?: string;
  updatedAt?: string;
  tasks?: EngagementTask[];
  [key: string]: any;
}

export interface ExtractedDocumentField {
  key: string;
  label: string;
  value: string;
  confidence?: number;
  reviewed?: boolean;
  needsAttention?: boolean;
  [key: string]: any;
}

export interface DocumentItem {
  id: string;
  clientId: string;
  clientName?: string;
  fileName: string;
  fileSize?: string;
  fileType?: string;
  category: string;
  taxYear: number;
  status: DocumentStatus;
  uploadedAt: string;
  uploadedBy?: string;
  version?: number;
  description?: string;
  isAiProcessed?: boolean;
  ocrConfidence?: number;
  isEncrypted?: boolean;
  extractedData?: ExtractedDocumentField[];
  reviewedBy?: string;
  reviewedAt?: string;
  storageKey?: string;
  [key: string]: any;
}

export interface RequiredDocumentChecklistItem {
  id: string;
  title: string;
  category: string;
  description?: string;
  required: boolean;
  status:
    | 'missing'
    | 'requested'
    | 'uploaded'
    | 'verified'
    | 'accepted'
    | 'completed'
    | 'not_applicable';
  taxYear?: number;
  documentId?: string;
  [key: string]: any;
}

export interface Appointment {
  id: string;
  clientId: string;
  clientName: string;
  clientEmail?: string;
  clientPhone?: string;
  serviceType: string;
  accountantId?: string;
  accountantName?: string;
  requestedFounder?: boolean;
  date: string;
  timeSlot: string;
  type: 'virtual' | 'phone' | 'in_office';
  status: 'pending' | 'confirmed' | 'completed' | 'cancelled' | 'no_show';
  meetingLink?: string;
  location?: string;
  notes?: string;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

export interface ServicePlan {
  id: string;
  name: string;
  tagline: string;
  price: number;
  billingPeriod: 'one_time' | 'monthly' | 'annual';
  isPopular?: boolean;
  description: string;
  idealFor?: string;
  features: string[];
  [key: string]: any;
}

export interface Invoice {
  id: string;
  invoiceNumber: string;
  clientId: string;
  clientName?: string;
  servicePlanId?: string;
  description: string;
  amount: number;
  currency: string;
  status: 'draft' | 'pending' | 'unpaid' | 'paid' | 'overdue' | 'void' | 'refunded';
  issuedDate?: string;
  dueDate?: string;
  paidAt?: string;
  paymentMethod?: string;
  [key: string]: any;
}

export interface AccountingConnection {
  id: string;
  clientId: string;
  provider: string;
  providerName: string;
  companyName?: string;
  status: 'connected' | 'disconnected' | 'error';
  lastSyncedAt?: string;
  syncScope?: string[];
  syncHealth?: 'healthy' | 'warning' | 'error';
  totalTransactionsSynced?: number;
  [key: string]: any;
}

export interface Message {
  id: string;
  senderId: string;
  senderName: string;
  senderRole: string;
  recipientId?: string;
  engagementId?: string;
  content: string;
  timestamp: string;
  isInternalOnly?: boolean;
  isRead?: boolean;
  [key: string]: any;
}

export interface JobListing {
  id: string;
  title: string;
  department: string;
  location: string;
  type: string;
  workplace: string;
  description: string;
  responsibilities: string[];
  requirements: string[];
  benefits: string[];
  isActive: boolean;
  status: 'open' | 'closed' | 'draft';
  salaryRange?: string;
  postedDate?: string;
  closingDate?: string;
  [key: string]: any;
}

export type JobPosting = JobListing;

export interface Applicant {
  id: string;
  jobId: string;
  jobTitle: string;
  fullName: string;
  email: string;
  phone?: string;
  linkedinUrl?: string;
  yearsExperience?: number;
  resumeFileName?: string;
  coverLetter?: string;
  status: 'submitted' | 'screening' | 'interview' | 'offer' | 'rejected' | 'hired';
  appliedDate?: string;
  appliedAt?: string;
  notes?: string;
  rating?: number;
  [key: string]: any;
}

export interface JobApplication {
  jobId: string;
  jobTitle?: string;
  fullName: string;
  email: string;
  phone?: string;
  linkedinUrl?: string;
  yearsExperience?: number;
  coverLetter?: string;
  resumeFileName?: string;
  [key: string]: any;
}

export interface JobApplicationResult {
  success: boolean;
  applicantId?: string;
  applicant?: Applicant;
  message?: string;
  error?: string;
}

export interface AuditLog {
  id: string;
  userId: string;
  userName: string;
  userRole: string;
  action: string;
  resource: string;
  details: string;
  ipAddress?: string;
  timestamp: string;
  severity?: 'info' | 'warning' | 'critical';
  [key: string]: any;
}

export interface OnboardingState {
  clientId?: string;
  currentStep: number;
  completedSteps: number[];
  status: string;
  data?: Record<string, any>;
  updatedAt?: string;
  [key: string]: any;
}

export interface LegalCoordinationRecord {
  id: string;
  clientId: string;
  matterType: string;
  attorneyName?: string;
  status: string;
  notes?: string;
  updatedAt?: string;
}

export interface SecurityTestResult {
  id: string;
  name: string;
  passed: boolean;
  details?: string;
  executedAt: string;
}

export interface ServicePlanUpdateResult {
  success: boolean;
  plan?: ServicePlan;
  message?: string;
  error?: string;
}

export interface UserStatusUpdateResult {
  success: boolean;
  user?: User;
  message?: string;
  error?: string;
}

export interface ClientReassignmentResult {
  success: boolean;
  client?: User;
  message?: string;
  error?: string;
}

export interface AdvisorRequest {
  id: string;
  clientId?: string;
  advisorName?: string;
  taxYear?: number;
  subject?: string;
  question?: string;
  category?: string;
  message?: string;
  status: 'open' | 'in_progress' | 'resolved' | 'answered';
  createdAt: string;
  updatedAt?: string;
  response?: string;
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
  clientCaseExample: string;
  [key: string]: any;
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
  title?: string;
  ircCode?: string;
  potentialSavings?: string;
  description?: string;
  strategyName: string;
  category: StrategyCategory;
  plainLanguageSummary: string;
  eligibleTaxpayerType: string;
  taxObjective: string;
  applicableTaxYear: string;
  jurisdiction: string;
  requiredDocuments: string[];
  workflowChecklist?: Array<{ id: string; step: string; requiredRole: string }>;
  potentialBenefits: string[];
  materialRisksAndLimitations: string[];
  officialAuthority: {
    title: string;
    codeCitation: string;
    url: string;
  };
  status: 'active' | 'draft' | 'archived' | 'approved' | 'under_review';
  assignedProfessional?: string;
  clientSuitabilityAssessment?: string;
  professionalReviewRequirement?: boolean;
  approvalHistory?: Array<{
    version: string;
    approvedBy: string;
    approvedDate: string;
    notes: string;
  }>;
  expirationDate?: string;
  lastReviewedDate?: string;
  version?: string;
  [key: string]: any;
}

export interface TaxStrategy {
  id: string;
  title?: string;
  ircCode?: string;
  potentialSavings?: string;
  description?: string;
  status: 'active' | 'draft' | 'archived' | 'in_progress' | 'recommended' | 'approved' | 'under_review';
  [key: string]: any;
}
