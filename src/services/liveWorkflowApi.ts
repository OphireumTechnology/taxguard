import { apiRequest } from './api';

export const LiveWorkflowApi = {
  async getScopedWorkflowBundle(taxYear: number): Promise<{ workflow: any; eligibility: any }> {
    return apiRequest(`/api/workflow/authority?taxYear=${taxYear}`);
  },

  async completeStageOne(taxYear: number, dossier: unknown): Promise<{ workflow: any; eligibility: any }> {
    return apiRequest('/api/workflow/stage-one/complete', {
      method: 'POST',
      body: JSON.stringify({ taxYear, dossier }),
    });
  },
};
