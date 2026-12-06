export type FilingStatus =
  | 'single'
  | 'married_filing_jointly'
  | 'married_filing_separately'
  | 'head_of_household'
  | 'qualifying_surviving_spouse'
  | string;

export interface TaxDiscoveryQuestionnaireAnswers {
  filingStatus: FilingStatus;
  residentState: string;
  hasDependents: boolean;
  hasPriorYearTaxReturn: boolean;
  hasW2Employment: boolean;
  workedInMultipleStates: boolean;
  hasSelfEmployment: boolean;
  has1099NEC: boolean;
  has1099K: boolean;
  hasBusinessVehicle: boolean;
  hasBankInterest: boolean;
  hasDividends: boolean;
  hasStockSalesBrokerage: boolean;
  hasDigitalAssetsCrypto: boolean;
  ownsHomeWithMortgage: boolean;
  ownsRentalProperty: boolean;
  hasMarketplaceHealthInsurance: boolean;
  hasHsaAccount: boolean;
  paidHigherEducationTuition: boolean;
  hasPartnershipOrSCorp: boolean;
  hasRentalProperties: boolean;
  hasInvestmentsOrCrypto: boolean;
  hasRetirementIncome: boolean;
  hasHealthSavingsAccount: boolean;
  hasEducationExpenses: boolean;
  hasMortgageOrItemized: boolean;
  hasForeignAccounts: boolean;
  hasMultiStateIncome: boolean;
  primaryState?: string;
  [key: string]: unknown;
}

export interface TaxDocumentRequirementItem {
  id: string;
  requirementId: string;
  title: string;
  category: string;
  status:
    | 'Missing'
    | 'Required'
    | 'Accepted'
    | 'Uploaded'
    | 'Under Review'
    | 'Processing'
    | 'Replace Required'
    | 'Needs Your Attention'
    | 'Complete'
    | 'Not Applicable'
    | string;
  applicability?: 'APPLICABLE' | 'NOT_APPLICABLE' | string;
  priority: 'Required' | 'Recommended' | 'Conditional' | string;
  description?: string;
  formCode?: string;
  formNumber?: string;
  jurisdiction?: string;
  authority?: string;
  whatIsThis?: string;
  whyDoWeNeedIt?: string;
  whereCanIGetIt?: string;
  statutoryBasis?: string;
  requirementReason?: string;
  requestedAt?: string;
}

export interface MissingDocumentsCategoryBucket {
  items: TaxDocumentRequirementItem[];
  received: number;
  required: number;
  missing: number;
}

export interface EvaluateMissingDocumentsResult {
  categories: Record<string, MissingDocumentsCategoryBucket>;
  requirements: TaxDocumentRequirementItem[];
  totalRequirements: number;
  receivedCount: number;
  missingCount: number;
}

const QUESTIONNAIRE_STORE = new Map<string, TaxDiscoveryQuestionnaireAnswers>();

