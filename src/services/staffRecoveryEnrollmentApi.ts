import { apiRequest } from './api';

export type RecoveryStep = 'lookup' | 'authenticate' | 'enroll' | 'verify' | 'complete' | string;

export class RecoveryEnrollmentError extends Error {
  status: number;
  code: string;
  constructor(message: string, status = 400, code = 'RECOVERY_ENROLLMENT_ERROR') {
    super(message);
    this.name = 'RecoveryEnrollmentError';
    this.status = status;
    this.code = code;
  }
}

export interface RecoveryEnrollmentApi {
  status(token?: string): Promise<any>;
  begin(payload?: Record<string, any>): Promise<any>;
  verifyCode(payload: Record<string, any>): Promise<any>;
  cancel(payload?: Record<string, any>): Promise<any>;
  [key: string]: any;
}

export function createRecoveryEnrollmentApi(): RecoveryEnrollmentApi {
  return {
    async status(token?: string) {
      const qs = token ? `?token=${encodeURIComponent(token)}` : '';
      return apiRequest(`/api/staff/mfa-recovery/enrollment${qs}`);
    },
    async begin(payload?: Record<string, any>) {
      return apiRequest('/api/staff/mfa-recovery/enrollment/begin', { method: 'POST', body: payload || {} });
    },
    async verifyCode(payload: Record<string, any>) {
      return apiRequest('/api/staff/mfa-recovery/enrollment/verify', { method: 'POST', body: payload });
    },
    async cancel(payload?: Record<string, any>) {
      return apiRequest('/api/staff/mfa-recovery/enrollment/cancel', { method: 'POST', body: payload || {} });
    },
  };
}
