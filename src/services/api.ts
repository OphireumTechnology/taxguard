import type { LibraryCatalog } from '../taxForms/registry';
import type { StaffInvitationIssueInput, StaffMembershipAction } from '../types/staffAccess';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  return (
    window.localStorage.getItem('taxguard_session_token') ||
    window.localStorage.getItem('token') ||
    null
  );
}

async function apiFetch<T = any>(url: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(init.headers || {});
  if (!headers.has('Content-Type') && init.body && !(init.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
    headers.set('x-session-token', token);
  }
  const res = await fetch(url, { ...init, headers });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(body?.error || body?.message || `Request failed (${res.status})`) as Error & {
      status?: number;
      code?: string;
    };
    err.status = res.status;
    err.code = body?.code;
    throw err;
  }
  return body as T;
}

export const apiRequest = apiFetch;

function readClientDashboard<T = any>(
  resource: string,
  clientId: string,
  taxYear: number,
  signal?: AbortSignal,
  engagementId?: string,
): Promise<T>;
function readClientDashboard<T = any>(
  clientId: string,
  taxYear: number,
  signal?: AbortSignal,
): Promise<T>;
function readClientDashboard<T = any>(
  arg1: string,
  arg2: string | number,
  arg3?: number | AbortSignal,
  arg4?: AbortSignal,
  arg5?: string,
): Promise<T> {
  if (typeof arg2 === 'number') {
    const clientId = arg1;
    const taxYear = arg2;
    const signal = arg3 as AbortSignal | undefined;
    return apiFetch<T>(
      `/api/client/dashboard?clientId=${encodeURIComponent(clientId)}&taxYear=${taxYear}`,
      { signal },
    );
  }
  const resource = arg1;
  const clientId = arg2;
  const taxYear = arg3 as number;
  const signal = arg4;
  const engagementId = arg5;
  const q = new URLSearchParams({
    resource,
    clientId,
    taxYear: String(taxYear),
    ...(engagementId ? { engagementId } : {}),
  });
  return apiFetch<T>(`/api/client/dashboard?${q.toString()}`, { signal });
}

