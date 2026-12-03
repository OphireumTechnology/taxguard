import { apiRequest } from './api';

export const LiveWorkflowApi: Record<string, any> = {
  async provisionClientOnboarding(taxYear = 2025): Promise<any> {
    return apiRequest('/api/workflow/provision', {
      method: 'POST',
      body: { taxYear },
    });
  },
  async getWorkflowState(taxYear = 2025): Promise<any> {
    return apiRequest(`/api/workflow/state?taxYear=${encodeURIComponent(String(taxYear))}`);
  },
  async getScopedWorkflowBundle(taxYear = 2025): Promise<any> {
    return apiRequest(`/api/workflow/bundle?taxYear=${encodeURIComponent(String(taxYear))}`);
  },
  async saveStageOne(...args: any[]): Promise<any> {
    const payload = args.length === 1 ? args[0] : { taxYear: args[0], data: args[1] };
    return apiRequest('/api/workflow/stage1', {
      method: 'POST',
      body: payload,
    });
  },
  async completeStageOne(...args: any[]): Promise<any> {
    const payload = args.length === 1 ? args[0] : { taxYear: args[0], data: args[1] };
    return apiRequest('/api/workflow/stage1/complete', {
      method: 'POST',
      body: payload,
    });
  },
  async advanceStage(stage: number, payload?: Record<string, any>): Promise<any> {
    return apiRequest(`/api/workflow/stage/${stage}/advance`, {
      method: 'POST',
      body: payload || {},
    });
  },
};
