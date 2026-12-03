import { getStoredToken } from './api';

export const JOB_STATUSES = [
  'pending',
  'queued',
  'running',
  'completed',
  'failed',
  'dead_letter',
  'cancelled',
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number] | string;

export interface DurableJob {
  id: string;
  jobType: string;
  clientId?: string | null;
  caseId?: string | null;
  status: JobStatus;
  attemptCount: number;
  maxAttempts: number;
  lastErrorCode?: string | null;
  lastErrorMessage?: string | null;
  createdAt: string;
}

export class JobRequestError extends Error {
  status: number;
  constructor(status: number, message?: string) {
    super(message || `Job request failed (${status})`);
    this.status = status;
  }
}

export function jobActions(status: JobStatus): { retry: boolean; cancel: boolean } {
  const s = String(status || '').toLowerCase();
  return {
    retry: s === 'failed' || s === 'dead_letter',
    cancel: ['pending', 'queued', 'running', 'failed'].includes(s),
  };
}

export function jobMessage(error: unknown): string {
  return error instanceof Error ? error.message : 'Job queue operation failed.';
}

async function jobFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init.body ? { 'Content-Type': 'application/json' } : {}),
      ...(token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new JobRequestError(res.status, body?.error || 'Job service unavailable');
  return body as T;
}

export const jobService = {
  list(params: { status?: JobStatus; limit?: number; offset?: number } = {}) {
    const qs = new URLSearchParams();
    if (params.status) qs.set('status', params.status);
    if (params.limit !== undefined) qs.set('limit', String(params.limit));
    if (params.offset !== undefined) qs.set('offset', String(params.offset));
    return jobFetch<{ total: number; jobs: DurableJob[] }>(`/api/admin/jobs?${qs.toString()}`);
  },
  retry(id: string) {
    return jobFetch<DurableJob>(`/api/admin/jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' });
  },
  cancel(id: string) {
    return jobFetch<DurableJob>(`/api/admin/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
  },
};
