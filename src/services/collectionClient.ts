import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export async function submitWaiverClaim(
  clientId: string,
  taxYear: number,
  requirementId: string,
  reason: string,
  engagementId?: string,
): Promise<{ recorded: boolean }> {
  const token = getStoredToken();
  const res = await fetch(apiEndpoint('/api/stage-two/waiver-claims'), {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: JSON.stringify({ clientId, taxYear, requirementId, reason, engagementId }),
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new Error(err?.error || `Waiver request failed (${res.status}).`);
  }
  return res.json().catch(() => ({ recorded: true }));
}
