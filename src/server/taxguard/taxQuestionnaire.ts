export interface TaxQuestionnaireAnswers {
  filingStatus:
    | 'single'
    | 'married_filing_jointly'
    | 'married_filing_separately'
    | 'head_of_household'
    | 'qualifying_surviving_spouse';
  hasDependents: boolean;
  dependentCount: number;
  hasW2Employment: boolean;
  hasMultipleEmployers: boolean;
  hasSelfEmployment: boolean;
  hasScheduleCActivity: boolean;
  hasPartnershipInterests: boolean;
  hasSCorporationInterests: boolean;
  hasCCorporationInterests: boolean;
  hasRentalProperties: boolean;
  hasBusinessAccountingRecords: boolean;
  hasInterestIncome: boolean;
  hasDividendIncome: boolean;
  hasSecuritiesTrades: boolean;
  hasCapitalGainsOrLosses: boolean;
  hasDigitalAssetsOrCrypto: boolean;
  hasRetirementDistributions: boolean;
  hasSocialSecurityBenefits: boolean;
  hasMarketplaceInsurance: boolean;
  hasHSA: boolean;
  hasEducationExpenses: boolean;
  hasMortgageOrRealEstateTaxes: boolean;
  hasItemizedDeductions: boolean;
  hasEstimatedTaxPayments: boolean;
  hasPriorYearFederalReturn: boolean;
  hasPriorYearStateReturn: boolean;
  hasForeignIncomeOrAssets: boolean;
  hasForeignBankAccounts: boolean;
  hasMultiStateIncome: boolean;
  hasPartYearResidency: boolean;
  stateOfResidency: string;
  additionalStates: string[];
  [key: string]: unknown;
}

export interface StoredQuestionnaireRecord {
  id?: string;
  clientId: string;
  tenantId: string;
  taxYear: number;
  version: number;
  answers: TaxQuestionnaireAnswers;
  updatedAt?: string;
}

export interface GeneratedDocumentRequirement {
  id: string;
  clientId: string;
  tenantId: string;
  taxYear: number;
  title: string;
  category?: string;
  priority: 'Required' | 'Recommended' | 'Conditional' | string;
  status: 'Missing' | 'Required' | 'Requested' | 'Received' | 'Accepted' | 'Rejected' | 'Not Applicable' | string;
  jurisdiction: string;
  statutoryBasis?: string;
  description?: string;
}
