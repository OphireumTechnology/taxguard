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
    // ignore storage restrictions
  }
}

export function clearStoredToken(): void {
  if (typeof window === 'undefined') return;
  try {
    localStorage.removeItem(TOKEN_STORAGE_KEY);
    sessionStorage.removeItem(TOKEN_STORAGE_KEY);
  } catch {
    // ignore storage restrictions
  }
}

export class ApiRequestError extends Error {
  status: number;
  code: string;
  body: any;
  constructor(message: string, status: number, code = 'API_ERROR', body?: any) {
    super(message);
    this.name = 'ApiRequestError';
    this.status = status;
    this.code = code;
    this.body = body;
  }
}

export async function apiRequest<T = any>(
  path: string,
  options: {
    method?: string;
    body?: any;
    headers?: Record<string, string>;
    signal?: AbortSignal;
    idempotencyKey?: string;
  } = {}
): Promise<T> {
  const token = getStoredToken();
  const headers: Record<string, string> = {
    Accept: 'application/json',
    ...(options.body !== undefined && !(options.body instanceof FormData)
      ? { 'Content-Type': 'application/json' }
      : {}),
    ...(token ? { Authorization: `Bearer ${token}` } : {}),
    ...(options.idempotencyKey ? { 'Idempotency-Key': options.idempotencyKey } : {}),
    ...(options.headers || {}),
  };

  const response = await fetch(apiEndpoint(path), {
    method: options.method || 'GET',
    headers,
    body:
      options.body === undefined
        ? undefined
        : options.body instanceof FormData
          ? options.body
          : JSON.stringify(options.body),
    signal: options.signal,
    cache: 'no-store',
  });

  if (response.status === 401 && token && typeof window !== 'undefined' && !path.startsWith('/api/auth/')) {
    window.dispatchEvent(new CustomEvent('taxguard:session-expired'));
  }

  const contentType = response.headers.get('content-type') || '';
  const data = contentType.includes('application/json')
    ? await response.json().catch(() => null)
    : await response.text().catch(() => null);

  if (!response.ok) {
    const code = (data && typeof data === 'object' && data.code) || `HTTP_${response.status}`;
    const message =
      (data && typeof data === 'object' && (data.error || data.message)) ||
      `Request failed with status ${response.status}`;
    throw new ApiRequestError(String(message), response.status, String(code), data);
  }

  return data as T;
}

