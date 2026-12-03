import { getStoredToken } from './api';

export async function submitWaiverClaim(
  clientId: string,
  taxYear: number,
  requirementId: string,
  reason: string,
  engagementId?: string,
): Promise<{ status: string }> {
  const token = getStoredToken();
  const res = await fetch('/api/client/collection/waivers', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {}),
    },
    body: JSON.stringify({ clientId, taxYear, requirementId, reason, engagementId }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(body?.error || 'Could not record waiver claim.');
  }
  return body;
}
