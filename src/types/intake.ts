export type USStateCode =
  | 'AL' | 'AK' | 'AZ' | 'AR' | 'CA' | 'CO' | 'CT' | 'DE' | 'DC' | 'FL'
  | 'GA' | 'HI' | 'ID' | 'IL' | 'IN' | 'IA' | 'KS' | 'KY' | 'LA' | 'ME'
  | 'MD' | 'MA' | 'MI' | 'MN' | 'MS' | 'MO' | 'MT' | 'NE' | 'NV' | 'NH'
  | 'NJ' | 'NM' | 'NY' | 'NC' | 'ND' | 'OH' | 'OK' | 'OR' | 'PA' | 'RI'
  | 'SC' | 'SD' | 'TN' | 'TX' | 'UT' | 'VT' | 'VA' | 'WA' | 'WV' | 'WI'
  | 'WY' | string;

export type USEntityType =
  | 'SOLE_PROPRIETORSHIP'
  | 'SINGLE_MEMBER_LLC'
  | 'MULTI_MEMBER_LLC'
  | 'PARTNERSHIP'
  | 'S_CORPORATION'
  | 'C_CORPORATION'
  | 'NONPROFIT'
  | 'TRUST_ESTATE'
  | string;

export interface OwnerOrOfficer {
  id: string;
  fullName: string;
  title?: string;
  role?: string;
  ownershipPercentage: number;
  ssnOrTinMasked?: string;
  email?: string;
  phone?: string;
  address?: string;
  isTaxMattersPartner?: boolean;
  isAuthorizedSigner?: boolean;
  [key: string]: any;
}

export interface FullClientIntakeDossier {
  id?: string;
  clientId: string;
  taxYear?: number;
  legalBusinessName?: string;
  dbaName?: string;
  ein?: string;
  entityType?: USEntityType;
  formationState?: USStateCode;
  primaryOperatingState?: USStateCode;
  businessPhone?: string;
  businessEmail?: string;
  businessAddress?: Record<string, any>;
  ownersAndContacts: OwnerOrOfficer[];
  bankAccounts?: Array<Record<string, any>>;
  accountingPreferences?: Record<string, any>;
  crossBorderFlags?: Record<string, any>;
  financialDocuments?: Array<Record<string, any>>;
  attestation?: Record<string, any>;
  [key: string]: any;
}
