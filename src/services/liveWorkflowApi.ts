import { apiRequest } from './api';

export interface LiveWorkflowState {
  clientId: string;
  taxYear: number;
  environment?: string;
  activeStage: number;
  stage1?: { status?: string; [key: string]: any };
  stages?: Record<string, any>;
  [key: string]: any;
}

export interface LiveWorkflowEligibility {
  taxYear: number;
  stage2Eligible: boolean;
  stage3Eligible: boolean;
  eligibleStages: number[];
  [key: string]: any;
}

export const LiveWorkflowApi = {
  getState: (taxYear = 2025) =>
    apiRequest<LiveWorkflowState>(`/api/live-workflow/state?taxYear=${encodeURIComponent(String(taxYear))}`),
  getEligibility: (taxYear = 2025) =>
    apiRequest<LiveWorkflowEligibility>(`/api/live-workflow/eligibility?taxYear=${encodeURIComponent(String(taxYear))}`),
  completeStage: (payload: { stage: number; taxYear?: number; data?: Record<string, unknown> }) =>
    apiRequest<any>('/api/live-workflow/complete-stage', {
      method: 'POST',
      body: JSON.stringify(payload),
    }),
  completeStageOne: (taxYear: number, dossier: Record<string, any>) =>
    apiRequest<any>('/api/live-workflow/complete-stage', {
      method: 'POST',
      body: JSON.stringify({ stage: 1, taxYear, data: dossier }),
    }),
  provisionClientOnboarding: (taxYear = 2025) =>
    apiRequest<any>('/api/live-workflow/provision', {
      method: 'POST',
      body: JSON.stringify({ taxYear }),
    }),
  getScopedWorkflowBundle: (taxYear = 2025) =>
    apiRequest<any>(`/api/live-workflow/bundle?taxYear=${encodeURIComponent(String(taxYear))}`),
};
