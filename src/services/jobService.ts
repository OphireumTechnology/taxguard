import { apiRequest } from './api';

export const JOB_STATUSES = ['queued', 'running', 'completed', 'failed', 'dead_letter', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number] | string;

export interface DurableJob {
  id: string;
  type: string;
  status: JobStatus;
  attempts?: number;
  maxAttempts?: number;
  error?: string | null;
  payload?: Record<string, any>;
  createdAt?: string;
  updatedAt?: string;
  [key: string]: any;
}

export class JobRequestError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 500, code = 'JOB_ERROR') {
    super(message);
    this.name = 'JobRequestError';
    this.status = status;
    this.code = code;
  }
}

export function jobMessage(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to load or update background job queue.';
}

export function jobActions(jobOrStatus: DurableJob | JobStatus): { retry: boolean; cancel: boolean } {
  const status = typeof jobOrStatus === 'string' ? jobOrStatus : jobOrStatus?.status;
  return {
    retry: status === 'failed' || status === 'dead_letter',
    cancel: status === 'queued' || status === 'running',
  };
}

export const jobService: Record<string, any> = new Proxy(
  {
    async list(params?: Record<string, any>) {
      const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
      return apiRequest(`/api/admin/jobs${qs}`);
    },
    async retry(id: string) {
      return apiRequest(`/api/admin/jobs/${encodeURIComponent(id)}/retry`, { method: 'POST' });
    },
    async cancel(id: string) {
      return apiRequest(`/api/admin/jobs/${encodeURIComponent(id)}/cancel`, { method: 'POST' });
    },
  },
  {
    get(target: Record<string, any>, prop: string) {
      if (prop in target) return target[prop];
      return async (..._args: any[]) => apiRequest(`/api/admin/jobs/${prop}`);
    },
  }
);
