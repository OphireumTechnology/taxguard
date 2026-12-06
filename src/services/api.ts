import { apiEndpoint } from '../config/apiEndpoint';

const TOKEN_STORAGE_KEY = 'taxguard_auth_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return window.localStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

async function request<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...((init.headers as Record<string, string>) || {}),
  };
  const res = await fetch(apiEndpoint(path), {
    ...init,
    headers,
  });
  const payload = await res.json().catch(() => null);
  if (!res.ok) {
    const err = new Error(payload?.error || payload?.message || `HTTP ${res.status}`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = payload?.code;
    throw err;
  }
  return payload as T;
}

export const api = {
  admin: {
    getSystemHealth() {
      return request('/api/admin/system-health');
    },
  },
  superAdmin: {
    getSession() {
      return request('/api/super-admin/session');
    },
    recordDashboardView(dashboard: string) {
      return request('/api/super-admin/dashboard-view', {
        method: 'POST',
        body: JSON.stringify({ dashboard }),
      });
    },
  },
  caseAuthority: {
    getAiControlCenter(
      view: string,
      params: Record<string, unknown> = {},
      signal?: AbortSignal,
    ) {
      const qs = new URLSearchParams({ view });
      for (const [k, v] of Object.entries(params)) {
        if (v !== undefined && v !== null && v !== '') qs.set(k, String(v));
      }
      return request(`/api/ai-governance/control-center?${qs.toString()}`, { signal });
    },
    listAiKillSwitches(signal?: AbortSignal) {
      return request('/api/ai-governance/kill-switches', { signal });
    },
    activateAiKillSwitch(payload: object) {
      return request('/api/ai-governance/kill-switches', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    getAiCommandCenterMasterPlanImage(signal?: AbortSignal) {
      return request('/api/ai-governance/master-plan-image', { signal });
    },
  },
  clientDashboard: {
    read<T = any>(
      resource: string,
      clientId: string,
      taxYear: number,
      signal?: AbortSignal,
      engagementId?: string,
    ): Promise<T> {
      const qs = new URLSearchParams({
        resource,
        clientId,
        taxYear: String(taxYear),
        ...(engagementId ? { engagementId } : {}),
      });
      return request<T>(`/api/client-dashboard/read?${qs.toString()}`, { signal });
    },
    saveQuestionnaire(
      clientId: string,
      taxYear: number,
      answers: object,
      version: number,
      engagementId?: string,
    ) {
      return request('/api/client-dashboard/questionnaire', {
        method: 'POST',
        body: JSON.stringify({ clientId, taxYear, answers, version, engagementId }),
      });
    },
    respond(
      taxYear: number,
      requestId: string,
      content: string,
      engagementId?: string,
    ) {
      return request('/api/client-dashboard/requests/respond', {
        method: 'POST',
        body: JSON.stringify({ taxYear, requestId, content, engagementId }),
      });
    },
    createCollectionRequest(
      clientId: string,
      taxYear: number,
      engagementId: string,
      payload: object,
      idempotencyKey?: string,
    ) {
      return request('/api/client-dashboard/collection-requests', {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: JSON.stringify({ clientId, taxYear, engagementId, ...payload }),
      });
    },
    resolveCollectionRequest(
      clientId: string,
      taxYear: number,
      engagementId: string,
      requestId: string,
      rowVersion: number,
    ) {
      return request('/api/client-dashboard/collection-requests/resolve', {
        method: 'POST',
        body: JSON.stringify({ clientId, taxYear, engagementId, requestId, rowVersion }),
      });
    },
  },
  profile: {
    updateOrdinary(updates: object) {
      return request('/api/client/profile/ordinary', {
        method: 'PATCH',
        body: JSON.stringify(updates),
      });
    },
    requestAmendment(payload: object) {
      return request('/api/client/profile/amendment', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
  },
  staffAccess: {
    sessions(signal?: AbortSignal) {
      return request('/api/staff-access/sessions', { signal });
    },
    revokeSession(sessionId: string, signal?: AbortSignal) {
      return request(`/api/staff-access/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
        signal,
      });
    },
    revokeOtherSessions(signal?: AbortSignal) {
      return request('/api/staff-access/sessions/others', { method: 'DELETE', signal });
    },
    revokeMemberSessions(uid: string, reason: string, signal?: AbortSignal) {
      return request(`/api/staff-access/members/${encodeURIComponent(uid)}/sessions`, {
        method: 'DELETE',
        body: JSON.stringify({ reason }),
        signal,
      });
    },
    securityEvents(signal?: AbortSignal) {
      return request('/api/staff-access/security-events', { signal });
    },
    createInvitation(payload: object, signal?: AbortSignal) {
      return request('/api/staff-access/invitations', {
        method: 'POST',
        body: JSON.stringify(payload),
        signal,
      });
    },
    revokeInvitation(id: string, signal?: AbortSignal) {
      return request(`/api/staff-access/invitations/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        signal,
      });
    },
    approveMember(uid: string, signal?: AbortSignal) {
      return request(`/api/staff-access/members/${encodeURIComponent(uid)}/approve`, {
        method: 'POST',
        signal,
      });
    },
    changeMemberStatus(
      uid: string,
      action: string,
      reason: string,
      signal?: AbortSignal,
    ) {
      return request(`/api/staff-access/members/${encodeURIComponent(uid)}/status`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
        signal,
      });
    },
    requestRecovery(input: object, signal?: AbortSignal) {
      return request('/api/staff-access/recovery', {
        method: 'POST',
        body: JSON.stringify(input),
        signal,
      });
    },
    approveRecovery(requestId: string, signal?: AbortSignal) {
      return request(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/approve`, {
        method: 'POST',
        signal,
      });
    },
    completeRecovery(requestId: string, signal?: AbortSignal) {
      return request(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/complete`, {
        method: 'POST',
        signal,
      });
    },
    cancelRecovery(requestId: string, reason: string, signal?: AbortSignal) {
      return request(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
        signal,
      });
    },
    retryRecovery(requestId: string, signal?: AbortSignal) {
      return request(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/retry`, {
        method: 'POST',
        signal,
      });
    },
    recoveryHistory(requestId: string, signal?: AbortSignal) {
      return request(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/history`, {
        signal,
      });
    },
  },
};
