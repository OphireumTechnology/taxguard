import { apiRequest } from './api';

export const JOB_STATUSES = [
  'queued',
  'pending',
  'leased',
  'completed',
  'failed',
  'dead_lettered',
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
  updatedAt?: string;
}

export class JobRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message?: string
  ) {
    super(message || code);
    this.name = 'JobRequestError';
  }
}

export function jobActions(status: JobStatus): { retry: boolean; cancel: boolean } {
  return {
    retry: status === 'failed' || status === 'dead_lettered',
    cancel: status === 'queued' || status === 'pending' || status === 'leased',
  };
}

export function jobMessage(error: unknown): string {
  if (error instanceof JobRequestError) return error.message;
  if (error instanceof Error) return error.message;
  return 'The job queue request could not be completed.';
}

export const jobService = {
  async list(params?: { status?: JobStatus; limit?: number; offset?: number }): Promise<{ total: number; jobs: DurableJob[] }> {
    const qs = new URLSearchParams();
    if (params?.status) qs.set('status', params.status);
    if (params?.limit !== undefined) qs.set('limit', String(params.limit));
    if (params?.offset !== undefined) qs.set('offset', String(params.offset));
    return apiRequest(`/admin/jobs${qs.toString() ? `?${qs.toString()}` : ''}`);
  },
  async retry(jobId: string): Promise<DurableJob> {
    return apiRequest(`/admin/jobs/${encodeURIComponent(jobId)}/retry`, { method: 'POST' });
  },
  async cancel(jobId: string): Promise<DurableJob> {
    return apiRequest(`/admin/jobs/${encodeURIComponent(jobId)}/cancel`, { method: 'POST' });
  },
};
