import type { AgentId } from '../ai/types';
import { apiRequest } from './api';

export interface ClientWorkforceScope {
  tenant_id: string;
  client_id: string;
  tax_case_id?: string;
  tax_year?: number;
}

export interface ClientWorkforceAdvisory {
  advisoryId: string;
  advisory_id?: string;
  agentId: AgentId;
  agent_id?: AgentId;
  status: 'PENDING_REVIEW' | 'ACCEPTED' | 'REJECTED' | string;
  summary: string;
  recommendations?: string[];
  payload?: Record<string, unknown>;
  evidence_fingerprint?: string;
  createdAt: string;
  reviewedAt?: string | null;
  decisionNote?: string | null;
  [key: string]: any;
}

export interface ClientA10InspectionItem {
  itemId?: string;
  documentId?: string;
  category?: string;
  status?: string;
  confidence?: number;
  notes?: string;
  advisory?: any;
  [key: string]: any;
}

export function workforceErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return 'AI workforce advisory service unavailable.';
}

export const aiWorkforceService = {
  async executeAgent(agentId: AgentId, payload: Record<string, unknown>): Promise<ClientWorkforceAdvisory> {
    return apiRequest(`/ai-workforce/agents/${encodeURIComponent(agentId)}/execute`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async listCaseAdvisories(scope: ClientWorkforceScope): Promise<{ items: ClientWorkforceAdvisory[] }> {
    const qs = new URLSearchParams({
      tenantId: scope.tenant_id,
      clientId: scope.client_id,
      ...(scope.tax_case_id ? { caseId: scope.tax_case_id } : {}),
      ...(scope.tax_year ? { taxYear: String(scope.tax_year) } : {}),
    });
    return apiRequest(`/ai-workforce/advisories?${qs.toString()}`);
  },
  async listA10CaseAdvisories(scope: ClientWorkforceScope): Promise<{ items: ClientA10InspectionItem[] }> {
    return this.listA10Inspections(scope);
  },
  async submitA10Job(payload: Record<string, unknown>): Promise<{ job: { job_id: string; [key: string]: any }; created: boolean }> {
    return apiRequest('/ai-workforce/a10/jobs', {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async processA10Job(jobId: string, tenantId: string): Promise<unknown> {
    return apiRequest(`/ai-workforce/a10/jobs/${encodeURIComponent(jobId)}/process`, {
      method: 'POST',
      body: JSON.stringify({ tenantId }),
    });
  },
  async decideAdvisory(advisoryId: string, decision: 'ACCEPT' | 'REJECT' | string, note?: string): Promise<ClientWorkforceAdvisory> {
    return apiRequest(`/ai-workforce/advisories/${encodeURIComponent(advisoryId)}/decision`, {
      method: 'POST',
      body: JSON.stringify({ decision, note }),
    });
  },
  async recordDecision(advisoryId: string, payload: Record<string, unknown>): Promise<ClientWorkforceAdvisory> {
    return apiRequest(`/ai-workforce/advisories/${encodeURIComponent(advisoryId)}/decision`, {
      method: 'POST',
      body: JSON.stringify(payload),
    });
  },
  async listA10Inspections(scope: ClientWorkforceScope): Promise<{ items: ClientA10InspectionItem[] }> {
    const qs = new URLSearchParams({
      tenantId: scope.tenant_id,
      clientId: scope.client_id,
      ...(scope.tax_case_id ? { caseId: scope.tax_case_id } : {}),
    });
    return apiRequest(`/ai-workforce/a10-inspections?${qs.toString()}`);
  },
};
