export type ClientCategory =
  | 'individual'
  | 'self_employed'
  | 'small_business'
  | 'corporate'
  | 'trust_estate'
  | 'nonprofit'
  | string;

export interface OnboardingAddress {
  street: string;
  unit?: string;
  city: string;
  state: string;
  zip: string;
  country?: string;
}

export interface OnboardingChecklistItem {
  id?: string;
  requirementId: string;
  title: string;
  name?: string;
  description?: string;
  category?: string;
  status: string;
  required?: boolean;
  uploadedAt?: string;
}

export interface ClientOnboardingDossier {
  id?: string;
  clientId?: string;
  clientCategory: ClientCategory;
  status: string;
  percentComplete: number;
  firstName?: string;
  lastName?: string;
  email?: string;
  phone?: string;
  businessName?: string;
  entityType?: string;
  filingStatus?: string;
  taxYear: number;
  stateCode?: string;
  completedSteps: string[];
  submittedAt?: string;
  identityContact: {
    legalFirstName: string;
    legalMiddleName?: string;
    legalLastName: string;
    preferredName?: string;
    email: string;
    mobilePhone: string;
    preferredChannel?: string;
    preferredLanguage?: string;
    timeZone?: string;
    residentialAddress: OnboardingAddress;
  };
  entityClassification: {
    isBusiness: boolean;
    entityType: string;
    legalEntityName?: string;
    dbaName?: string;
    formationState?: string;
    dateEstablished?: string;
    numberOfEmployees?: number | string;
  };
  taxProfile: {
    requestedTaxYear: number;
    filingStatus: string;
    incomeCategories: string[];
    foreignIncomeOrAccounts: boolean;
    hasIrsOrStateNotices: boolean;
  };
  accountingRequirements: {
    accountingSoftware?: string;
    frequency?: string;
    bankReconciliationRequired?: boolean;
    payrollSupportRequired?: boolean;
  };
  serviceSelection: {
    selectedServices: string[];
  };
  documentChecklist: OnboardingChecklistItem[];
  consultationPreferences: {
    serviceRequired?: string;
    meetingType?: string;
    selectedDate?: string;
    selectedSlot?: string;
    specificStaffId?: string;
  };
  engagementConsent: {
    electronicSignatureName?: string;
    policyVersion?: string;
    signatureTimestamp?: string;
    agreed?: boolean;
  };
  reviewSubmission?: {
    lockedForClient?: boolean;
    submittedAt?: string;
    reviewedBy?: string;
  };
  [key: string]: any;
}
