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

const questionnaireCache = new Map<string, TaxDiscoveryQuestionnaireAnswers>();

export const TaxDocumentRequirementEngine = {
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
  getRequirementsForClient(clientId: string, taxYear = 2025): TaxDocumentRequirementItem[] {
    const answers = questionnaireCache.get(`${clientId}:${taxYear}`);
    return TaxDocumentRequirementEngine.generateRequirements(answers, taxYear);
  },
  getQuestionnaire(clientId: string, taxYear = 2025): TaxDiscoveryQuestionnaireAnswers | null {
    return questionnaireCache.get(`${clientId}:${taxYear}`) ?? null;
  },
  saveQuestionnaire(
    clientId: string,
    taxYear: number,
    answers: TaxDiscoveryQuestionnaireAnswers
  ): TaxDiscoveryQuestionnaireAnswers {
    questionnaireCache.set(`${clientId}:${taxYear}`, answers);
    return answers;
  },
  evaluateMissingDocuments(...args: any[]): any {
    const first = args[0];
    if (Array.isArray(first)) {
      const uploaded = new Set((Array.isArray(args[1]) ? args[1] : []).map((c: any) => String(c).toLowerCase()));
      return first.filter(
        (req: TaxDocumentRequirementItem) =>
          req.required && req.status === 'missing' && !uploaded.has(String(req.formCode || req.category).toLowerCase())
      );
    }
    const clientId = String(first?.clientId || '');
    const taxYear = Number(first?.taxYear || 2025);
    const requirements = TaxDocumentRequirementEngine.getRequirementsForClient(clientId, taxYear);
    return {
      missingDocuments: requirements.filter((r) => r.required && r.status === 'missing'),
      requirements,
    };
  },
  generatePreparationPackage(
    inputOrClientId: string | { clientId: string; taxYear?: number; clientName?: string; uploadedDocs?: any[] },
    maybeTaxYear = 2025
  ): Record<string, any> {
    const clientId = typeof inputOrClientId === 'string' ? inputOrClientId : inputOrClientId.clientId;
    const taxYear = typeof inputOrClientId === 'string' ? maybeTaxYear : (inputOrClientId.taxYear ?? 2025);
    const clientName = typeof inputOrClientId === 'string' ? clientId : (inputOrClientId.clientName || clientId);
    const uploadedDocs = typeof inputOrClientId === 'string' ? [] : (inputOrClientId.uploadedDocs || []);
    const requirements = TaxDocumentRequirementEngine.getRequirementsForClient(clientId, taxYear);
    const missingDocuments = requirements.filter((r) => r.required && r.status === 'missing');
    return {
      packageId: `pkg_${clientId}_${taxYear}`,
      clientId,
      taxYear,
      status: 'AWAITING_PROFESSIONAL_REVIEW',
      requirements,
      missingDocuments,
      requirementsSummary: {
        total: requirements.length,
        received: uploadedDocs.length,
        missing: missingDocuments.length,
      },
      clientSummary: {
        clientId,
        clientName,
        taxYear,
        entityType: 'Individual',
      },
      statutoryFramework: 'Circular 230 / IRC § 6694',
      auditProvenance: {
        generatedAt: new Date().toISOString(),
        deterministicEngineVersion: '1.0.0',
      },
      generatedAt: new Date().toISOString(),
    };
  },
};