export const TaxDocumentRequirementEngine = {
  getQuestionnaire(clientId: string, taxYear: number): TaxDiscoveryQuestionnaireAnswers {
    return (
      QUESTIONNAIRE_STORE.get(`${clientId}:${taxYear}`) ?? {
        filingStatus: 'single',
        residentState: 'SC',
        hasDependents: false,
        hasPriorYearTaxReturn: false,
        hasW2Employment: true,
        workedInMultipleStates: false,
        hasSelfEmployment: false,
        has1099NEC: false,
        has1099K: false,
        hasBusinessVehicle: false,
        hasBankInterest: false,
        hasDividends: false,
        hasStockSalesBrokerage: false,
        hasDigitalAssetsCrypto: false,
        ownsHomeWithMortgage: false,
        ownsRentalProperty: false,
        hasMarketplaceHealthInsurance: false,
        hasHsaAccount: false,
        paidHigherEducationTuition: false,
        hasPartnershipOrSCorp: false,
        hasRentalProperties: false,
        hasInvestmentsOrCrypto: false,
        hasRetirementIncome: false,
        hasHealthSavingsAccount: false,
        hasEducationExpenses: false,
        hasMortgageOrItemized: false,
        hasForeignAccounts: false,
        hasMultiStateIncome: false,
        primaryState: 'SC',
      }
    );
  },
  saveQuestionnaire(
    clientId: string,
    taxYear: number,
    answers: TaxDiscoveryQuestionnaireAnswers,
  ): TaxDiscoveryQuestionnaireAnswers {
    QUESTIONNAIRE_STORE.set(`${clientId}:${taxYear}`, answers);
    return answers;
  },
  evaluateMissingDocuments(
    inputOrClientId:
      | string
      | { clientId: string; taxYear: number; uploadedDocs?: Array<Record<string, any>> },
    _taxYear?: number,
  ): EvaluateMissingDocumentsResult {
    const clientId = typeof inputOrClientId === 'string' ? inputOrClientId : inputOrClientId.clientId;
    const taxYear = typeof inputOrClientId === 'string' ? (_taxYear ?? 2025) : inputOrClientId.taxYear;
    const answers = this.getQuestionnaire(clientId, taxYear);

    const categories: Record<string, MissingDocumentsCategoryBucket> = {
      'Federal Documents': { items: [], received: 0, required: 0, missing: 0 },
      'State Documents': { items: [], received: 0, required: 0, missing: 0 },
      'Prior-Year Tax Records': { items: [], received: 0, required: 0, missing: 0 },
      'Business / Accounting Records': { items: [], received: 0, required: 0, missing: 0 },
      'Additional Accountant Requests': { items: [], received: 0, required: 0, missing: 0 },
    };

    const items: TaxDocumentRequirementItem[] = [];
    if (answers.hasW2Employment) {
      items.push({
        id: `req_w2_${taxYear}`,
        requirementId: `req_w2_${taxYear}`,
        title: `Wage and Tax Statement (Form W-2)`,
        category: 'Federal Documents',
        status: 'Missing',
        applicability: 'APPLICABLE',
        priority: 'Required',
        formCode: 'W-2',
        formNumber: 'Form W-2',
        jurisdiction: 'Federal (IRS)',
        whatIsThis: 'Annual statement of wages earned and federal/state taxes withheld.',
        whyDoWeNeedIt: 'Required by IRC § 6051 to substantiate reported wage income.',
        whereCanIGetIt: 'Your employer payroll portal (ADP, Gusto, Workday).',
        statutoryBasis: 'IRC § 6051',
      });
    }

    const uploaded = typeof inputOrClientId === 'object' ? inputOrClientId.uploadedDocs || [] : [];
    for (const item of items) {
      const matched = uploaded.some(
        (d) => d.associatedRequirementId === item.requirementId || d.claimedCategory === item.formCode,
      );
      if (matched) {
        item.status = 'Uploaded';
      }
      const bucket = categories[item.category] || categories['Federal Documents'];
      bucket.items.push(item);
      bucket.required += 1;
      if (item.status === 'Uploaded' || item.status === 'Accepted') bucket.received += 1;
      else bucket.missing += 1;
    }

    const receivedCount = items.filter((i) => i.status === 'Uploaded' || i.status === 'Accepted').length;
    const missingCount = items.length - receivedCount;

    return {
      categories,
      requirements: items,
      totalRequirements: items.length,
      receivedCount,
      missingCount,
    };
  },
  generatePreparationPackage(
    inputOrClientId:
      | string
      | { clientId: string; taxYear: number; clientName?: string; uploadedDocs?: any[] },
    taxYearArg?: number,
  ) {
    const clientId = typeof inputOrClientId === 'string' ? inputOrClientId : inputOrClientId.clientId;
    const taxYear = typeof inputOrClientId === 'string' ? (taxYearArg ?? 2025) : inputOrClientId.taxYear;
    const clientName =
      typeof inputOrClientId === 'object' ? inputOrClientId.clientName || 'Client Taxpayer' : 'Client Taxpayer';
    const answers = this.getQuestionnaire(clientId, taxYear);
    const evaluated = this.evaluateMissingDocuments(
      typeof inputOrClientId === 'string'
        ? { clientId, taxYear }
        : { clientId, taxYear, uploadedDocs: inputOrClientId.uploadedDocs },
    );
    const missingDocuments = evaluated.requirements.filter(
      (r) => r.status !== 'Uploaded' && r.status !== 'Accepted',
    );
    return {
      packageId: `PKG-${clientId}-${taxYear}`,
      status: missingDocuments.length === 0 ? 'IN_PREPARATION_REVIEW' : 'AWAITING_SOURCE_DOCUMENTS',
      generatedAt: new Date().toISOString(),
      statutoryFramework: 'Circular 230 / IRC § 6694',
      auditProvenance: {
        ruleEngineVersion: 'TaxGuard-Engine-v2026.1',
        makerCheckerBoundary: 'ENFORCED',
      },
      requirements: evaluated.requirements,
      missingDocuments,
      readyForPrep: missingDocuments.length === 0,
      requirementsSummary: {
        total: evaluated.totalRequirements,
        received: evaluated.receivedCount,
        missing: evaluated.missingCount,
      },
      clientSummary: {
        clientName,
        filingStatus: answers.filingStatus,
        residentState: answers.primaryState || 'SC',
        entityType: 'Individual (1040)',
        taxYear,
      },
    };
  },
};
