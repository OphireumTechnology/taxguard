import { apiRequest } from './api';

export async function submitWaiverClaim(
  clientIdOrPayload: string | Record<string, unknown>,
  taxYear?: number,
  requirementId?: string,
  reason?: string,
  engagementId?: string
): Promise<{ ok: boolean; [key: string]: any }> {
  const body =
    typeof clientIdOrPayload === 'string'
      ? { clientId: clientIdOrPayload, taxYear, requirementId, reason, engagementId }
      : clientIdOrPayload;
  return apiRequest('/collection/waiver', {
    method: 'POST',
    body: JSON.stringify(body),
  });
}