export const api = {
  request: apiRequest,
  auth: {
    async getMe(): Promise<any> {
      return apiRequest('/api/auth/me');
    },
    async login(
      email: string,
      password: string,
      mfaCode?: string
    ): Promise<{ token?: string; user?: import('../types').User; mfaRequired?: boolean; [key: string]: any }> {
      const res = await apiRequest('/api/auth/login', {
        method: 'POST',
        body: { email, password, ...(mfaCode ? { mfaCode } : {}) },
      });
      if (res?.token) setStoredToken(res.token);
      return res;
    },
    async logout(): Promise<void> {
      try {
        await apiRequest('/api/auth/logout', { method: 'POST' });
      } finally {
        clearStoredToken();
      }
    },
    async supabaseSession(payload: { accessToken: string; portal?: 'staff' | 'client' }): Promise<any> {
      const res = await apiRequest('/api/auth/supabase-session', {
        method: 'POST',
        body: payload,
      });
      if (res?.token) setStoredToken(res.token);
      return res;
    },
    async mfaVerify(code: string): Promise<any> {
      return apiRequest('/api/auth/mfa/verify', {
        method: 'POST',
        body: { code },
      });
    },
    async requestPasswordRecovery(email: string): Promise<any> {
      return apiRequest('/api/auth/password-recovery/request', {
        method: 'POST',
        body: { email },
      });
    },
    async completePasswordRecovery(token: string, newPassword: string): Promise<any> {
      return apiRequest('/api/auth/password-recovery/complete', {
        method: 'POST',
        body: { token, newPassword },
      });
    },
  },
  careers: {
    async getJobs(..._args: any[]): Promise<any> {
      return apiRequest('/api/careers/jobs');
    },
    async getJob(id: string, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/careers/jobs/${encodeURIComponent(id)}`);
    },
    async apply(payload: Record<string, any>, ..._args: any[]): Promise<any> {
      return apiRequest('/api/careers/apply', { method: 'POST', body: payload });
    },
    async getApplicants(..._args: any[]): Promise<any> {
      return apiRequest('/api/careers/applicants');
    },
    async updateApplicant(id: string, statusOrPayload: string | Record<string, any>, ..._args: any[]): Promise<any> {
      const body = typeof statusOrPayload === 'string' ? { status: statusOrPayload } : statusOrPayload;
      return apiRequest(`/api/careers/applicants/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body,
      });
    },
  },
  onboarding: {
    async getState(..._args: any[]): Promise<any> {
      return apiRequest('/api/onboarding/state');
    },
    async saveStep(payload: Record<string, any>, ..._args: any[]): Promise<any> {
      return apiRequest('/api/onboarding/step', { method: 'POST', body: payload });
    },
    async submitDossier(payload?: Record<string, any>, ..._args: any[]): Promise<any> {
      return apiRequest('/api/onboarding/submit', { method: 'POST', body: payload || {} });
    },
  },
  admin: {
    async getAuditLogs(params?: Record<string, any>, ..._args: any[]): Promise<any> {
      const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
      return apiRequest(`/api/admin/audit-logs${qs}`);
    },
    async getSystemHealth(..._args: any[]): Promise<{
      healthStatus?: string;
      serverTimestamp?: string;
      status?: string;
      metrics?: Record<string, any>;
      [key: string]: any;
    }> {
      return apiRequest('/api/health');
    },
    async updatePlanPrice(planId: string, price: number, reason?: string, currency = 'USD', ..._args: any[]): Promise<any> {
      return apiRequest(`/api/admin/plans/${encodeURIComponent(planId)}/price`, {
        method: 'PATCH',
        body: { price, reason, currency },
      });
    },
    async setUserStatus(userId: string, payloadOrStatus: any, ..._args: any[]): Promise<any> {
      const body = typeof payloadOrStatus === 'string' ? { status: payloadOrStatus } : payloadOrStatus;
      return apiRequest(`/api/admin/users/${encodeURIComponent(userId)}/status`, {
        method: 'PATCH',
        body,
      });
    },
    async reassignClient(clientId: string, payloadOrStaffId: any, ..._args: any[]): Promise<any> {
      const body = typeof payloadOrStaffId === 'string' ? { staffId: payloadOrStaffId } : payloadOrStaffId;
      return apiRequest(`/api/admin/clients/${encodeURIComponent(clientId)}/reassign`, {
        method: 'POST',
        body,
      });
    },
  },
  security: {
    async runNegativeTests(..._args: any[]): Promise<any> {
      return apiRequest('/api/security/negative-tests', { method: 'POST' });
    },
  },
  profile: {
    async updateOrdinary(payload: Record<string, any>, ..._args: any[]): Promise<any> {
      return apiRequest('/api/client/profile', { method: 'PATCH', body: payload });
    },
    async requestAmendment(payload: Record<string, any>, ..._args: any[]): Promise<any> {
      return apiRequest('/api/client/profile/amendment', { method: 'POST', body: payload });
    },
  },
  reviewer: {
    async decide(caseIdOrScope: any, payload: Record<string, any>, ..._args: any[]): Promise<any> {
      const id = typeof caseIdOrScope === 'string' ? caseIdOrScope : caseIdOrScope?.engagementId || caseIdOrScope?.clientId || 'case';
      return apiRequest(`/api/reviewer/cases/${encodeURIComponent(String(id))}/decision`, {
        method: 'POST',
        body: payload,
      });
    },
  },
  clientDashboard: {
    async read<T = any>(
      sectionOrYear?: string | number,
      clientId?: string,
      taxYear?: number,
      signal?: AbortSignal,
      engagementId?: string
    ): Promise<T> {
      if (typeof sectionOrYear === 'string') {
        const params = new URLSearchParams();
        if (clientId) params.set('clientId', clientId);
        if (taxYear) params.set('taxYear', String(taxYear));
        if (engagementId) params.set('engagementId', engagementId);
        const qs = params.toString();
        return apiRequest<T>(`/api/client/dashboard/${encodeURIComponent(sectionOrYear)}${qs ? `?${qs}` : ''}`, { signal });
      }
      return apiRequest<T>(`/api/client/dashboard${sectionOrYear ? `?taxYear=${sectionOrYear}` : ''}`, { signal });
    },
    async saveQuestionnaire(...args: any[]): Promise<any> {
      return apiRequest('/api/client/questionnaire', { method: 'POST', body: args.length === 1 ? args[0] : { args } });
    },
    async createCollectionRequest(...args: any[]): Promise<any> {
      return apiRequest('/api/client/collection-requests', { method: 'POST', body: args.length === 1 ? args[0] : { args } });
    },
    async resolveCollectionRequest(...args: any[]): Promise<any> {
      const id = String(args[0] || '');
      return apiRequest(`/api/client/collection-requests/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        body: args[1] ?? { args },
      });
    },
    async respond(...args: any[]): Promise<any> {
      const id = String(args[0] || '');
      return apiRequest(`/api/client/collection-requests/${encodeURIComponent(id)}/respond`, {
        method: 'POST',
        body: args[1] ?? { args },
      });
    },
  },
  caseAuthority: {
    async getAiControlCenter(
      view: string,
      query?: Record<string, string | number | boolean | undefined>,
      signal?: AbortSignal
    ): Promise<any> {
      const params = new URLSearchParams();
      if (query) {
        for (const [k, v] of Object.entries(query)) {
          if (v !== undefined && v !== null && v !== '') {
            params.set(k, String(v));
          }
        }
      }
      const qs = params.toString();
      return apiRequest(`/api/ai-governance/control-center/${encodeURIComponent(view)}${qs ? `?${qs}` : ''}`, {
        signal,
      });
    },
    async listAiKillSwitches(signal?: AbortSignal): Promise<any> {
      return apiRequest('/api/ai-governance/kill-switches', { signal });
    },
    async activateAiKillSwitch(payload: Record<string, any>, signal?: AbortSignal): Promise<any> {
      return apiRequest('/api/ai-governance/kill-switches', {
        method: 'POST',
        body: payload,
        signal,
      });
    },
    async getAiCommandCenterMasterPlanImage(signal?: AbortSignal): Promise<Blob> {
      const token = getStoredToken();
      const response = await fetch(apiEndpoint('/api/ai-governance/control-center/master-plan-image'), {
        method: 'GET',
        headers: {
          Accept: 'image/png',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        signal,
        cache: 'no-store',
      });
      if (!response.ok) {
        throw new ApiRequestError(
          `Failed to load master plan image (${response.status})`,
          response.status,
          `HTTP_${response.status}`
        );
      }
      return response.blob();
    },
  },
  staffAccess: {
    async createInvitation(payload: Record<string, any>, ..._args: any[]): Promise<any> {
      return apiRequest('/api/admin/staff/invitations', { method: 'POST', body: payload });
    },
    async revokeInvitation(id: string, payload?: any, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/admin/staff/invitations/${encodeURIComponent(id)}/revoke`, {
        method: 'POST',
        body: typeof payload === 'object' && payload !== null ? payload : {},
      });
    },
    async approveMember(uid: string, payload?: any, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/admin/staff/members/${encodeURIComponent(uid)}/approve`, {
        method: 'POST',
        body: typeof payload === 'object' && payload !== null ? payload : {},
      });
    },
    async changeMemberStatus(uid: string, payload: any, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/admin/staff/members/${encodeURIComponent(uid)}/status`, {
        method: 'POST',
        body: typeof payload === 'object' && payload !== null ? payload : { status: payload },
      });
    },
    async sessions(..._args: any[]): Promise<any> {
      return apiRequest('/api/staff/sessions');
    },
    async revokeSession(sessionId: string, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/staff/sessions/${encodeURIComponent(sessionId)}`, { method: 'DELETE' });
    },
    async revokeOtherSessions(..._args: any[]): Promise<any> {
      return apiRequest('/api/staff/sessions/revoke-others', { method: 'POST' });
    },
    async revokeMemberSessions(uid: string, reason: string, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/admin/staff/members/${encodeURIComponent(uid)}/revoke-sessions`, {
        method: 'POST',
        body: { reason },
      });
    },
    async securityEvents(params?: any, ..._args: any[]): Promise<any> {
      const qs = params && typeof params === 'object' && !('aborted' in params)
        ? '?' + new URLSearchParams(params as Record<string, string>).toString()
        : '';
      return apiRequest(`/api/staff/security-events${qs}`);
    },
    async recoveryHistory(params?: any, ..._args: any[]): Promise<any> {
      const qs = params && typeof params === 'object' && !('aborted' in params)
        ? '?' + new URLSearchParams(params as Record<string, string>).toString()
        : '';
      return apiRequest(`/api/admin/staff/mfa-recovery${qs}`);
    },
    async requestRecovery(payload: any, ..._args: any[]): Promise<any> {
      return apiRequest('/api/admin/staff/mfa-recovery', { method: 'POST', body: payload });
    },
    async approveRecovery(id: string, payload?: any, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/admin/staff/mfa-recovery/${encodeURIComponent(id)}/approve`, {
        method: 'POST',
        body: typeof payload === 'object' && payload !== null ? payload : {},
      });
    },
    async cancelRecovery(id: string, payload?: any, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/admin/staff/mfa-recovery/${encodeURIComponent(id)}/cancel`, {
        method: 'POST',
        body: typeof payload === 'object' && payload !== null ? payload : {},
      });
    },
    async completeRecovery(id: string, payload?: any, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/admin/staff/mfa-recovery/${encodeURIComponent(id)}/complete`, {
        method: 'POST',
        body: typeof payload === 'object' && payload !== null ? payload : {},
      });
    },
    async retryRecovery(id: string, payload?: any, ..._args: any[]): Promise<any> {
      return apiRequest(`/api/admin/staff/mfa-recovery/${encodeURIComponent(id)}/retry`, {
        method: 'POST',
        body: typeof payload === 'object' && payload !== null ? payload : {},
      });
    },
  },
  superAdmin: {
    async getSession(..._args: any[]): Promise<{
      session?: Record<string, any>;
      secondFactor?: string;
      [key: string]: any;
    }> {
      return apiRequest('/api/admin/super-admin/session');
    },
    async recordDashboardView(dashboard: string, ..._args: any[]): Promise<any> {
      return apiRequest('/api/admin/super-admin/dashboard-view', {
        method: 'POST',
        body: { dashboard },
      });
    },
  },
  taxForms: {
    async getCatalog(..._args: any[]): Promise<any> {
      return apiRequest('/api/tax-forms');
    },
  },
};
