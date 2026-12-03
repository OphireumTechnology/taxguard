import { apiRequest } from './api';

export type AppointmentCategory =
  | 'TAX_CONSULTATION'
  | 'ONBOARDING'
  | 'DOCUMENT_REVIEW'
  | 'RETURN_REVIEW'
  | 'ADVISORY'
  | 'IRS_NOTICE'
  | 'GENERAL'
  | string;

export type AppointmentMode = 'VIDEO' | 'PHONE' | 'IN_OFFICE' | 'REMOTE' | string;
export type RoomState = 'SCHEDULED' | 'WAITING' | 'OPEN' | 'IN_PROGRESS' | 'ENDED' | 'CLOSED' | string;

export interface Appointment {
  id: string;
  clientId?: string;
  clientName?: string;
  advisorId?: string;
  advisorName?: string;
  category?: AppointmentCategory;
  mode?: AppointmentMode;
  status: string;
  startsAt?: string;
  endsAt?: string;
  timezone?: string;
  title?: string;
  notes?: string;
  roomId?: string;
  [key: string]: any;
}

export interface ConsultationRoom {
  id: string;
  appointmentId?: string;
  clientId?: string;
  state: RoomState;
  joinUrl?: string;
  startsAt?: string;
  endsAt?: string;
  timezone?: string;
  participants?: Array<Record<string, any>>;
  [key: string]: any;
}

export const CATEGORY_LABEL: Record<string, string> = {
  TAX_CONSULTATION: 'Tax Consultation',
  ONBOARDING: 'Client Onboarding',
  DOCUMENT_REVIEW: 'Document Review',
  RETURN_REVIEW: 'Return Review',
  ADVISORY: 'Tax Advisory',
  IRS_NOTICE: 'IRS Notice Consultation',
  GENERAL: 'General Consultation',
};

export const MODE_LABEL: Record<string, string> = {
  VIDEO: 'Video Conference',
  PHONE: 'Phone Call',
  IN_OFFICE: 'In-Office Meeting',
  REMOTE: 'Remote Session',
};

export const STATUS_LABEL: Record<string, string> = {
  SCHEDULED: 'Scheduled',
  CONFIRMED: 'Confirmed',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  RESCHEDULED: 'Rescheduled',
  NO_SHOW: 'No Show',
};

export function newAppointmentKey(): string {
  return 'apt-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function appointmentErrorText(err: unknown): string {
  if (err instanceof Error && err.message) return err.message;
  return 'Unable to process appointment request.';
}

export function formatAppointmentTime(
  input?: string | Appointment | ConsultationRoom | null,
  timezone?: string
): string {
  if (!input) return 'Not scheduled';
  const iso = typeof input === 'string' ? input : input.startsAt || input.scheduledAt;
  const tz = timezone || (typeof input === 'object' ? input.timezone : undefined);
  if (!iso) return 'Not scheduled';
  try {
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return String(iso);
    return new Intl.DateTimeFormat('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(tz ? { timeZone: tz } : {}),
    }).format(d);
  } catch {
    return String(iso);
  }
}

export function zonedLocalToIso(localDateTime: string, _timezone?: string): string {
  const d = new Date(localDateTime);
  return Number.isNaN(d.getTime()) ? new Date().toISOString() : d.toISOString();
}

export interface AppointmentCreateDraft {
  title: string;
  category: AppointmentCategory;
  mode: AppointmentMode;
  startsAt: string;
  endsAt: string;
  timezone: string;
  agenda?: string;
  staffUid?: string;
  meetingUrl?: string;
  location?: string;
  internalNote?: string;
  confirm?: boolean;
  [key: string]: any;
}

export interface AppointmentsServiceApi {
  list: (params?: Record<string, any>) => Promise<any>;
  create: (clientId: string, draft: AppointmentCreateDraft, idempotencyKey?: string) => Promise<Appointment>;
  cancel: (id: string, reason?: string) => Promise<any>;
  getRoom: (appointmentId: string) => Promise<any>;
  transition: (...args: any[]) => Promise<Appointment>;
  [key: string]: (...args: any[]) => Promise<any>;
}

export const appointmentsService: AppointmentsServiceApi = {
  async list(params?: Record<string, any>) {
    const qs = params ? '?' + new URLSearchParams(params as Record<string, string>).toString() : '';
    return apiRequest(`/api/appointments${qs}`);
  },
  async listForClient(clientId: string, params?: Record<string, any>) {
    const q = new URLSearchParams({ clientId, ...(params as Record<string, string>) }).toString();
    return apiRequest(`/api/appointments?${q}`);
  },
  async get(appointmentId: string, clientId?: string) {
    const qs = clientId ? `?clientId=${encodeURIComponent(clientId)}` : '';
    return apiRequest(`/api/appointments/${encodeURIComponent(appointmentId)}${qs}`);
  },
  async create(clientId: string, draft: AppointmentCreateDraft, idempotencyKey?: string) {
    return apiRequest<Appointment>('/api/appointments', {
      method: 'POST',
      body: { clientId, ...draft },
      idempotencyKey,
    });
  },
  async update(clientId: string, appointmentId: string, payload: Record<string, any>, idempotencyKey?: string) {
    return apiRequest<Appointment>(`/api/appointments/${encodeURIComponent(appointmentId)}`, {
      method: 'PATCH',
      body: { clientId, ...payload },
      idempotencyKey,
    });
  },
  async schedule(clientId: string, appointmentId: string, payload: Record<string, any>, idempotencyKey?: string) {
    return apiRequest<Appointment>(`/api/appointments/${encodeURIComponent(appointmentId)}/schedule`, {
      method: 'POST',
      body: { clientId, ...payload },
      idempotencyKey,
    });
  },
  async reschedule(clientId: string, appointmentId: string, payload: Record<string, any>, idempotencyKey?: string) {
    return apiRequest<Appointment>(`/api/appointments/${encodeURIComponent(appointmentId)}/reschedule`, {
      method: 'POST',
      body: { clientId, ...payload },
      idempotencyKey,
    });
  },
  async cancel(id: string, reason?: string) {
    return apiRequest(`/api/appointments/${encodeURIComponent(id)}/cancel`, {
      method: 'POST',
      body: { reason },
    });
  },
  async getRoom(appointmentId: string) {
    return apiRequest(`/api/appointments/${encodeURIComponent(appointmentId)}/room`);
  },
  async transition(clientId: string, appointmentId: string, version: number, action: string, idempotencyKey?: string, reason?: string) {
    return apiRequest<Appointment>(`/api/appointments/${encodeURIComponent(appointmentId)}/${encodeURIComponent(action)}`, {
      method: 'POST',
      body: { clientId, version, ...(reason ? { reason } : {}) },
      idempotencyKey,
    });
  },
};
