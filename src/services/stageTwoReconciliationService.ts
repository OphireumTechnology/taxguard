export interface ReconciledRequirementCard {
  requirementId: string;
  title: string;
  category: string;
  status: string;
  matchedDocumentCount: number;
  notes?: string;
  [key: string]: any;
}

export interface StageTwoAuthoritativeSnapshot {
  clientId: string;
  taxYear: number;
  cards: ReconciledRequirementCard[];
  completenessPercent: number;
  readyForStageThree: boolean;
  [key: string]: any;
}

export class StageTwoReconciliationService {
  static buildSnapshot(clientId: string, taxYear: number): StageTwoAuthoritativeSnapshot {
    return {
      clientId,
      taxYear,
      cards: [],
      completenessPercent: 0,
      readyForStageThree: false,
    };
  }
}
