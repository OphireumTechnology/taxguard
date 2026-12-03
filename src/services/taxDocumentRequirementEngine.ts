export type FilingStatus =
  | 'single'
  | 'married_filing_jointly'
  | 'married_filing_separately'
  | 'head_of_household'
  | 'qualifying_surviving_spouse'
  | string;

export interface TaxDiscoveryQuestionnaireAnswers {
  filingStatus?: FilingStatus;
  hasW2?: boolean;
  has1099?: boolean;
  hasBusinessIncome?: boolean;
  hasRentalProperty?: boolean;
  hasInvestments?: boolean;
  hasMortgage?: boolean;
  hasEducationExpenses?: boolean;
  hasForeignAccounts?: boolean;
  hasCrypto?: boolean;
  states?: string[];
  [key: string]: any;
}

export interface TaxDocumentRequirementItem {
  id: string;
  title: string;
  name?: string;
  category: string;
  description?: string;
  required: boolean;
  status: string;
  taxYear?: number;
  formCode?: string;
  ircCitation?: string;
  [key: string]: any;
}

export const TaxDocumentRequirementEngine: Record<string, any> = new Proxy(
  {
    generateRequirements(
      answers?: TaxDiscoveryQuestionnaireAnswers,
      taxYear = 2025
    ): TaxDocumentRequirementItem[] {
      const items: TaxDocumentRequirementItem[] = [
        {
          id: 'req_gov_id',
          title: 'Government-Issued Photo ID',
          name: 'Government-Issued Photo ID',
          category: 'identity',
          description: 'Driver license or passport for identity verification.',
          required: true,
          status: 'missing',
          taxYear,
        },
        {
          id: 'req_prior_return',
          title: 'Prior-Year Federal & State Tax Returns',
          name: 'Prior-Year Federal & State Tax Returns',
          category: 'prior_year',
          description: 'Prior-year Form 1040 or entity return for carryforward continuity.',
          required: true,
          status: 'missing',
          taxYear,
        },
      ];
      if (!answers || answers.hasW2) {
        items.push({
          id: 'req_w2',
          title: 'Form W-2 Wage and Tax Statements',
          name: 'Form W-2',
          category: 'income',
          required: true,
          status: 'missing',
          taxYear,
          formCode: 'W-2',
        });
      }
      if (answers?.has1099 || answers?.hasBusinessIncome) {
        items.push({
          id: 'req_1099',
          title: 'Forms 1099-NEC / 1099-MISC / 1099-K',
          name: 'Forms 1099',
          category: 'income',
          required: true,
          status: 'missing',
          taxYear,
          formCode: '1099-NEC',
        });
      }
      if (answers?.hasMortgage) {
        items.push({
          id: 'req_1098',
          title: 'Form 1098 Mortgage Interest Statement',
          name: 'Form 1098',
          category: 'deductions',
          required: true,
          status: 'missing',
          taxYear,
          formCode: '1098',
        });
      }
      return items;
    },
    getRequirementsForClient(_clientId: string, taxYear = 2025): TaxDocumentRequirementItem[] {
      return TaxDocumentRequirementEngine.generateRequirements(undefined, taxYear);
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return (..._args: any[]) => [];
    },
  }
);
