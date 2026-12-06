import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export interface ClientWorkforceAdvisory {
  agent_id: string;
  status: string;
  summary: string;
  advisory?: Record<string, unknown>;
}

export function workforceErrorMessage(error: unknown): string {
  return (error as Error)?.message || 'AI Workforce advisory unavailable in this workspace.';
}

export const aiWorkforceService = {
  async executeAgent(
    agentId: string,
    body: {
      request_id: string;
      scope: {
        tenant_id: string;
        client_id: string;
        tax_case_id: string;
        tax_year: number;
      };
      workflow_stage: number;
      payload: Record<string, unknown>;
    },
  ): Promise<{ advisory: ClientWorkforceAdvisory }> {
    const token = getStoredToken();
    const res = await fetch(
      apiEndpoint(`/api/ai-workforce/agents/${encodeURIComponent(agentId)}/execute`),
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(body),
      },
    );
    if (!res.ok) {
      const err = await res.json().catch(() => ({}));
      throw new Error(err?.error || `Agent execution failed (${res.status}).`);
    }
    return res.json();
  },
};
