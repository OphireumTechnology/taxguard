/** Permanent, read-only Stage 01 status. Does not unlock or infer workflow stages. */
import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export interface PortalOnboardingStatus {
  clientId: string;
  status: 'DRAFT' | 'SUBMITTED' | 'CHANGES_REQUESTED' | 'APPROVED';
  revision: number;
  updatedAt: string | null;
}

export async function getPortalOnboardingStatus(expectedClientId: string): Promise<PortalOnboardingStatus> {
  const token = getStoredToken();
  if (!token) throw new Error('AUTH_REQUIRED');
  const response = await fetch(apiEndpoint('/api/portal/onboarding/status'), {
    method: 'GET', cache: 'no-store', credentials: 'omit',
    headers: { Authorization: `Bearer ${token}`, 'x-session-token': token, Accept: 'application/json' },
  });
  const payload = await response.json().catch(() => null);
  if (getStoredToken() !== token) throw new Error('SESSION_CHANGED');
  if (!response.ok) throw new Error('ONBOARDING_STATUS_UNAVAILABLE');
  if (!payload || payload.clientId !== expectedClientId ||
      !['DRAFT','SUBMITTED','CHANGES_REQUESTED','APPROVED'].includes(payload.status) ||
      !Number.isSafeInteger(payload.revision) || payload.revision < 1) {
    throw new Error('ONBOARDING_STATUS_UNAVAILABLE');
  }
  return {
    clientId: payload.clientId, status: payload.status, revision: payload.revision,
    updatedAt: typeof payload.updatedAt === 'string' ? payload.updatedAt : null,
  };
}
