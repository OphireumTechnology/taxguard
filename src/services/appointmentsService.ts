import { apiRequest } from './api';

export type AppointmentCategory = 'INTAKE' | 'CONSULTATION' | 'TAX_REVIEW' | 'PLANNING' | 'GENERAL';
export type AppointmentMode = 'REMOTE' | 'VIDEO' | 'PHONE' | 'IN_PERSON';
export type RoomState = 'NOT_OPEN' | 'WAITING' | 'ACTIVE' | 'ENDED' | string;

export interface Appointment {
  appointmentId: string;
  clientId: string;
  clientName?: string;
  staffUid?: string | null;
  staffId?: string | null;
  hasStaff?: boolean;
  title: string;
  category: AppointmentCategory;
  mode: AppointmentMode;
  status: 'REQUESTED' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW' | string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  agenda?: string | null;
  internalNote?: string | null;
  meetingUrl?: string | null;
  location?: string | null;
  cancelReason?: string | null;
  notes?: string | null;
  version: number;
  history?: Array<{ seq: number; at: string; action: string; actorUid: string; actorRole: string }>;
  [key: string]: any;
}

export interface ConsultationRoom {
  roomId: string;
  appointmentId: string;
  clientId: string;
  state: RoomState;
  meetingUrl?: string | null;
  participants?: Array<{ id: string; name: string; role: string }>;
  [key: string]: any;
}

export const CATEGORY_LABEL: Record<string, string> = {
  INTAKE: 'Client Intake',
  CONSULTATION: 'Consultation',
  TAX_REVIEW: 'Tax Review',
  PLANNING: 'Tax Planning',
  GENERAL: 'General Consultation',
};

export const MODE_LABEL: Record<string, string> = {
  REMOTE: 'Virtual Video',
  VIDEO: 'Virtual Video',
  PHONE: 'Phone Call',
  IN_PERSON: 'In Office',
};

export const STATUS_LABEL: Record<string, string> = {
  REQUESTED: 'Requested',
  CONFIRMED: 'Confirmed',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  NO_SHOW: 'No-show',
};

export function newAppointmentKey(): string {
  return `appt_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

export function formatAppointmentTime(isoOrAppt: string | Appointment | ConsultationRoom, timeZone?: string): string {
  const iso =
    typeof isoOrAppt === 'string'
      ? isoOrAppt
      : String((isoOrAppt as any)?.startsAt || (isoOrAppt as any)?.openedAt || '');
  const tz =
    timeZone ||
    (typeof isoOrAppt === 'object' && isoOrAppt && 'timezone' in isoOrAppt
      ? String((isoOrAppt as Appointment).timezone || '')
      : undefined);
  const ts = Date.parse(iso);
  if (!Number.isFinite(ts)) return iso;
  try {
    return new Date(ts).toLocaleString('en-US', {
      dateStyle: 'medium',
      timeStyle: 'short',
      ...(tz ? { timeZone: tz } : {}),
    });
  } catch {
    return new Date(ts).toLocaleString();
  }
}

export function zonedLocalToIso(localDateTime: string, _timeZone?: string): string {
  if (!localDateTime) return '';
  const d = new Date(localDateTime);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

export function appointmentErrorText(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === 'string' && error) return error;
  return 'The scheduling service could not confirm this request.';
}

export const appointmentsService = {
  async listForClient(clientId: string, signal?: AbortSignal): Promise<Appointment[]> {
    const res = await apiRequest<{ items?: Appointment[] } | Appointment[]>(
      `/scheduling/clients/${encodeURIComponent(clientId)}/appointments`,
      { signal }
    );
    return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
  },
  async schedule(
    fromIso: string,
    toIso: string,
    staffId?: string,
    signal?: AbortSignal
  ): Promise<Appointment[]> {
    const qs = new URLSearchParams({ from: fromIso, to: toIso });
    if (staffId) qs.set('staffId', staffId);
    const res = await apiRequest<{ items?: Appointment[] } | Appointment[]>(
      `/scheduling/appointments?${qs.toString()}`,
      { signal }
    );
    return Array.isArray(res) ? res : Array.isArray(res?.items) ? res.items : [];
  },
  async get(clientId: string, appointmentId: string): Promise<Appointment> {
    return apiRequest(
      `/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}`
    );
  },
  async create(clientId: string, payload: Record<string, unknown>, idempotencyKey: string): Promise<Appointment> {
    return apiRequest(`/scheduling/clients/${encodeURIComponent(clientId)}/appointments`, {
      method: 'POST',
      body: JSON.stringify({ ...payload, idempotencyKey }),
    });
  },
  async book(clientId: string, payload: Record<string, unknown>, idempotencyKey: string): Promise<Appointment> {
    return this.create(clientId, payload, idempotencyKey);
  },
  async reschedule(
    clientId: string,
    appointmentId: string,
    version: number,
    payload: Record<string, unknown>,
    idempotencyKey: string
  ): Promise<Appointment> {
    return apiRequest(
      `/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
      {
        method: 'POST',
        body: JSON.stringify({ ...payload, version, idempotencyKey }),
      }
    );
  },
  async update(
    clientId: string,
    appointmentId: string,
    version: number,
    payload: Record<string, unknown>,
    idempotencyKey: string
  ): Promise<Appointment> {
    return apiRequest(
      `/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}`,
      {
        method: 'PATCH',
        body: JSON.stringify({ ...payload, version, idempotencyKey }),
      }
    );
  },
  async transition(
    clientId: string,
    appointmentId: string,
    versionOrAction: number | string,
    actionOrPayload: string | Record<string, unknown>,
    idempotencyKey: string,
    reason?: string
  ): Promise<Appointment> {
    const version = typeof versionOrAction === 'number' ? versionOrAction : undefined;
    const action = typeof versionOrAction === 'number' ? String(actionOrPayload) : versionOrAction;
    const extra = typeof actionOrPayload === 'object' && actionOrPayload ? actionOrPayload : {};
    return apiRequest(
      `/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/${action}`,
      {
        method: 'POST',
        body: JSON.stringify({ ...extra, ...(version !== undefined ? { version } : {}), ...(reason ? { reason } : {}), idempotencyKey }),
      }
    );
  },
  async room(clientId: string, appointmentId: string, signal?: AbortSignal): Promise<ConsultationRoom> {
    return apiRequest(
      `/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/room`,
      { signal }
    );
  },
  async getRoom(clientId: string, appointmentId: string): Promise<ConsultationRoom> {
    return this.room(clientId, appointmentId);
  },
  async roomEvent(
    clientId: string,
    appointmentId: string,
    action: string,
    idempotencyKey?: string
  ): Promise<ConsultationRoom> {
    return apiRequest(
      `/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/room/${action}`,
      { method: 'POST', body: JSON.stringify({ idempotencyKey }) }
    );
  },
  async updateRoom(clientId: string, appointmentId: string, action: string): Promise<ConsultationRoom> {
    return this.roomEvent(clientId, appointmentId, action);
  },
};
