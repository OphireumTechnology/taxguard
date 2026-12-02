export type ClientCategory = 'individual' | 'business' | 'trust' | 'nonprofit';

export interface ClientOnboardingDossier {
  clientId?: string;
  category: ClientCategory;
  fullName?: string;
  email?: string;
  phone?: string;
  businessName?: string;
  entityType?: string;
  taxYear?: number;
  [key: string]: any;
}

export interface StaffOnboardingDossier {
  staffId?: string;
  fullName?: string;
  email?: string;
  role?: string;
  ptin?: string;
  credentials?: string[];
  [key: string]: any;
}
