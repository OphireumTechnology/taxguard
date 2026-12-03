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

export const aiWorkforceService = {
  async listCaseAdvisories(scope: ClientWorkforceScope, signal?: AbortSignal): Promise<{ items: ClientWorkforceAdvisory[] }> {
    const caseId = String(scope?.tax_case_id || scope?.caseId || '');
    const params = new URLSearchParams();
    if (scope?.tenant_id) params.set('tenant_id', String(scope.tenant_id));
    if (scope?.client_id || scope?.clientId) params.set('client_id', String(scope.client_id || scope.clientId));
    if (scope?.tax_year || scope?.taxYear) params.set('tax_year', String(scope.tax_year || scope.taxYear));
    const qs = params.toString();
    return apiRequest(`/api/ai-workforce/cases/${encodeURIComponent(caseId)}/advisories${qs ? `?${qs}` : ''}`, { signal });
  },
  async getCaseAdvisories(caseId: string, signal?: AbortSignal): Promise<{ items: ClientWorkforceAdvisory[] }> {
    return apiRequest(`/api/ai-workforce/cases/${encodeURIComponent(caseId)}/advisories`, { signal });
  },
  async executeAgent(
    agentId: string,
    payload: {
      request_id?: string;
      scope: ClientWorkforceScope;
      workflow_stage: number;
      payload?: Record<string, any>;
    },
    signal?: AbortSignal
  ): Promise<{ advisory: ClientWorkforceAdvisory; idempotent_replay?: boolean }> {
    return apiRequest(`/api/ai-workforce/agents/${encodeURIComponent(agentId)}/execute`, {
      method: 'POST',
      body: payload,
      signal,
    });
  },
  async recordDecision(
    advisoryId: string,
    payload: {
      request_id?: string;
      agent_id?: string;
      scope?: ClientWorkforceScope;
      expected_evidence_fingerprint: string;
      decision: string;
      rationale: string;
    },
    signal?: AbortSignal
  ): Promise<any> {
    return apiRequest(`/api/ai-workforce/advisories/${encodeURIComponent(advisoryId)}/decisions`, {
      method: 'POST',
      body: payload,
      signal,
    });
  },
  async listA10CaseAdvisories(scope?: ClientWorkforceScope, signal?: AbortSignal): Promise<{ items: ClientA10InspectionItem[] }> {
    const caseId = scope?.tax_case_id || scope?.caseId;
    const qs = caseId ? `?tax_case_id=${encodeURIComponent(String(caseId))}` : '';
    return apiRequest(`/api/ai-workforce/a10/inspections${qs}`, { signal });
  },
  async submitA10Job(payload: Record<string, any>, ..._args: any[]): Promise<any> {
    return apiRequest('/api/ai-workforce/agents/A10/execute', {
      method: 'POST',
      body: payload,
    });
  },
  async processA10Job(jobId: string, payloadOrId?: any, ..._args: any[]): Promise<any> {
    const body = typeof payloadOrId === 'object' && payloadOrId !== null ? payloadOrId : { ref: payloadOrId };
    return apiRequest(`/api/ai-workforce/a10/jobs/${encodeURIComponent(jobId)}/process`, {
      method: 'POST',
      body,
    });
  },
};
