export type FilingStatus =
  | 'single'
  | 'married_filing_jointly'
  | 'married_filing_separately'
  | 'head_of_household'
  | 'qualifying_surviving_spouse';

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
}

export interface TaxDocumentRequirementItem {
  id: string;
  requirementId: string;
  title: string;
  formNumber: string;
  category:
    | 'Federal Documents'
    | 'State Documents'
    | 'Prior-Year Tax Records'
    | 'Business / Accounting Records'
    | 'Additional Accountant Requests';
  jurisdiction: string;
  authority: string;
  statutoryBasis: string;
  description: string;
  whatIsIt: string;
  whatIsThis: string;
  whyNeeded: string;
  whyDoWeNeedIt: string;
  whereToGet: string;
  whereCanIGetIt: string;
  status:
    | 'Missing'
    | 'Uploaded'
    | 'Processing'
    | 'Under Review'
    | 'Accepted'
    | 'Replace Required'
    | 'Needs Your Attention'
    | 'Complete';
  applicability: 'APPLICABLE' | 'NOT_APPLICABLE';
  priority: 'Required' | 'Optional';
  requirementReason?: string;
  requestedAt?: string;
}

export interface CategoryEvaluationSummary {
  items: TaxDocumentRequirementItem[];
  required: number;
  received: number;
  missing: number;
}

const DEFAULT_ANSWERS: TaxDiscoveryQuestionnaireAnswers = {
  filingStatus: 'single',
  residentState: 'SC',
  hasDependents: false,
  hasPriorYearTaxReturn: true,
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
};

const STORAGE_KEY = 'tg_discovery_questionnaire_';

