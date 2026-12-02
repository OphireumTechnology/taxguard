import type { User } from '../types';
import { apiEndpoint } from '../config/apiEndpoint';

const TOKEN_STORAGE_KEY = 'taxguard_session_token';

export function getStoredToken(): string | null {
  if (typeof window === 'undefined') return null;
  try {
    return localStorage.getItem(TOKEN_STORAGE_KEY) || sessionStorage.getItem(TOKEN_STORAGE_KEY);
  } catch {
    return null;
  }
}

export function setStoredToken(token: string): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(TOKEN_STORAGE_KEY, token);
  } catch {
    // ignore
  }
}

export function clearStoredToken(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore
  }
}

export async function apiRequest<T = any>(path: string, options: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const headers = new Headers(options.headers || {});
  if (!headers.has('Content-Type') && !(options.body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
  }
  if (token && !headers.has('Authorization')) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const url = path.startsWith('/api/') ? apiEndpoint(path) : path;
  const res = await fetch(url, { ...options, headers, cache: 'no-store' });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('taxguard:session-expired'));
  }
  if (!res.ok) {
    const err: any = new Error(data?.error || data?.message || `Request failed (${res.status})`);
    err.status = res.status;
    err.code = data?.code;
    err.data = data;
    throw err;
  }
  return data as T;
}

