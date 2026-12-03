export interface ReconciledRequirementCard {
  id: string;
  title: string;
  category: string;
  required: boolean;
  status: string;
  documentCount?: number;
  waived?: boolean;
  notes?: string;
  [key: string]: any;
}

export interface StageTwoAuthoritativeSnapshot {
  clientId: string;
  taxYear: number;
  cards: ReconciledRequirementCard[];
  percentComplete: number;
  missingCount: number;
  verifiedCount: number;
  updatedAt: string;
  [key: string]: any;
}

export const StageTwoReconciliationService: Record<string, any> = new Proxy(
  {
    getSnapshot(clientId: string, taxYear = 2025): StageTwoAuthoritativeSnapshot {
      return {
        clientId,
        taxYear,
        cards: [],
        percentComplete: 0,
        missingCount: 0,
        verifiedCount: 0,
        updatedAt: new Date().toISOString(),
      };
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return (..._args: any[]) => null;
    },
  }
);