export const TaxDocumentRequirementEngine = {
  getQuestionnaire(clientId: string, taxYear: number): TaxDiscoveryQuestionnaireAnswers {
    try {
      const raw = localStorage.getItem(`${STORAGE_KEY}${clientId}_${taxYear}`);
      if (raw) return { ...DEFAULT_ANSWERS, ...JSON.parse(raw) };
    } catch {
      // noop
    }
    return { ...DEFAULT_ANSWERS };
  },

  saveQuestionnaire(
    clientId: string,
    taxYear: number,
    answers: TaxDiscoveryQuestionnaireAnswers
  ): TaxDiscoveryQuestionnaireAnswers {
    try {
      localStorage.setItem(`${STORAGE_KEY}${clientId}_${taxYear}`, JSON.stringify(answers));
    } catch {
      // noop
    }
    return answers;
  },

  buildRequirements(answers: TaxDiscoveryQuestionnaireAnswers, taxYear: number): TaxDocumentRequirementItem[] {
    const items: TaxDocumentRequirementItem[] = [];
    const add = (
      item: Omit<
        TaxDocumentRequirementItem,
        'status' | 'applicability' | 'whatIsThis' | 'whyDoWeNeedIt' | 'whereCanIGetIt'
      >
    ) => {
      items.push({
        ...item,
        whatIsThis: item.whatIsIt,
        whyDoWeNeedIt: item.whyNeeded,
        whereCanIGetIt: item.whereToGet,
        status: 'Missing',
        applicability: 'APPLICABLE',
      });
    };

    if (answers.hasW2Employment) {
      add({
        id: `req_w2_${taxYear}`,
        requirementId: `req_w2_${taxYear}`,
        title: `Form W-2 Wage & Tax Statement (${taxYear})`,
        formNumber: 'Form W-2',
        category: 'Federal Documents',
        jurisdiction: 'Federal (IRS)',
        authority: 'IRC § 6051',
        statutoryBasis: 'IRC § 6051 / Treas. Reg. § 31.6051-1',
        description: 'Official employer wage and tax withholding statement.',
        whatIsIt: 'Annual statement of wages paid and taxes withheld by your employer.',
        whyNeeded: 'Required by the IRS to verify earned wages and federal/state withholdings.',
        whereToGet: 'Employer payroll portal (ADP, Gusto, Workday) or mailed copy.',
        priority: 'Required',
      });
    }
    if (answers.hasPriorYearTaxReturn) {
      add({
        id: `req_prior_${taxYear}`,
        requirementId: `req_prior_${taxYear}`,
        title: `Prior-Year Federal & State Returns (${taxYear - 1})`,
        formNumber: 'Form 1040',
        category: 'Prior-Year Tax Records',
        jurisdiction: 'Federal & State',
        authority: 'Circular 230 § 10.22',
        statutoryBasis: 'Circular 230 § 10.22 Due Diligence',
        description: 'Complete copy of prior year filed return including carryovers.',
        whatIsIt: 'Previously filed federal and state return package.',
        whyNeeded: 'Ensures continuity of capital loss, NOL, depreciation, and AGI carryovers.',
        whereToGet: 'Prior CPA portal or IRS Transcript service.',
        priority: 'Required',
      });
    }
    if (answers.hasSelfEmployment || answers.has1099NEC) {
      add({
        id: `req_1099nec_${taxYear}`,
        requirementId: `req_1099nec_${taxYear}`,
        title: `Nonemployee Compensation / Schedule C (${taxYear})`,
        formNumber: 'Form 1099-NEC',
        category: 'Business / Accounting Records',
        jurisdiction: 'Federal (IRS)',
        authority: 'IRC § 6041A',
        statutoryBasis: 'IRC § 6041A / Schedule C (Form 1040)',
        description: 'Contractor income statements and business expense ledger.',
        whatIsIt: 'Income paid by clients ($600+) plus Profit & Loss statement.',
        whyNeeded: 'Required for Schedule C reporting and self-employment tax calculations.',
        whereToGet: 'Clients / bookkeeping system (QuickBooks, Xero, Stripe).',
        priority: 'Required',
      });
    }
    if (answers.hasBankInterest) {
      add({
        id: `req_1099int_${taxYear}`,
        requirementId: `req_1099int_${taxYear}`,
        title: `Interest Income (${taxYear})`,
        formNumber: 'Form 1099-INT',
        category: 'Federal Documents',
        jurisdiction: 'Federal (IRS)',
        authority: 'IRC § 6049',
        statutoryBasis: 'IRC § 6049 Interest Reporting',
        description: 'Bank and financial institution interest income statement.',
        whatIsIt: 'Annual summary of taxable and tax-exempt interest.',
        whyNeeded: 'Required when annual interest equals or exceeds $10.',
        whereToGet: 'Online banking tax documents center.',
        priority: 'Required',
      });
    }
    if (answers.hasDividends) {
      add({
        id: `req_1099div_${taxYear}`,
        requirementId: `req_1099div_${taxYear}`,
        title: `Dividends and Distributions (${taxYear})`,
        formNumber: 'Form 1099-DIV',
        category: 'Federal Documents',
        jurisdiction: 'Federal (IRS)',
        authority: 'IRC § 6042',
        statutoryBasis: 'IRC § 6042 Dividend Distributions',
        description: 'Ordinary and qualified dividend distributions.',
        whatIsIt: 'Brokerage dividend reporting statement.',
        whyNeeded: 'Determines qualified vs. ordinary dividend tax rates.',
        whereToGet: 'Brokerage or investment custodian.',
        priority: 'Required',
      });
    }
    if (answers.hasStockSalesBrokerage) {
      add({
        id: `req_1099b_${taxYear}`,
        requirementId: `req_1099b_${taxYear}`,
        title: `Proceeds from Broker & Barter Exchange (${taxYear})`,
        formNumber: 'Form 1099-B',
        category: 'Federal Documents',
        jurisdiction: 'Federal (IRS)',
        authority: 'IRC § 6045',
        statutoryBasis: 'IRC § 6045 / Form 8949 Capital Gains',
        description: 'Cost basis and proceeds for securities transactions.',
        whatIsIt: 'Consolidated Form 1099-B detailing short/long-term trades.',
        whyNeeded: 'Required for Schedule D and Form 8949 capital gain/loss schedules.',
        whereToGet: 'Brokerage custodian tax center.',
        priority: 'Required',
      });
    }
    if (answers.ownsHomeWithMortgage) {
      add({
        id: `req_1098_${taxYear}`,
        requirementId: `req_1098_${taxYear}`,
        title: `Mortgage Interest Statement (${taxYear})`,
        formNumber: 'Form 1098',
        category: 'Federal Documents',
        jurisdiction: 'Federal (IRS)',
        authority: 'IRC § 6050H',
        statutoryBasis: 'IRC § 6050H Mortgage Interest Statement',
        description: 'Home mortgage interest and property tax escrow statement.',
        whatIsIt: 'Lender statement showing mortgage interest paid.',
        whyNeeded: 'Supports Schedule A itemized deductions evaluation.',
        whereToGet: 'Mortgage servicer online portal.',
        priority: 'Optional',
      });
    }
    if (answers.residentState) {
      add({
        id: `req_state_${answers.residentState}_${taxYear}`,
        requirementId: `req_state_${answers.residentState}_${taxYear}`,
        title: `${answers.residentState} State Tax & Residency Records (${taxYear})`,
        formNumber: `${answers.residentState} State Return`,
        category: 'State Documents',
        jurisdiction: `${answers.residentState} Dept. of Revenue`,
        authority: `${answers.residentState} State Tax Code`,
        statutoryBasis: `${answers.residentState} Individual Income Tax Filing Statute`,
        description: 'State withholding and residency verification documents.',
        whatIsIt: 'State tax statements, property tax receipts, or part-year residency dates.',
        whyNeeded: `Required to prepare ${answers.residentState} state return.`,
        whereToGet: 'State revenue portal or employer wage statement.',
        priority: 'Required',
      });
    }

    return items;
  },

  evaluateMissingDocuments(params: {
    clientId: string;
    taxYear: number;
    uploadedDocs: Array<{
      id: string;
      associatedRequirementId?: string;
      claimedCategory?: string;
      status: string;
      isVerified?: boolean;
    }>;
  }): {
    totalRequirements: number;
    receivedCount: number;
    missingCount: number;
    categories: Record<string, CategoryEvaluationSummary>;
    requirements: TaxDocumentRequirementItem[];
  } {
    const answers = this.getQuestionnaire(params.clientId, params.taxYear);
    const reqs = this.buildRequirements(answers, params.taxYear).map((req) => {
      const matched = params.uploadedDocs.find(
        (d) =>
          d.associatedRequirementId === req.requirementId ||
          d.claimedCategory?.toLowerCase() === req.formNumber.toLowerCase()
      );
      if (matched) {
        req.status = 'Uploaded';
      }
      return req;
    });

    const categories: Record<string, CategoryEvaluationSummary> = {
      'Federal Documents': { items: [], required: 0, received: 0, missing: 0 },
      'State Documents': { items: [], required: 0, received: 0, missing: 0 },
      'Prior-Year Tax Records': { items: [], required: 0, received: 0, missing: 0 },
      'Business / Accounting Records': { items: [], required: 0, received: 0, missing: 0 },
      'Additional Accountant Requests': { items: [], required: 0, received: 0, missing: 0 },
    };
    for (const r of reqs) {
      const bucket = categories[r.category];
      bucket.items.push(r);
      bucket.required += 1;
      if (r.status === 'Uploaded' || r.status === 'Accepted') {
        bucket.received += 1;
      } else {
        bucket.missing += 1;
      }
    }

    const receivedCount = reqs.filter((r) => ['Accepted', 'Uploaded'].includes(r.status)).length;
    return {
      totalRequirements: reqs.length,
      receivedCount,
      missingCount: reqs.length - receivedCount,
      categories,
      requirements: reqs,
    };
  },

  generatePreparationPackage(params: {
    clientId: string;
    taxYear: number;
    clientName: string;
    uploadedDocs: unknown[];
  }) {
    const answers = this.getQuestionnaire(params.clientId, params.taxYear);
    const docs = (params.uploadedDocs as Array<Record<string, any>>).map((d) => ({
      id: d.documentId || d.id || '',
      associatedRequirementId: d.associatedRequirementId,
      claimedCategory: d.claimedCategory,
      status: d.processingStatus || d.status || 'Received',
      isVerified: Boolean(d.isVerified),
    }));
    const evaluation = this.evaluateMissingDocuments({
      clientId: params.clientId,
      taxYear: params.taxYear,
      uploadedDocs: docs,
    });
    const missingDocuments = evaluation.requirements.filter(
      (r) => r.status !== 'Uploaded' && r.status !== 'Accepted'
    );
    return {
      packageId: `PKG-${params.clientId}-${params.taxYear}`,
      status: missingDocuments.length === 0 ? 'PENDING_CPA_REVIEW' : 'COLLECTION_IN_PROGRESS',
      statutoryFramework: 'Circular 230 / IRC § 6694',
      clientId: params.clientId,
      clientName: params.clientName,
      taxYear: params.taxYear,
      answers,
      clientSummary: {
        filingStatus: answers.filingStatus,
        residentState: answers.residentState || 'SC',
      },
      requirementsSummary: {
        total: evaluation.totalRequirements,
        received: evaluation.receivedCount,
        missing: evaluation.missingCount,
      },
      missingDocuments,
      requirements: evaluation.requirements,
      evaluation,
      auditProvenance: {
        ruleEngineVersion: '2026.1.0-deterministic',
        makerCheckerBoundary: 'ENFORCED (CPA Sign-Off Required)',
      },
      generatedAt: new Date().toISOString(),
    };
  },
};
