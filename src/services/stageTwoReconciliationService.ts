export interface ReconciledRequirementCard {
  requirementId: string;
  title: string;
  status: string;
  documentCount: number;
}

export interface StageTwoAuthoritativeSnapshot {
  clientId: string;
  taxYear: number;
  syncedAt: string;
  cards: ReconciledRequirementCard[];
  readyForStageThree: boolean;
}

export const StageTwoReconciliationService = {
  getSnapshot(clientId: string, taxYear: number): StageTwoAuthoritativeSnapshot {
    return {
      clientId,
      taxYear,
      syncedAt: new Date().toISOString(),
      cards: [],
      readyForStageThree: false,
    };
  },
};
