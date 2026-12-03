export type ClientCategory =
  | 'individual'
  | 'business'
  | 's_corp'
  | 'c_corp'
  | 'partnership'
  | 'trust'
  | 'nonprofit'
  | string;

export interface ClientOnboardingDossier {
  id?: string;
  clientId?: string;
  category?: ClientCategory;
  fullName?: string;
  email?: string;
  phone?: string;
  companyName?: string;
  taxYear?: number;
  filingStatus?: string;
  stateOfResidence?: string;
  status?: string;
  completedSteps?: number[];
  [key: string]: any;
}

export interface StaffOnboardingDossier {
  id?: string;
  staffId?: string;
  fullName?: string;
  email?: string;
  role?: string;
  credentials?: string[];
  ptin?: string;
  licenseNumber?: string;
  licenseState?: string;
  status?: string;
  [key: string]: any;
}
