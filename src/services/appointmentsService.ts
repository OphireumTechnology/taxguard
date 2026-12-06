import { apiEndpoint } from '../config/apiEndpoint';
import { getStoredToken } from './api';

export type AppointmentCategory =
  | 'CONSULTATION'
  | 'INDIVIDUAL_TAX'
  | 'BUSINESS_TAX'
  | 'TAX_PLANNING'
  | 'BOOKKEEPING'
  | 'IRS_NOTICE'
  | 'OTHER';

export type AppointmentMode = 'REMOTE' | 'PHONE' | 'IN_PERSON';

export type RoomState =
  | 'OPEN'
  | 'NOT_YET_OPEN'
  | 'NOT_CONFIRMED'
  | 'NOT_REMOTE'
  | 'CANCELLED'
  | 'ENDED';

export interface AppointmentHistoryEntry {
  seq: number;
  at: string;
  action: string;
  actorUid: string;
  actorRole: string;
}

export interface Appointment {
  appointmentId: string;
  clientId: string;
  clientName?: string;
  staffUid?: string | null;
  hasStaff?: boolean;
  title: string;
  category: AppointmentCategory;
  mode: AppointmentMode;
  status: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  meetingUrl?: string | null;
  location?: string | null;
  notes?: string | null;
  agenda?: string | null;
  internalNote?: string | null;
  cancelReason?: string | null;
  history?: AppointmentHistoryEntry[];
  version: number;
  rowVersion?: number;
  createdAt: string;
  updatedAt: string;
}

export interface ConsultationRoom {
  appointmentId: string;
  roomState: RoomState;
  startsAt: string;
  endsAt: string;
  timezone: string;
  meetingUrl?: string | null;
  accessWindow: {
    opensAt: string;
    closesAt: string;
  };
  host: {
    assigned: boolean;
    displayName?: string | null;
  };
  hostPresent?: boolean;
  clientPresent?: boolean;
  joined?: boolean;
}

export const CATEGORY_LABEL: Record<AppointmentCategory, string> = {
  CONSULTATION: 'General Consultation',
  INDIVIDUAL_TAX: 'Individual Tax',
  BUSINESS_TAX: 'Business Tax',
  TAX_PLANNING: 'Tax Planning',
  BOOKKEEPING: 'Bookkeeping',
  IRS_NOTICE: 'IRS Notice',
  OTHER: 'Other',
};

export const MODE_LABEL: Record<AppointmentMode, string> = {
  REMOTE: 'Remote Video',
  PHONE: 'Phone',
  IN_PERSON: 'In Office',
};

export const STATUS_LABEL: Record<string, string> = {
  REQUESTED: 'Requested',
  CONFIRMED: 'Confirmed',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  NO_SHOW: 'Missed',
};

export function newAppointmentKey(): string {
  return 'apt-' + (globalThis.crypto?.randomUUID?.() ?? Date.now().toString(36));
}

export function appointmentErrorText(error: unknown): string {
  return (error as Error)?.message || 'Appointment service request failed.';
}

export function formatAppointmentTime(
  apt: { startsAt: string; endsAt?: string; timezone?: string },
  viewerZone = 'UTC',
): string {
  try {
    return new Date(apt.startsAt).toLocaleString(undefined, {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: apt.timezone || viewerZone,
    });
  } catch {
    return apt.startsAt;
  }
}

export function zonedLocalToIso(localDateOrFull: string, timeOrZone?: string, _timezone?: string): string {
  const combined =
    timeOrZone && /^\d{2}:\d{2}/.test(timeOrZone)
      ? `${localDateOrFull}T${timeOrZone}:00`
      : localDateOrFull;
  const dt = new Date(combined);
  if (Number.isNaN(dt.getTime())) return '';
  return dt.toISOString();
}

async function aptFetch<T = any>(path: string, init: RequestInit = {}): Promise<T> {
  const token = getStoredToken();
  const res = await fetch(apiEndpoint(path), {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(init.headers ?? {}),
    },
  });
  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const error = new Error(err?.error || `Scheduling request failed (${res.status}).`) as Error & {
      status?: number;
    };
    error.status = res.status;
    throw error;
  }
  return res.json();
}