export const api = {
  admin: {
    getSystemHealth: (signal?: AbortSignal) => apiFetch('/api/admin/system-health', { signal }),
  },
  superAdmin: {
    getSession: (signal?: AbortSignal) => apiFetch('/api/super-admin/session', { signal }),
    recordDashboardView: (view: string) =>
      apiFetch('/api/super-admin/dashboard-view', {
        method: 'POST',
        body: JSON.stringify({ view }),
      }),
  },
  taxForms: {
    getCatalog: (signal?: AbortSignal) => apiFetch<LibraryCatalog>('/api/tax-forms', { signal }),
  },
  clientDashboard: {
    read: readClientDashboard,
    respond: <T = any>(
      payloadOrTaxYear: Record<string, any> | number,
      requestId?: string,
      content?: string,
      engagementId?: string,
    ): Promise<T> => {
      const payload =
        typeof payloadOrTaxYear === 'object'
          ? payloadOrTaxYear
          : { taxYear: payloadOrTaxYear, requestId, content, engagementId };
      return apiFetch<T>('/api/client/collection-requests/respond', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    saveQuestionnaire: <T = any>(
      payloadOrClientId: Record<string, any> | string,
      taxYear?: number,
      answers?: unknown,
      revision?: number,
      engagementId?: string,
    ): Promise<T> => {
      const payload =
        typeof payloadOrClientId === 'object'
          ? payloadOrClientId
          : { clientId: payloadOrClientId, taxYear, answers, revision, engagementId };
      return apiFetch<T>('/api/client/questionnaire', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
    },
    createCollectionRequest: <T = any>(
      payloadOrClientId: Record<string, any> | string,
      taxYear?: number,
      engagementId?: string,
      draft?: Record<string, any>,
      idempotencyKey?: string,
    ): Promise<T> => {
      const payload =
        typeof payloadOrClientId === 'object'
          ? payloadOrClientId
          : { clientId: payloadOrClientId, taxYear, engagementId, ...(draft || {}) };
      return apiFetch<T>('/api/client/collection-requests', {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : undefined,
        body: JSON.stringify(payload),
      });
    },
    resolveCollectionRequest: <T = any>(
      requestIdOrClientId: string,
      payloadOrTaxYear?: Record<string, any> | number,
      engagementId?: string,
      requestIdArg?: string,
      rowVersion?: number,
    ): Promise<T> => {
      if (typeof payloadOrTaxYear === 'number') {
        const reqId = requestIdArg || '';
        return apiFetch<T>(`/api/client/collection-requests/${encodeURIComponent(reqId)}/resolve`, {
          method: 'POST',
          body: JSON.stringify({
            clientId: requestIdOrClientId,
            taxYear: payloadOrTaxYear,
            engagementId,
            requestId: reqId,
            rowVersion,
          }),
        });
      }
      return apiFetch<T>(`/api/client/collection-requests/${encodeURIComponent(requestIdOrClientId)}/resolve`, {
        method: 'POST',
        body: JSON.stringify(payloadOrTaxYear || {}),
      });
    },
  },
  profile: {
    updateOrdinary: (payload: Record<string, any>) =>
      apiFetch('/api/client/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
    requestAmendment: (payload: Record<string, any>) =>
      apiFetch('/api/client/profile/amendment', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  reviewer: {
    decide: (
      scope: { tenantId: string; clientId: string; engagementId: string; taxYear: number },
      payload: {
        version?: number;
        operationId: string;
        returnId: string;
        decision: 'APPROVE' | 'RETURN';
        reason: string;
        corrections?: string;
        confirmed: boolean;
      },
    ) =>
      apiFetch('/api/workspace/reviewer/decide', {
        method: 'POST',
        body: JSON.stringify({ scope, ...payload }),
      }),
  },
  caseAuthority: {
    getAiControlCenter: (
      viewOrSignal?: string | AbortSignal,
      query?: Record<string, string>,
      signal?: AbortSignal,
    ) => {
      if (typeof viewOrSignal === 'string') {
        const params = new URLSearchParams({ view: viewOrSignal, ...(query || {}) });
        return apiFetch(`/api/admin/ai-control-center?${params.toString()}`, { signal });
      }
      return apiFetch('/api/admin/ai-control-center', { signal: viewOrSignal });
    },
    listAiKillSwitches: (signal?: AbortSignal) => apiFetch('/api/admin/ai-kill-switches', { signal }),
    activateAiKillSwitch: (payload: Record<string, any>) =>
      apiFetch('/api/admin/ai-kill-switches', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    getAiCommandCenterMasterPlanImage: (signal?: AbortSignal) =>
      apiFetch('/api/admin/ai-command-center/master-plan', { signal }),
  },
  staffAccess: {
    createInvitation: (payload: StaffInvitationIssueInput, signal?: AbortSignal) =>
      apiFetch('/api/staff-access/invitations', {
        method: 'POST',
        body: JSON.stringify(payload),
        signal,
      }),
    revokeInvitation: (id: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/invitations/${encodeURIComponent(id)}/revoke`, { method: 'POST', signal }),
    approveMember: (uid: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/members/${encodeURIComponent(uid)}/approve`, { method: 'POST', signal }),
    changeMemberStatus: (uid: string, action: StaffMembershipAction, reason: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/members/${encodeURIComponent(uid)}/status`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
        signal,
      }),
    requestRecovery: (payload: Record<string, any>, signal?: AbortSignal) =>
      apiFetch('/api/staff-access/recovery', {
        method: 'POST',
        body: JSON.stringify(payload),
        signal,
      }),
    approveRecovery: (requestId: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/approve`, { method: 'POST', signal }),
    completeRecovery: (requestId: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/complete`, { method: 'POST', signal }),
    cancelRecovery: (requestId: string, reason: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
        signal,
      }),
    retryRecovery: (requestId: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/retry`, { method: 'POST', signal }),
    recoveryHistory: (requestId: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/recovery/${encodeURIComponent(requestId)}/history`, { signal }),
    sessions: (signal?: AbortSignal) => apiFetch('/api/staff-access/sessions', { signal }),
    revokeSession: (sessionId: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE', signal }),
    revokeOtherSessions: (signal?: AbortSignal) =>
      apiFetch('/api/staff-access/sessions/others', { method: 'DELETE', signal }),
    revokeMemberSessions: (uid: string, reason: string, signal?: AbortSignal) =>
      apiFetch(`/api/staff-access/members/${encodeURIComponent(uid)}/sessions/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
        signal,
      }),
    securityEvents: (signal?: AbortSignal) => apiFetch('/api/staff-access/security-events', { signal }),
  },
};
