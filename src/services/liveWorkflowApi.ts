import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export const LiveWorkflowApi = {
  async getScopedWorkflowBundle(taxYear: number, signal?: AbortSignal) {
    const token = getStoredToken();
    const res = await fetch(
      apiEndpoint(`/api/live-workflow/bundle?taxYear=${encodeURIComponent(String(taxYear))}`),
      {
        headers: {
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
      },
    );
    if (!res.ok) throw new Error(`Unable to read live workflow bundle (${res.status}).`);
    return res.json();
  },
  async completeStageOne(
    taxYearOrPayload: number | Record<string, unknown>,
    dossier?: unknown,
  ) {
    const payload =
      typeof taxYearOrPayload === 'number'
        ? { taxYear: taxYearOrPayload, dossier }
        : taxYearOrPayload;
    const token = getStoredToken();
    const res = await fetch(apiEndpoint('/api/live-workflow/stage-one/complete'), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) throw new Error(`Unable to complete Stage 1 (${res.status}).`);
    return res.json();
  },
};
