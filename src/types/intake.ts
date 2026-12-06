export type USEntityType =
  | 'individual'
  | 'sole_proprietor'
  | 'single_member_llc'
  | 'multi_member_llc'
  | 's_corp'
  | 'c_corp'
  | 'partnership'
  | 'trust_estate'
  | 'nonprofit'
  | string;

export type USStateCode = string;

export interface OwnerOrOfficer {
  id: string;
  fullName: string;
  legalName?: string;
  title: string;
  role?: string;
  ownershipPercent?: number;
  ownershipPercentage: number;
  ssnOrEinLast4?: string;
  maskedSsnOrTin?: string;
  tinLast4?: string;
  email?: string;
  phone?: string;
  isUsResident?: boolean;
  isBoiBeneficialOwner?: boolean;
  isAuthorizedSigner?: boolean;
  isAuthorizedSignatory?: boolean;
}

export interface FullClientIntakeDossier {
  id?: string;
  clientId: string;
  clientType?: 'individual' | 'business' | string;
  entityType: USEntityType;
  legalName?: string;
  legalBusinessName: string;
  dbaName?: string;
  einOrSsnLast4?: string;
  stateOfFormation?: USStateCode;
  primaryEmail?: string;
  primaryPhone?: string;
  addressLine1?: string;
  city?: string;
  state?: USStateCode;
  postalCode?: string;
  assignedAccountantName?: string;
  primaryJurisdiction?: string;
  currentSectionStep?: number;
  percentComplete: number;
  taxYear: number;
  owners?: OwnerOrOfficer[];
  ownersAndContacts: OwnerOrOfficer[];
  businessProfile: {
    legalBusinessName: string;
    tradeNameDba?: string;
    entityType: USEntityType;
    einMasked: string;
    formationDate?: string;
    formationState?: USStateCode;
    email?: string;
    phoneUs?: string;
    primaryActivityDescription?: string;
    businessAddress: {
      street: string;
      city: string;
      state: USStateCode;
      zip: string;
    };
  };
  jurisdictions: {
    residentState: USStateCode;
    statesOfOperation: USStateCode[];
    localJurisdictions: string[];
  };
  entitySpecificDetails?: {
    sCorp?: {
      distributionsPaid?: number | string;
      officerW2CompensationPaid?: number | string;
      form1120sFilingRequired?: boolean;
      hasShareholderLoans?: boolean;
      statePtetElectionMade?: boolean;
    };
    soleProprietor?: {
      businessName?: string;
      principalActivity?: string;
      businessMileage?: number | string;
      mileageMethod?: string;
      inventoryAtYearEnd?: number;
      homeOfficeDeductionClaimed?: boolean;
    };
    [key: string]: any;
  };
  accountingSetup: {
    accountingMethod: string;
    currentSoftware: string;
    bankAccounts: Array<{
      id: string;
      bankName: string;
      institutionName?: string;
      accountType: string;
      last4: string;
      maskedAccountNumber?: string;
      routingNumberMasked?: string;
      currentReconciliationStatus?: string;
      primary?: boolean;
    }>;
  };
  businessOperations: {
    acceptsCreditCards: boolean;
    holdsInventory: boolean;
    pays1099Contractors: boolean;
    sponsorsRetirementPlan: boolean;
  };
  crossBorderTriggers: {
    hasForeignBankAccounts: boolean;
    [key: string]: any;
  };
  documentChecklist: Array<{
    id: string;
    title: string;
    description?: string;
    fileName?: string;
    aiConfidence?: number;
    status: string;
    required?: boolean;
    category?: string;
  }>;
  preferencesAndConsents: {
    electronicSignature: string;
    consentSignedAt?: string;
    [key: string]: any;
  };
  notes?: string;
  [key: string]: any;
}
