import { ChecklistRequirement, StageTwoCollectionService } from './stageTwoCollectionService';

export interface ReconciledRequirementCard {
  requirement: ChecklistRequirement;
  status: string;
  matchedDocumentIds: string[];
}

export interface StageTwoAuthoritativeSnapshot {
  clientId: string;
  taxYear: number;
  cards: ReconciledRequirementCard[];
  generatedAt: string;
}

export const StageTwoReconciliationService = {
  buildAuthoritativeSnapshot(clientId: string, taxYear: number): StageTwoAuthoritativeSnapshot {
    const reqs = StageTwoCollectionService.getRequirements(clientId, taxYear);
    const uploads = StageTwoCollectionService.getUploadedDocuments(clientId, taxYear);
    const cards: ReconciledRequirementCard[] = reqs.map((req) => ({
      requirement: req,
      status: req.status,
      matchedDocumentIds: uploads
        .filter((u) => u.associatedRequirementId === req.requirementId)
        .map((u) => u.documentId),
    }));
    return {
      clientId,
      taxYear,
      cards,
      generatedAt: new Date().toISOString(),
    };
  },
};
