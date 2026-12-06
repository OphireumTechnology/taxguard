export interface StageTwoCollectionSummaryReport {
  clientId: string;
  clientName: string;
  taxYear: number;
  generatedAt: string;
  returnType: string;
  filingStatus: string;
  engagementId: string;
  jurisdictions: string[];
  isReadyForExitGate: boolean;
  collectionProgressPercent: number;
  completionRate: number;
  requiredCount: number;
  totalRequired: number;
  receivedCount: number;
  collectionAcceptedCount: number;
  missingCount: number;
  processingCount: number;
  needsReviewCount: number;
  rejectedCount: number;
  waivedCount: number;
  notApplicableCount: number;
  processingProgressPercent: number;
  collectionReviewPercent: number;
  exceptionsCount: number;
  readyForValidation: boolean;
  incomeSummary: {
    employmentCount: number;
    interestCount: number;
    dividendsCount: number;
    brokerageCount: number;
    businessCount: number;
  };
  outstandingRequirements: Array<{
    requirementId: string;
    title: string;
    reason: string;
    status: string;
    requestStatus: string;
  }>;
  exceptions: Array<{
    id: string;
    title: string;
    category: string;
    severity: string;
    description: string;
  }>;
}

export const StageTwoOrchestratorService = {
  generateCollectionReport(clientId: string, taxYear: number): StageTwoCollectionSummaryReport {
    return {
      clientId,
      clientName: 'Client Taxpayer',
      taxYear,
      generatedAt: new Date().toISOString(),
      returnType: 'Form 1040',
      filingStatus: 'single',
      engagementId: `ENG-${taxYear}`,
      jurisdictions: ['Federal (IRS)', 'SC'],
      isReadyForExitGate: false,
      collectionProgressPercent: 0,
      completionRate: 0,
      requiredCount: 0,
      totalRequired: 0,
      receivedCount: 0,
      collectionAcceptedCount: 0,
      missingCount: 0,
      processingCount: 0,
      needsReviewCount: 0,
      rejectedCount: 0,
      waivedCount: 0,
      notApplicableCount: 0,
      processingProgressPercent: 0,
      collectionReviewPercent: 0,
      exceptionsCount: 0,
      readyForValidation: false,
      incomeSummary: {
        employmentCount: 0,
        interestCount: 0,
        dividendsCount: 0,
        brokerageCount: 0,
        businessCount: 0,
      },
      outstandingRequirements: [],
      exceptions: [],
    };
  },
};
