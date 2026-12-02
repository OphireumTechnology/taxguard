export type USEntityType =
  | 'individual'
  | 'sole_proprietor'
  | 'sole_proprietorship'
  | 'llc'
  | 'scorp'
  | 'ccorp'
  | 'partnership'
  | 'trust'
  | 'nonprofit';

export type USStateCode = string;

export interface OwnerOrOfficer {
  id?: string;
  fullName: string;
  title?: string;
  ownershipPercent?: number;
  ssnLast4?: string;
  isManagingMember?: boolean;
  [key: string]: any;
}

export interface FullClientIntakeDossier {
  id?: string;
  clientId?: string;
  taxYear?: number;
  entityType: USEntityType;
  legalName?: string;
  dbaName?: string;
  einOrSsn?: string;
  stateOfFormation?: USStateCode;
  operatingStates?: USStateCode[];
  owners?: OwnerOrOfficer[];
  hasEmployees?: boolean;
  hasContractors?: boolean;
  hasRealEstate?: boolean;
  hasForeignAccounts?: boolean;
  accountingMethod?: 'cash' | 'accrual' | 'hybrid';
  accountingSoftware?: string;
  [key: string]: any;
}

export interface GovernedResearchRule {
  id: string;
  entityType: string;
  taxYear: number;
  jurisdictionLevel: 'federal' | 'state' | 'local';
  jurisdictionCode: string;
  triggerCondition: string;
  requiredDocumentName: string;
  documentCategory: string;
  officialSourceCitation: string;
  sourceUrl: string;
  dateLastVerified: string;
  professionalApprover: string;
  ruleVersion: string;
  [key: string]: any;
}

export interface AccountingStagingRecord {
  id: string;
  clientId?: string;
  accountName?: string;
  category?: string;
  amount?: number;
  status?: string;
  [key: string]: any;
}
