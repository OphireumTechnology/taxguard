import { apiRequest } from './api';

export interface CaseQueueItem {
  id: string;
  caseId?: string;
  clientId?: string;
  clientName?: string;
  taxYear?: number;
  stage?: number;
  status?: string;
  assignedAccountantId?: string;
  assignedReviewerId?: string;
  [key: string]: any;
}

export interface CaseDetail extends CaseQueueItem {
  checks?: Array<Record<string, any>>;
  dependencies?: Array<Record<string, any>>;
  workpapers?: Array<Record<string, any>>;
  history?: Array<Record<string, any>>;
  [key: string]: any;
}

export const STAGE_NAMES: Record<number, string> = {
  1: 'Onboard',
  2: 'Collect',
  3: 'Validate',
  4: 'Record',
  5: 'Reconcile',
  6: 'Review',
  7: 'Report',
  8: 'Plan',
  9: 'Prepare',
  10: 'Approve',
  11: 'Sign',
  12: 'File',
  13: 'Feedback',
  14: 'Resolve',
  15: 'Monitor',
  16: 'Archive',
  17: 'Renew',
  18: 'Repeat',
};

export function stageLabel(stage?: number | string | null): string {
  const num = Number(stage);
  if (num && STAGE_NAMES[num]) {
    return `Stage ${String(num).padStart(2, '0')} — ${STAGE_NAMES[num]}`;
  }
  return stage ? String(stage) : 'Unassigned';
}

export function checkLabel(code: string): string {
  return (code || '').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase());
}

export function dependencyLabel(code: string): string {
  return checkLabel(code);
}

export function caseMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to load case workflow data.';
}

export function restaffCandidates(
  staff: Array<Record<string, any> | string> = [],
  role?: string,
  _excludeId?: string
): string[] {
  return staff
    .filter((s) => {
      if (typeof s === 'string') return true;
      return (!role || s.role === role) && (!s.status || s.status === 'active');
    })
    .map((s) => (typeof s === 'string' ? s : String(s.uid || s.id || s.email || '')));
}

export const caseService: Record<string, any> = new Proxy(
  {
    async listCases() {
      return apiRequest('/api/cases');
    },
    async getCase(caseId: string) {
      return apiRequest(`/api/cases/${encodeURIComponent(caseId)}`);
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return async (..._args: any[]) => apiRequest(`/api/cases/${prop}`);
    },
  }
);
