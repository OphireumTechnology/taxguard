export interface TaxQuestionnaireAnswers {
  filingStatus?: string;
  dependentsCount?: number;
  hasW2?: boolean;
  has1099?: boolean;
  hasSelfEmployment?: boolean;
  hasBusinessEntity?: boolean;
  hasRentalProperty?: boolean;
  hasInvestments?: boolean;
  hasMortgageInterest?: boolean;
  hasCharitableDonations?: boolean;
  hasEducationExpenses?: boolean;
  hasHealthSavingsAccount?: boolean;
  hasForeignAccounts?: boolean;
  hasCrypto?: boolean;
  states?: string[];
  notes?: string;
  [key: string]: any;
}

export interface GeneratedDocumentRequirement {
  id: string;
  title: string;
  category: string;
  required: boolean;
  reason?: string;
  status?: string;
  [key: string]: any;
}

export interface StoredQuestionnaireRecord {
  id?: string;
  clientId?: string;
  taxYear: number;
  answers: TaxQuestionnaireAnswers;
  generatedRequirements?: GeneratedDocumentRequirement[];
  completedAt?: string | null;
  updatedAt?: string;
  [key: string]: any;
}
