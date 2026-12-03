export type ClientCategory =
  | 'individual'
  | 'self_employed'
  | 'small_business'
  | 'corporation'
  | 'partnership'
  | 'nonprofit'
  | 'trust_estate'
  | string;

export interface ClientOnboardingDossier {
  id?: string;
  clientId?: string;
  status?: string;
  identityContact?: Record<string, any>;
  entityClassification?: {
    clientCategory?: ClientCategory;
    [key: string]: any;
  };
  taxProfile?: Record<string, any>;
  accountingRequirements?: Record<string, any>;
  serviceSelection?: Record<string, any>;
  documentChecklist?: Array<Record<string, any>>;
  consultationPreferences?: {
    serviceRequired?: string;
    [key: string]: any;
  };
  engagementConsent?: Record<string, any>;
  reviewSubmission?: {
    lockedForClient?: boolean;
    submittedAt?: string;
    [key: string]: any;
  };
  [key: string]: any;
}

export interface StaffOnboardingDossier {
  id?: string;
  staffUid?: string;
  status?: string;
  personalContact?: Record<string, any>;
  employmentInfo?: Record<string, any>;
  qualifications?: Record<string, any>;
  specializations?: Record<string, any>;
  jurisdictions?: Record<string, any>;
  securitySetup?: Record<string, any>;
  calendarSetup?: Record<string, any>;
  adminVerification?: Record<string, any>;
  [key: string]: any;
}