export const api = {
  auth: {
    getMe: () => apiRequest<any>('/api/auth/me'),
    getAuthoritativeProfile: () => apiRequest<any>('/api/auth/profile'),
    login: (
      email: string,
      password: string,
      mfaCode?: string
    ): Promise<{ token?: string; user?: User; mfaRequired?: boolean; [key: string]: any }> =>
      apiRequest<any>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password, ...(mfaCode ? { mfaCode } : {}) }),
      }).then((res) => {
        if (res?.token) setStoredToken(res.token);
        return res;
      }),
    logout: () => apiRequest<any>('/api/auth/logout', { method: 'POST' }).catch(() => ({ success: true })),
    supabaseSession: (payload: { accessToken: string; portal?: 'staff' | 'client' }) =>
      apiRequest<any>('/api/auth/supabase-session', {
        method: 'POST',
        body: JSON.stringify(payload),
      }).then((res) => {
        if (res?.token) setStoredToken(res.token);
        return res;
      }),
  },
  documents: {
    getByClient: (clientId: string, taxYear?: number) =>
      apiRequest<any>(`/api/documents?clientId=${encodeURIComponent(clientId)}${taxYear ? `&taxYear=${taxYear}` : ''}`).catch(() => []),
  },
  engagements: {
    getByClient: (clientId: string, taxYear?: number) =>
      apiRequest<any>(`/api/engagements?clientId=${encodeURIComponent(clientId)}${taxYear ? `&taxYear=${taxYear}` : ''}`).catch(() => []),
  },
  messages: {
    getByClient: (clientId: string) =>
      apiRequest<any>(`/api/messages?clientId=${encodeURIComponent(clientId)}`).catch(() => []),
  },
  appointments: {
    getByClient: (clientId: string) =>
      apiRequest<any>(`/api/appointments?clientId=${encodeURIComponent(clientId)}`).catch(() => []),
  },
  invoices: {
    getByClient: (clientId: string) =>
      apiRequest<any>(`/api/invoices?clientId=${encodeURIComponent(clientId)}`).catch(() => []),
  },
  accountant: {
    getCases: (signal?: AbortSignal) => apiRequest<any>('/api/accountant/cases', { signal }),
  },
  careers: {
    getJobs: () => apiRequest<any>('/api/careers/jobs'),
    getApplicants: () => apiRequest<any>('/api/careers/applicants'),
    apply: (payload: any) =>
      apiRequest<any>('/api/careers/apply', { method: 'POST', body: JSON.stringify(payload) }),
    updateApplicant: (id: string, payload: any) =>
      apiRequest<any>(`/api/careers/applicants/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: JSON.stringify(payload),
      }),
  },
  onboarding: {
    getState: () => apiRequest<any>('/api/onboarding/state'),
    saveStep: (data: any) =>
      apiRequest<any>('/api/onboarding/step', { method: 'POST', body: JSON.stringify(data) }),
    submitDossier: () => apiRequest<any>('/api/onboarding/submit', { method: 'POST' }),
  },
  security: {
    runNegativeTests: () => apiRequest<any>('/api/security/negative-tests', { method: 'POST' }),
  },
  admin: {
    getAuditLogs: () => apiRequest<any>('/api/admin/audit-logs'),
    getSystemHealth: () => apiRequest<any>('/api/admin/system-health'),
    getProviderReadiness: () => apiRequest<any>('/api/admin/provider-readiness'),
    updatePlanPrice: (planId: string, newPrice: number, changeReason?: string, currency = 'USD') =>
      apiRequest<any>(`/api/admin/plans/${encodeURIComponent(planId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ price: newPrice, changeReason, currency }),
      }),
    setUserStatus: (userId: string, statusOrPayload: any, reason?: string, confirmation?: boolean) =>
      apiRequest<any>(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
        method: 'PATCH',
        body: JSON.stringify(
          typeof statusOrPayload === 'string'
            ? { status: statusOrPayload, reason, confirmation }
            : statusOrPayload
        ),
      }),
    reassignClient: (clientId: string, accountantId: string, reviewerId?: string, reason?: string) =>
      apiRequest<any>('/api/admin/reassign-client', {
        method: 'POST',
        body: JSON.stringify({ clientId, accountantId, reviewerId, reason }),
      }),
  },
  superAdmin: {
    getSession: () => apiRequest<any>('/api/super-admin/session'),
    recordDashboardView: (view: string) =>
      apiRequest<any>('/api/super-admin/dashboard-view', {
        method: 'POST',
        body: JSON.stringify({ view }),
      }).catch(() => ({})),
  },
  taxForms: {
    getCatalog: (params?: Record<string, any>) => {
      const qs = params ? '?' + new URLSearchParams(params as any).toString() : '';
      return apiRequest<any>(`/api/tax-forms/catalog${qs}`);
    },
  },
  profile: {
    updateOrdinary: (payload: any) =>
      apiRequest<any>('/api/profile/update', { method: 'PATCH', body: JSON.stringify(payload) }),
    requestAmendment: (payload: any) =>
      apiRequest<any>('/api/profile/amendment', { method: 'POST', body: JSON.stringify(payload) }),
  },
  clientDashboard: {
    read: <T = any>(
      kindOrClientId?: string,
      clientIdOrTaxYear?: string | number,
      taxYearArg?: number,
      signal?: AbortSignal,
      engagementId?: string
    ): Promise<T> => {
      const qs = new URLSearchParams();
      if (kindOrClientId) qs.set('kind', kindOrClientId);
      if (typeof clientIdOrTaxYear === 'string') qs.set('clientId', clientIdOrTaxYear);
      else if (typeof clientIdOrTaxYear === 'number') qs.set('taxYear', String(clientIdOrTaxYear));
      if (typeof taxYearArg === 'number') qs.set('taxYear', String(taxYearArg));
      if (engagementId) qs.set('engagementId', engagementId);
      return apiRequest<T>(`/api/client-portal/dashboard?${qs.toString()}`, { signal });
    },
    respond: (
      taxYearOrPayload: number | Record<string, any>,
      requestId?: string,
      reply?: string,
      engagementId?: string
    ) => {
      const body =
        typeof taxYearOrPayload === 'number'
          ? { taxYear: taxYearOrPayload, requestId, reply, engagementId }
          : taxYearOrPayload;
      return apiRequest<any>('/api/client-portal/respond', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    saveQuestionnaire: (
      clientIdOrPayload: string | Record<string, any>,
      taxYear?: number,
      answers?: any,
      revision?: number,
      engagementId?: string
    ) => {
      const body =
        typeof clientIdOrPayload === 'string'
          ? { clientId: clientIdOrPayload, taxYear, answers, revision, engagementId }
          : clientIdOrPayload;
      return apiRequest<any>('/api/client-portal/questionnaire', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    createCollectionRequest: (
      clientIdOrPayload: string | Record<string, any>,
      taxYear?: number,
      engagementId?: string,
      payload?: Record<string, any>,
      idempotencyKey?: string
    ) => {
      const body =
        typeof clientIdOrPayload === 'string'
          ? { clientId: clientIdOrPayload, taxYear, engagementId, ...payload, idempotencyKey }
          : clientIdOrPayload;
      return apiRequest<any>('/api/client-portal/collection-requests', {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
    resolveCollectionRequest: (
      clientIdOrId: string,
      taxYearOrPayload?: number | Record<string, any>,
      engagementId?: string,
      requestId?: string,
      rowVersion?: number
    ) => {
      const targetId = requestId || clientIdOrId;
      const body =
        typeof taxYearOrPayload === 'number'
          ? { clientId: clientIdOrId, taxYear: taxYearOrPayload, engagementId, requestId: targetId, rowVersion }
          : taxYearOrPayload || {};
      return apiRequest<any>(`/api/client-portal/collection-requests/${encodeURIComponent(targetId)}/resolve`, {
        method: 'POST',
        body: JSON.stringify(body),
      });
    },
  },
  reviewer: {
    decide: (caseOrScope: string | Record<string, any>, payload: any) => {
      const caseId =
        typeof caseOrScope === 'string'
          ? caseOrScope
          : String(caseOrScope?.engagementId || caseOrScope?.clientId || 'case');
      return apiRequest<any>(`/api/cases/${encodeURIComponent(caseId)}/reviewer-decision`, {
        method: 'POST',
        body: JSON.stringify({ scope: caseOrScope, ...payload }),
      });
    },
  },
  staffAccess: {
    listDirectory: (query?: Record<string, any>, signal?: AbortSignal) => {
      const qs = query ? '?' + new URLSearchParams(query as any).toString() : '';
      return apiRequest<any>(`/api/staff-access/directory${qs}`, { signal });
    },
    listRecoveries: (query?: Record<string, any>, signal?: AbortSignal) => {
      const qs = query ? '?' + new URLSearchParams(query as any).toString() : '';
      return apiRequest<any>(`/api/staff-access/mfa-recovery${qs}`, { signal });
    },
    createInvitation: (input: any, signal?: AbortSignal) =>
      apiRequest<any>('/api/staff-access/invitations', { method: 'POST', body: JSON.stringify(input), signal }),
    approveMember: (memberId: string, signal?: AbortSignal) =>
      apiRequest<any>(`/api/staff-access/members/${encodeURIComponent(memberId)}/approve`, { method: 'POST', signal }),
    changeMemberStatus: (memberId: string, action: string, reason?: string, signal?: AbortSignal) =>
      apiRequest<any>(`/api/staff-access/members/${encodeURIComponent(memberId)}/status`, {
        method: 'POST',
        body: JSON.stringify({ action, reason }),
        signal,
      }),
    revokeInvitation: (id: string, signal?: AbortSignal) =>
      apiRequest<any>(`/api/staff-access/invitations/${encodeURIComponent(id)}/revoke`, { method: 'POST', signal }),
    requestRecovery: (input: any, signal?: AbortSignal) =>
      apiRequest<any>('/api/staff-access/mfa-recovery/request', { method: 'POST', body: JSON.stringify(input), signal }),
    approveRecovery: (id: string, payloadOrSignal?: any, maybeSignal?: AbortSignal) => {
      const signal = payloadOrSignal instanceof AbortSignal ? payloadOrSignal : maybeSignal;
      const bodyPayload = payloadOrSignal instanceof AbortSignal ? {} : payloadOrSignal || {};
      return apiRequest<any>(`/api/staff-access/mfa-recovery/${encodeURIComponent(id)}/approve`, {
        method: 'POST',
        body: JSON.stringify(bodyPayload),
        signal,
      });
    },
    cancelRecovery: (id: string, reasonOrSignal?: string | AbortSignal, maybeSignal?: AbortSignal) => {
      const signal = reasonOrSignal instanceof AbortSignal ? reasonOrSignal : maybeSignal;
      const reason = typeof reasonOrSignal === 'string' ? reasonOrSignal : undefined;
      return apiRequest<any>(`/api/staff-access/mfa-recovery/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
        signal,
      });
    },
    completeRecovery: (id: string, signal?: AbortSignal) =>
      apiRequest<any>(`/api/staff-access/mfa-recovery/${encodeURIComponent(id)}/complete`, { method: 'POST', signal }),
    retryRecovery: (id: string, signal?: AbortSignal) =>
      apiRequest<any>(`/api/staff-access/mfa-recovery/${encodeURIComponent(id)}/retry`, { method: 'POST', signal }),
    recoveryHistory: (queryOrId?: string | Record<string, any>, signal?: AbortSignal) => {
      const qs =
        typeof queryOrId === 'string'
          ? `?requestId=${encodeURIComponent(queryOrId)}`
          : queryOrId
            ? '?' + new URLSearchParams(queryOrId as any).toString()
            : '';
      return apiRequest<any>(`/api/staff-access/mfa-recovery/history${qs}`, { signal });
    },
    sessions: (signal?: AbortSignal) => apiRequest<any>('/api/staff-access/sessions', { signal }),
    revokeSession: (id: string, reasonOrSignal?: string | AbortSignal, maybeSignal?: AbortSignal) => {
      const signal = reasonOrSignal instanceof AbortSignal ? reasonOrSignal : maybeSignal;
      const reason = typeof reasonOrSignal === 'string' ? reasonOrSignal : undefined;
      return apiRequest<any>(`/api/staff-access/sessions/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
        signal,
      });
    },
    revokeOtherSessions: (reasonOrSignal?: string | AbortSignal, maybeSignal?: AbortSignal) => {
      const signal = reasonOrSignal instanceof AbortSignal ? reasonOrSignal : maybeSignal;
      const reason = typeof reasonOrSignal === 'string' ? reasonOrSignal : undefined;
      return apiRequest<any>('/api/staff-access/sessions/revoke-others', {
        method: 'POST',
        body: JSON.stringify({ reason }),
        signal,
      });
    },
    revokeMemberSessions: (memberId: string, reason?: string, signal?: AbortSignal) =>
      apiRequest<any>(`/api/staff-access/members/${encodeURIComponent(memberId)}/revoke-sessions`, {
        method: 'POST',
        body: JSON.stringify({ reason }),
        signal,
      }),
    securityEvents: (signal?: AbortSignal) => apiRequest<any>('/api/staff-access/security-events', { signal }),
  },
  caseAuthority: {
    getAiControlCenter: (
      viewOrSignal?: string | AbortSignal,
      filters?: Record<string, any>,
      signalArg?: AbortSignal
    ): Promise<any> => {
      const signal = viewOrSignal instanceof AbortSignal ? viewOrSignal : signalArg;
      const qs = new URLSearchParams();
      if (typeof viewOrSignal === 'string') qs.set('view', viewOrSignal);
      if (filters) {
        for (const [k, v] of Object.entries(filters)) {
          if (v !== undefined && v !== null) qs.set(k, String(v));
        }
      }
      const queryStr = qs.toString();
      return apiRequest<any>(`/api/case-authority/ai-control-center${queryStr ? `?${queryStr}` : ''}`, { signal });
    },
    getAiCommandCenterMasterPlanImage: (signal?: AbortSignal) =>
      apiRequest<any>('/api/case-authority/master-plan-image', { signal }),
    listAiKillSwitches: (signal?: AbortSignal) =>
      apiRequest<any>('/api/case-authority/ai-kill-switches', { signal }),
    activateAiKillSwitch: (
      payloadOrId: any,
      reasonArg?: string,
      signalArg?: AbortSignal
    ) => {
      const body =
        typeof payloadOrId === 'string'
          ? { scope: payloadOrId, reason: reasonArg }
          : payloadOrId;
      return apiRequest<any>('/api/case-authority/ai-kill-switches', {
        method: 'POST',
        body: JSON.stringify(body),
        signal: signalArg,
      });
    },
  },
};
