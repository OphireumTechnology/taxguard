export interface StageTwoCollectionSummaryReport {
  clientId?: string;
  clientName?: string;
  taxYear: number;
  generatedAt: string;
  percentComplete: number;
  totalRequired: number;
  totalCompleted: number;
  totalMissing: number;
  openExceptions: number;
  incomeSummary: {
    employmentCount: number;
    interestCount: number;
    dividendsCount: number;
    brokerageCount: number;
    businessCount: number;
  };
  sections?: Array<Record<string, any>>;
  [key: string]: any;
}

export const StageTwoOrchestratorService: Record<string, any> = new Proxy(
  {
    generateSummaryReport(clientId: string, taxYear = 2025): StageTwoCollectionSummaryReport {
      return {
        clientId,
        taxYear,
        generatedAt: new Date().toISOString(),
        percentComplete: 0,
        totalRequired: 0,
        totalCompleted: 0,
        totalMissing: 0,
        openExceptions: 0,
        incomeSummary: {
          employmentCount: 0,
          interestCount: 0,
          dividendsCount: 0,
          brokerageCount: 0,
          businessCount: 0,
        },
        sections: [],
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
