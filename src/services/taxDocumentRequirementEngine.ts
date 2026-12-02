export type FilingStatus =
  | 'single'
  | 'married_filing_jointly'
  | 'married_filing_separately'
  | 'head_of_household'
  | 'qualifying_surviving_spouse';

export interface TaxDocumentRequirementItem {
  id: string;
  title: string;
  formNumber: string;
  category: string;
  jurisdiction: string;
  authority: string;
  required: boolean;
  status: 'Missing' | 'Uploaded' | 'MISSING' | 'UPLOADED' | 'VERIFIED' | 'WAIVED' | string;
  description?: string;
  taxYear?: number;
  [key: string]: any;
}

export interface TaxDiscoveryQuestionnaireAnswers {
  filingStatus?: FilingStatus | string;
  hasW2?: boolean;
  has1099?: boolean;
  hasBusinessIncome?: boolean;
  hasRentalIncome?: boolean;
  hasInvestments?: boolean;
  hasCrypto?: boolean;
  hasForeignAccounts?: boolean;
  dependentsCount?: number;
  statesLivedOrWorked?: string[];
  [key: string]: any;
}

const QUESTIONNAIRE_PREFIX = 'taxguard_questionnaire_';

export class TaxDocumentRequirementEngine {
  static getQuestionnaire(clientId: string, taxYear: number): TaxDiscoveryQuestionnaireAnswers {
    if (typeof window !== 'undefined') {
      try {
        const raw = localStorage.getItem(`${QUESTIONNAIRE_PREFIX}${clientId}_${taxYear}`);
        if (raw) return JSON.parse(raw);
      } catch {
        // ignore
      }
    }
    return {
      filingStatus: 'single',
      hasW2: false,
      has1099: false,
      hasBusinessIncome: false,
      hasRentalIncome: false,
      hasInvestments: false,
      hasCrypto: false,
      hasForeignAccounts: false,
      dependentsCount: 0,
      statesLivedOrWorked: [],
    };
  }

  static saveQuestionnaire(
    clientId: string,
    taxYear: number,
    answers: TaxDiscoveryQuestionnaireAnswers
  ): TaxDiscoveryQuestionnaireAnswers {
    if (typeof window !== 'undefined') {
      try {
        localStorage.setItem(`${QUESTIONNAIRE_PREFIX}${clientId}_${taxYear}`, JSON.stringify(answers));
      } catch {
        // ignore
      }
    }
    return answers;
  }

  static generateRequirements(
    answers: TaxDiscoveryQuestionnaireAnswers,
    taxYear = 2025
  ): TaxDocumentRequirementItem[] {
    const items: TaxDocumentRequirementItem[] = [
      {
        id: 'gov-id',
        title: 'Government-Issued Photo ID',
        formNumber: 'ID',
        category: 'Federal Documents',
        jurisdiction: 'Federal',
        authority: 'IRS Identity Verification',
        required: true,
        status: 'Missing',
        taxYear,
      },
    ];
    if (answers.hasW2) {
      items.push({
        id: 'w2',
        title: 'Form W-2 Wage and Tax Statement',
        formNumber: 'W-2',
        category: 'Federal Documents',
        jurisdiction: 'Federal',
        authority: 'IRC § 6051',
        required: true,
        status: 'Missing',
        taxYear,
      });
    }
    if (answers.has1099) {
      items.push({
        id: '1099',
        title: 'Form 1099 Series Statements',
        formNumber: '1099',
        category: 'Federal Documents',
        jurisdiction: 'Federal',
        authority: 'IRC § 6041',
        required: true,
        status: 'Missing',
        taxYear,
      });
    }
    if (answers.hasBusinessIncome) {
      items.push({
        id: 'business-pl',
        title: 'Business Profit & Loss / Ledger Export',
        formNumber: 'Schedule C',
        category: 'Business / Accounting Records',
        jurisdiction: 'Federal',
        authority: 'IRC § 162',
        required: true,
        status: 'Missing',
        taxYear,
      });
    }
    return items;
  }

  static evaluateMissingDocuments(input: {
    clientId: string;
    taxYear: number;
    uploadedDocs: Array<{
      id: string;
      associatedRequirementId?: string;
      claimedCategory?: string;
      status?: string;
      isVerified?: boolean;
    }>;
  }): {
    receivedCount: number;
    totalRequirements: number;
    categories: Record<
      string,
      {
        required: number;
        received: number;
        missing: number;
        items: TaxDocumentRequirementItem[];
      }
    >;
  } {
    const answers = this.getQuestionnaire(input.clientId, input.taxYear);
    const items = this.generateRequirements(answers, input.taxYear).map((item) => {
      const matched = input.uploadedDocs.some(
        (d) => d.associatedRequirementId === item.id || d.claimedCategory === item.formNumber
      );
      return {
        ...item,
        status: matched ? 'Uploaded' : 'Missing',
      };
    });
    const categories: Record<
      string,
      { required: number; received: number; missing: number; items: TaxDocumentRequirementItem[] }
    > = {};
    for (const item of items) {
      if (!categories[item.category]) {
        categories[item.category] = { required: 0, received: 0, missing: 0, items: [] };
      }
      categories[item.category].items.push(item);
      categories[item.category].required += 1;
      if (item.status === 'Uploaded') categories[item.category].received += 1;
      else categories[item.category].missing += 1;
    }
    return {
      receivedCount: items.filter((i) => i.status === 'Uploaded').length,
      totalRequirements: items.length,
      categories,
    };
  }

  static generatePreparationPackage(input: {
    clientId: string;
    taxYear: number;
    clientName: string;
    uploadedDocs: any[];
  }): {
    status: string;
    requirementsSummary: { received: number; total: number };
    [key: string]: any;
  } {
    const evaluated = this.evaluateMissingDocuments({
      clientId: input.clientId,
      taxYear: input.taxYear,
      uploadedDocs: input.uploadedDocs.map((d) => ({
        id: d.documentId,
        associatedRequirementId: d.associatedRequirementId,
        claimedCategory: d.claimedCategory,
        status: d.processingStatus,
        isVerified: d.isVerified,
      })),
    });
    return {
      status: 'UNDER_PROFESSIONAL_REVIEW',
      requirementsSummary: {
        received: evaluated.receivedCount,
        total: evaluated.totalRequirements,
      },
      categories: evaluated.categories,
    };
  }
}
