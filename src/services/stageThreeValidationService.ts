export type AuthoritativeSourceTier = 'tier_1_irs' | 'tier_2_bank' | 'tier_3_client' | string;

export interface CrossDocumentRule {
  id: string;
  name: string;
  description?: string;
  status: string;
  [key: string]: any;
}

export interface HumanValidationQueueItem {
  id: string;
  title: string;
  severity: string;
  status: string;
  [key: string]: any;
}

export interface IdentityEntityValidationFinding {
  id: string;
  field: string;
  status: string;
  message?: string;
  [key: string]: any;
}

export interface MathematicalValidationResult {
  id: string;
  rule: string;
  expected: number;
  actual: number;
  variance: number;
  passed: boolean;
  [key: string]: any;
}

export interface PeriodConsistencyFinding {
  id: string;
  taxYear: number;
  documentId?: string;
  status: string;
  message?: string;
  [key: string]: any;
}

export interface ValidationConflict {
  id: string;
  field: string;
  sources: Array<{ source: string; value: any }>;
  status: string;
  [key: string]: any;
}

export interface ValidationException {
  id: string;
  code: string;
  severity: string;
  status: string;
  message: string;
  [key: string]: any;
}

export interface ValidationSourceRecord {
  id: string;
  documentId: string;
  tier: AuthoritativeSourceTier;
  name: string;
  [key: string]: any;
}

export interface StageThreeWorkspaceContext {
  clientId: string;
  taxYear: number;
  sources: ValidationSourceRecord[];
  rules: CrossDocumentRule[];
  identityFindings: IdentityEntityValidationFinding[];
  mathResults: MathematicalValidationResult[];
  periodFindings: PeriodConsistencyFinding[];
  conflicts: ValidationConflict[];
  exceptions: ValidationException[];
  humanQueue: HumanValidationQueueItem[];
  readyForStageFour: boolean;
  [key: string]: any;
}

export const StageThreeValidationService: Record<string, any> = new Proxy(
  {
    getWorkspaceContext(clientId: string, taxYear = 2025): StageThreeWorkspaceContext {
      return {
        clientId,
        taxYear,
        sources: [],
        rules: [],
        identityFindings: [],
        mathResults: [],
        periodFindings: [],
        conflicts: [],
        exceptions: [],
        humanQueue: [],
        readyForStageFour: false,
      };
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return (..._args: any[]) => [];
    },
  }
);
