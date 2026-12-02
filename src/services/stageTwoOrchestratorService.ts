export interface StageTwoCollectionSummaryReport {
  clientId: string;
  taxYear: number;
  clientName: string;
  engagementId: string;
  returnType: string;
  filingStatus: string;
  jurisdictions: string[];
  isReadyForExitGate: boolean;
  readyForStageThree: boolean;
  collectionProgressPercent: number;
  processingProgressPercent: number;
  collectionReviewPercent: number;
  completionPercentage: number;
  totalRequired: number;
  totalRequirements: number;
  fulfilledRequirements: number;
  receivedCount: number;
  collectionAcceptedCount: number;
  missingCount: number;
  processingCount: number;
  needsReviewCount: number;
  rejectedCount: number;
  waivedCount: number;
  notApplicableCount: number;
  incomeSummary: {
    employmentCount: number;
    interestCount: number;
    dividendsCount: number;
    brokerageCount: number;
    businessCount: number;
  };
  outstandingRequirements: Array<{
    id: string;
    requirementId: string;
    title: string;
    priority: string;
    status: string;
    reason?: string;
    requestStatus?: string;
  }>;
  exceptions: Array<{
    id: string;
    title: string;
    category: string;
    severity: string;
    description: string;
    status: string;
  }>;
  unresolvedExceptions: Array<{
    id: string;
    title: string;
    severity: string;
    status: string;
  }>;
  categories: Array<{
    name: string;
    total: number;
    completed: number;
  }>;
  generatedAt: string;
  [key: string]: any;
}

export class StageTwoOrchestratorService {
  static generateCollectionReport(
    clientId: string,
    taxYear: number
  ): StageTwoCollectionSummaryReport {
    return {
      clientId,
      taxYear,
      clientName: clientId,
      engagementId: `eng_${clientId}_${taxYear}`,
      returnType: '1040',
      filingStatus: 'Single',
      jurisdictions: ['Federal', 'SC'],
      isReadyForExitGate: false,
      readyForStageThree: false,
      collectionProgressPercent: 0,
      processingProgressPercent: 0,
      collectionReviewPercent: 0,
      completionPercentage: 0,
      totalRequired: 0,
      totalRequirements: 0,
      fulfilledRequirements: 0,
      receivedCount: 0,
      collectionAcceptedCount: 0,
      missingCount: 0,
      processingCount: 0,
      needsReviewCount: 0,
      rejectedCount: 0,
      waivedCount: 0,
      notApplicableCount: 0,
      incomeSummary: {
        employmentCount: 0,
        interestCount: 0,
        dividendsCount: 0,
        brokerageCount: 0,
        businessCount: 0,
      },
      outstandingRequirements: [],
      exceptions: [],
      unresolvedExceptions: [],
      categories: [],
      generatedAt: new Date().toISOString(),
    };
  }
}
