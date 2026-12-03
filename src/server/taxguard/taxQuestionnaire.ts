export interface TaxQuestionnaireAnswers {
  filingStatus: string;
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
}

export interface StoredQuestionnaireRecord {
  clientId: string;
  tenantId: string;
  taxYear: number;
  version: number;
  answers: TaxQuestionnaireAnswers;
  updatedAt: string;
}

export interface GeneratedDocumentRequirement {
  id: string;
  clientId: string;
  tenantId: string;
  taxYear: number;
  title: string;
  formNumber?: string;
  category: string;
  jurisdiction?: string;
  statutoryBasis?: string;
  priority: 'Required' | 'Optional';
  status: string;
  description?: string;
  createdAt?: string;
}
