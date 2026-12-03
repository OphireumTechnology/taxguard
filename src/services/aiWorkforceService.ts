import { apiRequest } from './api';

export interface ClientWorkforceScope {
  tenant_id: string;
  client_id: string;
  tax_case_id: string;
  tax_year: number;
}

export interface ClientWorkforceAdvisory {
  advisory_id: string;
  agent_id: string;
  agent_name: string;
  status: string;
  summary: string;
  authority_citations: string[];
  required_reviewer_role: string;
  permitted_decisions: string[];
  evidence_fingerprint: string;
  evidence_pins: unknown[];
}

export interface ClientA10InspectionItem {
  advisory: ClientWorkforceAdvisory;
  decisions: Array<{
    decision: string;
    reviewer_uid: string;
    reviewer_role: string;
    rationale?: string;
    decided_at?: string;
  }>;
  stale_evidence: boolean;
  stale_reason?: string;
  live_decision_available: boolean;
  live_decision_block_reason?: string;
}

export function workforceErrorMessage(err: unknown): string {
  if (err && typeof err === 'object' && 'message' in err && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message;
  }
  return 'AI workforce operation failed.';
}

export const aiWorkforceService = {
  async executeAgent(
    agentId: string,
    req: Record<string, unknown>
  ): Promise<{ advisory: ClientWorkforceAdvisory }> {
    return apiRequest(`/api/workforce/agents/${encodeURIComponent(agentId)}/execute`, {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },

  async listCaseAdvisories(
    scope: ClientWorkforceScope
  ): Promise<{ items: ClientWorkforceAdvisory[] }> {
    const q = new URLSearchParams({
      tenantId: scope.tenant_id,
      clientId: scope.client_id,
      taxCaseId: scope.tax_case_id,
      taxYear: String(scope.tax_year),
    });
    return apiRequest(`/api/workforce/advisories?${q.toString()}`);
  },

  async recordDecision(
    advisoryId: string,
    req: Record<string, unknown>
  ): Promise<void> {
    await apiRequest(`/api/workforce/advisories/${encodeURIComponent(advisoryId)}/decisions`, {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },

  async listA10CaseAdvisories(
    scope: ClientWorkforceScope
  ): Promise<{ items: ClientA10InspectionItem[] }> {
    const q = new URLSearchParams({
      tenantId: scope.tenant_id,
      clientId: scope.client_id,
      taxCaseId: scope.tax_case_id,
      taxYear: String(scope.tax_year),
    });
    return apiRequest(`/api/workforce/a10/advisories?${q.toString()}`);
  },

  async submitA10Job(
    req: Record<string, unknown>
  ): Promise<{ job: { job_id: string }; created: boolean }> {
    return apiRequest('/api/workforce/a10/jobs', {
      method: 'POST',
      body: JSON.stringify(req),
    });
  },

  async processA10Job(jobId: string, tenantId: string): Promise<void> {
    await apiRequest(`/api/workforce/a10/jobs/${encodeURIComponent(jobId)}/process`, {
      method: 'POST',
      body: JSON.stringify({ tenant_id: tenantId }),
    });
  },
};
