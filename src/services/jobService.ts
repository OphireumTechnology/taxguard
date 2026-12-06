import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export const JOB_STATUSES = [
  'pending',
  'leased',
  'completed',
  'failed',
  'dead_letter',
  'cancelled',
] as const;

export type JobStatus = (typeof JOB_STATUSES)[number];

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
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

export function jobActions(status: JobStatus) {
  return {
    retry: status === 'failed' || status === 'dead_letter',
    cancel: status === 'pending' || status === 'leased',
  };
}

export function jobMessage(error: unknown): string {
  if (error instanceof JobRequestError) return error.message;
  return 'The server did not confirm this job action. Refresh and retry.';
}

async function jobFetch<T>(path: string, init?: RequestInit): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(apiEndpoint(path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init?.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    throw new JobRequestError(err?.error || `Job request failed (${res.status}).`, res.status);
  }
  return res.json();
}

export const jobService = {
  async list(params?: { status?: JobStatus; limit?: number; offset?: number }) {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.offset !== undefined) qs.set('offset', String(params.offset));
    return jobFetch<{ total: number; jobs: DurableJob[] }>(`/api/jobs?${qs.toString()}`);
  },
  async retry(jobId: string) {
    return jobFetch<DurableJob>(`/api/jobs/${encodeURIComponent(jobId)}/retry`, {
      method: 'POST',
    });
  },
  async cancel(jobId: string) {
    return jobFetch<DurableJob>(`/api/jobs/${encodeURIComponent(jobId)}/cancel`, {
      method: 'POST',
    });
  },
};