export const appointmentsService = {
  listForClient(clientId: string, signal?: AbortSignal) {
    return aptFetch<Appointment[]>(
      `/api/scheduling/clients/${encodeURIComponent(clientId)}/appointments`,
      { signal },
    );
  },
  schedule(fromIso: string, toIso: string, staffUid?: string, signal?: AbortSignal) {
    const qs = new URLSearchParams({ from: fromIso, to: toIso });
    if (staffUid) qs.set('staffUid', staffUid);
    return aptFetch<Appointment[]>(`/api/scheduling/appointments?${qs.toString()}`, { signal });
  },
  get(clientId: string, appointmentId: string) {
    return aptFetch<Appointment>(
      `/api/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}`,
    );
  },
  create(clientId: string, payload: Record<string, unknown>, idempotencyKey?: string) {
    return aptFetch<Appointment>(
      `/api/scheduling/clients/${encodeURIComponent(clientId)}/appointments`,
      {
        method: 'POST',
        headers: idempotencyKey ? { 'Idempotency-Key': idempotencyKey } : {},
        body: JSON.stringify(payload),
      },
    );
  },
  update(
    clientId: string,
    appointmentId: string,
    versionOrPayload: number | Record<string, unknown>,
    payloadOrKey?: Record<string, unknown> | string,
    idempotencyKey?: string,
  ) {
    const version = typeof versionOrPayload === 'number' ? versionOrPayload : undefined;
    const payload =
      typeof versionOrPayload === 'number'
        ? ((payloadOrKey as Record<string, unknown>) ?? {})
        : versionOrPayload;
    const key = typeof versionOrPayload === 'number' ? idempotencyKey : (payloadOrKey as string | undefined);
    return aptFetch<Appointment>(
      `/api/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}`,
      {
        method: 'PATCH',
        headers: key ? { 'Idempotency-Key': key } : {},
        body: JSON.stringify({ ...(version !== undefined ? { version } : {}), ...payload }),
      },
    );
  },
  reschedule(
    clientId: string,
    appointmentId: string,
    versionOrPayload: number | Record<string, unknown>,
    payloadOrKey?: Record<string, unknown> | string,
    idempotencyKey?: string,
  ) {
    const version = typeof versionOrPayload === 'number' ? versionOrPayload : undefined;
    const payload =
      typeof versionOrPayload === 'number'
        ? ((payloadOrKey as Record<string, unknown>) ?? {})
        : versionOrPayload;
    const key = typeof versionOrPayload === 'number' ? idempotencyKey : (payloadOrKey as string | undefined);
    return aptFetch<Appointment>(
      `/api/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
      {
        method: 'POST',
        headers: key ? { 'Idempotency-Key': key } : {},
        body: JSON.stringify({ ...(version !== undefined ? { version } : {}), ...payload }),
      },
    );
  },
  transition(
    clientId: string,
    appointmentId: string,
    versionOrStatus: number | string,
    statusOrKey?: string,
    idempotencyKeyOrReason?: string,
    reason?: string,
  ) {
    const version = typeof versionOrStatus === 'number' ? versionOrStatus : undefined;
    const status = typeof versionOrStatus === 'number' ? statusOrKey : versionOrStatus;
    const key = typeof versionOrStatus === 'number' ? idempotencyKeyOrReason : statusOrKey;
    const finalReason = typeof versionOrStatus === 'number' ? reason : idempotencyKeyOrReason;
    return aptFetch<Appointment>(
      `/api/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/transition`,
      {
        method: 'POST',
        headers: key ? { 'Idempotency-Key': key } : {},
        body: JSON.stringify({ ...(version !== undefined ? { version } : {}), status, reason: finalReason }),
      },
    );
  },
  room(clientId: string, appointmentId: string) {
    return aptFetch<ConsultationRoom>(
      `/api/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/room`,
    );
  },
  roomEvent(clientId: string, appointmentId: string, event: 'join' | 'leave') {
    return aptFetch<ConsultationRoom>(
      `/api/scheduling/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/room/events`,
      {
        method: 'POST',
        body: JSON.stringify({ event }),
      },
    );
  },
};
