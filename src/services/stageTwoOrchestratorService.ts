import { StageTwoCollectionService } from './stageTwoCollectionService';
import { StageTwoCollectionOperationsService } from './stageTwoCollectionOperationsService';

export interface StageTwoCollectionSummaryReport {
  generatedAt: string;
  clientName: string;
  clientId: string;
  taxYear: number;
  returnType: string;
  filingStatus: string;
  engagementId: string;
  jurisdictions: string[];
  isReadyForExitGate: boolean;
  totalRequired: number;
  receivedCount: number;
  collectionAcceptedCount: number;
  missingCount: number;
  processingCount: number;
  needsReviewCount: number;
  rejectedCount: number;
  waivedCount: number;
  notApplicableCount: number;
  collectionProgressPercent: number;
  processingProgressPercent: number;
  collectionReviewPercent: number;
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
    const context = StageTwoCollectionService.getWorkspaceContext(clientId, taxYear);
    const reqs = StageTwoCollectionService.getRequirements(clientId, taxYear);
    const uploads = StageTwoCollectionService.getUploadedDocuments(clientId, taxYear);
    const readiness = StageTwoCollectionService.evaluateCollectionReadiness(clientId, taxYear);
    const requests = StageTwoCollectionOperationsService.getDocumentRequests(clientId, taxYear);
    const exceptions = StageTwoCollectionOperationsService.getExceptions(clientId, taxYear);
    const completeness = StageTwoCollectionOperationsService.evaluateCollectionCompleteness(clientId, taxYear);

    const notApplicableCount = reqs.filter((r) => r.status === 'Not Applicable').length;
    const processingCount = uploads.filter((u) => u.processingStatus === 'Processing').length;
    const needsReviewCount = uploads.filter((u) => u.processingStatus === 'Under Review').length;

    const countByType = (kw: string) =>
      uploads.filter(
        (u) =>
          (u.claimedCategory || '').toLowerCase().includes(kw) ||
          (u.detectedType || '').toLowerCase().includes(kw)
      ).length;

    const outstandingRequirements = reqs
      .filter((r) => !['Accepted', 'Not Applicable'].includes(r.status))
      .map((r) => {
        const reqRecord = requests.find((dq) => dq.requirementId === r.requirementId);
        return {
          requirementId: r.requirementId,
          title: r.title,
          reason: r.description,
          status: r.status,
          requestStatus: reqRecord ? reqRecord.status : 'NOT_REQUESTED',
        };
      });

    return {
      generatedAt: new Date().toISOString(),
      clientName: context.entityName,
      clientId: context.clientId,
      taxYear,
      returnType: context.returnType,
      filingStatus: context.filingStatus,
      engagementId: context.engagementId,
      jurisdictions: context.jurisdictions,
      isReadyForExitGate: completeness.isComplete,
      totalRequired: readiness.requiredCount,
      receivedCount: readiness.receivedCount,
      collectionAcceptedCount: readiness.acceptedCount,
      missingCount: readiness.missingCount,
      processingCount,
      needsReviewCount,
      rejectedCount: readiness.rejectedCount,
      waivedCount: 0,
      notApplicableCount,
      collectionProgressPercent: readiness.readinessScore,
      processingProgressPercent: uploads.length === 0 ? 0 : 100,
      collectionReviewPercent:
        readiness.requiredCount === 0
          ? 0
          : Math.round((readiness.acceptedCount / readiness.requiredCount) * 100),
      incomeSummary: {
        employmentCount: countByType('w-2'),
        interestCount: countByType('1099-int'),
        dividendsCount: countByType('1099-div'),
        brokerageCount: countByType('1099-b'),
        businessCount: countByType('1099-nec') + countByType('business'),
      },
      outstandingRequirements,
      exceptions: exceptions.map((e) => ({
        id: e.exceptionId,
        title: e.title,
        category: e.category,
        severity: e.severity,
        description: e.description,
      })),
    };
  },
};
