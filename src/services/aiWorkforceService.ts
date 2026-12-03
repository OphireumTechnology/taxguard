import { apiRequest } from './api';

export interface ClientWorkforceScope {
  clientId?: string;
  caseId?: string;
  taxYear?: number;
  [key: string]: any;
}

export interface ClientWorkforceAdvisory {
  id: string;
  agentId?: string;
  title?: string;
  summary?: string;
  status?: string;
  severity?: string;
  createdAt?: string;
  [key: string]: any;
}

export interface ClientA10InspectionItem {
  id: string;
  agentId?: string;
  checkName?: string;
  status?: string;
  details?: string;
  [key: string]: any;
}

export function workforceErrorMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to communicate with AI workforce governance service.';
}

export const aiWorkforceService: Record<string, any> = new Proxy(
  {
    async getCaseAdvisories(caseId: string) {
      return apiRequest(`/api/ai/workforce/cases/${encodeURIComponent(caseId)}/advisories`);
    },
    async listAdvisories(scope?: ClientWorkforceScope) {
      const qs = scope?.caseId ? `?caseId=${encodeURIComponent(scope.caseId)}` : '';
      return apiRequest(`/api/ai/workforce/advisories${qs}`);
    },
    async getWorkforceStatus() {
      return apiRequest('/api/ai/workforce/status');
    },
    async inspectA10(scope?: ClientWorkforceScope) {
      const qs = scope?.clientId ? `?clientId=${encodeURIComponent(scope.clientId)}` : '';
      return apiRequest(`/api/ai/workforce/a10-inspection${qs}`);
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return async (..._args: any[]) => apiRequest(`/api/ai/workforce/${prop}`);
    },
  }
);
