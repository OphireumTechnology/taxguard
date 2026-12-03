export type USEntityType =
  | 'individual'
  | 'sole_proprietor'
  | 'single_member_llc'
  | 'partnership'
  | 'multi_member_llc'
  | 's_corporation'
  | 'c_corporation'
  | 'trust_estate'
  | 'nonprofit'
  | 'all'
  | string;

export type USStateCode = string;

export interface OwnerOrOfficer {
  id?: string;
  name: string;
  title?: string;
  ownershipPercent?: number;
  ssnLast4?: string;
  email?: string;
  [key: string]: any;
}

export interface FullClientIntakeDossier {
  id?: string;
  clientId?: string;
  taxYear?: number;
  entityType?: USEntityType;
  legalName?: string;
  dbaName?: string;
  ein?: string;
  primaryState?: USStateCode;
  additionalStates?: USStateCode[];
  owners?: OwnerOrOfficer[];
  status?: string;
  [key: string]: any;
}

export interface GovernedResearchRule {
  id: string;
  entityType: USEntityType;
  taxYear: number;
  jurisdictionLevel: 'federal' | 'state' | 'local' | string;
  jurisdictionCode: string;
  triggerCondition: string;
  requiredDocumentName: string;
  documentCategory: string;
  officialSourceCitation: string;
  sourceUrl?: string;
  dateLastVerified?: string;
  professionalApprover?: string;
  ruleVersion?: string;
  [key: string]: any;
}

export interface AccountingStagingRecord {
  id: string;
  clientId?: string;
  taxYear?: number;
  accountCode?: string;
  accountName?: string;
  category?: string;
  amount?: number;
  status?: string;
  sourceDocumentId?: string;
  [key: string]: any;
}
