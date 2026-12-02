export interface TaxQuestionnaireAnswers {
  filingStatus?: string;
  hasWages?: boolean;
  hasSelfEmployment?: boolean;
  hasInvestments?: boolean;
  hasRealEstate?: boolean;
  hasCrypto?: boolean;
  hasForeignAccounts?: boolean;
  hasDependents?: boolean;
  [key: string]: any;
}

export interface GeneratedDocumentRequirement {
  id: string;
  category: string;
  label: string;
  required: boolean;
  status: string;
  [key: string]: any;
}

export interface StoredQuestionnaireRecord {
  id: string;
  clientId: string;
  taxYear: number;
  answers: TaxQuestionnaireAnswers;
  requirements?: GeneratedDocumentRequirement[];
  updatedAt?: string;
  [key: string]: any;
}
