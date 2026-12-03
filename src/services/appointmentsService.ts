import { getStoredToken } from './api';
import { apiEndpoint } from '../config/apiEndpoint';

export type AppointmentCategory =
  | 'CONSULTATION'
  | 'ONBOARDING'
  | 'TAX_REVIEW'
  | 'PLANNING'
  | 'SIGNATURE'
  | 'OTHER';

export type AppointmentMode = 'REMOTE' | 'IN_PERSON' | 'PHONE';
export type AppointmentStatus = 'REQUESTED' | 'CONFIRMED' | 'COMPLETED' | 'CANCELLED' | 'NO_SHOW';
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
  clientName?: string | null;
  title: string;
  category: AppointmentCategory;
  mode: AppointmentMode;
  status: AppointmentStatus;
  startsAt: string;
  endsAt: string;
  timezone: string;
  staffUid?: string | null;
  hasStaff?: boolean;
  agenda?: string | null;
  internalNote?: string | null;
  meetingUrl?: string | null;
  location?: string | null;
  cancelReason?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  history?: AppointmentHistoryEntry[];
}

export interface ConsultationRoom {
  appointmentId: string;
  title: string;
  startsAt: string;
  endsAt: string;
  timezone: string;
  roomState: RoomState;
  accessWindow: { opensAt: string; closesAt: string };
  host: { assigned: boolean; displayName?: string | null };
  hostPresent: boolean;
  clientPresent: boolean;
  joined: boolean;
  meetingUrl?: string | null;
}

export const CATEGORY_LABEL: Record<AppointmentCategory, string> = {
  CONSULTATION: 'Consultation',
  ONBOARDING: 'Onboarding',
  TAX_REVIEW: 'Tax review',
  PLANNING: 'Tax planning',
  SIGNATURE: 'Signature review',
  OTHER: 'Other',
};

export const MODE_LABEL: Record<AppointmentMode, string> = {
  REMOTE: 'Video call',
  IN_PERSON: 'In person',
  PHONE: 'Phone call',
};

export const STATUS_LABEL: Record<AppointmentStatus, string> = {
  REQUESTED: 'Requested',
  CONFIRMED: 'Confirmed',
  COMPLETED: 'Completed',
  CANCELLED: 'Cancelled',
  NO_SHOW: 'No-show',
};

export class AppointmentRequestError extends Error {
  status: number;
  code: string;
  constructor(status: number, code: string, message?: string) {
    super(message || code);
    this.name = 'AppointmentRequestError';
    this.status = status;
    this.code = code;
  }
}

export function newAppointmentKey(): string {
  return 'apt-' + (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`);
}

export function appointmentErrorText(error: unknown): string {
  const code = (error as { code?: string })?.code ?? '';
  switch (code) {
    case 'APPOINTMENT_CONFLICT':
      return 'That time conflicts with another appointment for this advisor.';
    case 'APPOINTMENT_VERSION_CONFLICT':
      return 'This appointment changed since it was loaded. Refresh and try again.';
    case 'APPOINTMENT_TRANSITION_INVALID':
      return 'This appointment cannot be changed to that status.';
    case 'APPOINTMENT_STAFF_NOT_ELIGIBLE':
      return 'The selected staff member is not eligible for this client.';
    case 'APPOINTMENT_NOTICE_TOO_SHORT':
      return 'Appointments require at least 30 minutes advance notice.';
    case 'APPOINTMENT_STORE_UNAVAILABLE':
      return 'Scheduling is not available in this environment.';
    case 'AUTH_REQUIRED':
      return 'Sign in to view or manage appointments.';
    default:
      return (error as { message?: string })?.message || 'The server did not confirm this appointment change.';
  }
}

export function formatAppointmentTime(
  a: { startsAt: string; endsAt: string; timezone: string },
  viewerZone?: string
): string {
  try {
    const start = new Date(a.startsAt);
    const end = new Date(a.endsAt);
    const tz = viewerZone || a.timezone || 'UTC';
    const datePart = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      weekday: 'short',
      month: 'short',
      day: 'numeric',
      year: 'numeric',
    }).format(start);
    const startPart = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
    }).format(start);
    const endPart = new Intl.DateTimeFormat('en-US', {
      timeZone: tz,
      hour: 'numeric',
      minute: '2-digit',
      timeZoneName: 'short',
    }).format(end);
    return `${datePart}, ${startPart} – ${endPart}`;
  } catch {
    return `${a.startsAt} – ${a.endsAt}`;
  }
}

export function zonedLocalToIso(localDateTime: string, timezone: string): string | null {
  if (!localDateTime || !timezone) return null;
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(localDateTime.trim());
  if (!match) return null;
  const [, y, m, d, hh, mm] = match;
  try {
    // Validate timezone using Intl
    new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
    const utcCandidate = new Date(Date.UTC(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0));
    const parts = Object.fromEntries(
      new Intl.DateTimeFormat('en-US', {
        timeZone: timezone,
        hourCycle: 'h23',
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
      })
        .formatToParts(utcCandidate)
        .map((p) => [p.type, p.value])
    );
    const zonedMs = Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day),
      Number(parts.hour),
      Number(parts.minute),
      0
    );
    const offset = zonedMs - utcCandidate.getTime();
    const target = new Date(utcCandidate.getTime() - offset);
    return Number.isNaN(target.getTime()) ? null : target.toISOString();
  } catch {
    return null;
  }
}

async function call<T>(
  method: 'GET' | 'POST' | 'PATCH',
  path: string,
  options: { body?: unknown; key?: string; signal?: AbortSignal } = {}
): Promise<T> {
  const token = getStoredToken();
  if (!token) throw new AppointmentRequestError(401, 'AUTH_REQUIRED', 'Sign in required.');
  const res = await fetch(apiEndpoint(`/api/scheduling${path}`), {
    method,
    cache: 'no-store',
    signal: options.signal,
    headers: {
      Authorization: `Bearer ${token}`,
      'x-session-token': token,
      'Content-Type': 'application/json',
      ...(options.key ? { 'Idempotency-Key': options.key } : {}),
    },
    ...(options.body !== undefined ? { body: JSON.stringify(options.body) } : {}),
  });
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new AppointmentRequestError(res.status, data?.code || 'APPOINTMENT_REQUEST_FAILED', data?.error || data?.message);
  }
  return data as T;
}

export const appointmentsService = {
  listForClient(clientId: string, signal?: AbortSignal): Promise<Appointment[]> {
    return call<Appointment[]>('GET', `/clients/${encodeURIComponent(clientId)}/appointments`, { signal });
  },

  schedule(fromIso: string, toIso: string, staffUid?: string, signal?: AbortSignal): Promise<Appointment[]> {
    const q = new URLSearchParams({ from: fromIso, to: toIso, ...(staffUid ? { staffUid } : {}) });
    return call<Appointment[]>('GET', `/schedule?${q.toString()}`, { signal });
  },

  get(clientId: string, appointmentId: string): Promise<Appointment> {
    return call<Appointment>('GET', `/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}`);
  },

  create(
    clientId: string,
    draft: {
      title: string;
      category: AppointmentCategory;
      mode: AppointmentMode;
      startsAt: string;
      endsAt: string;
      timezone: string;
      agenda?: string;
      staffUid?: string;
      internalNote?: string;
      meetingUrl?: string;
      location?: string;
      confirm?: boolean;
    },
    key: string
  ): Promise<Appointment> {
    return call<Appointment>('POST', `/clients/${encodeURIComponent(clientId)}/appointments`, { body: draft, key });
  },

  transition(
    clientId: string,
    appointmentId: string,
    version: number,
    action: 'confirm' | 'complete' | 'no_show' | 'cancel',
    key: string,
    reason?: string
  ): Promise<Appointment> {
    return call<Appointment>(
      'POST',
      `/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/transition`,
      { body: { version, action, ...(reason ? { reason } : {}) }, key }
    );
  },

  reschedule(
    clientId: string,
    appointmentId: string,
    version: number,
    body: { startsAt: string; endsAt: string; timezone: string; staffUid?: string },
    key: string
  ): Promise<Appointment> {
    return call<Appointment>(
      'POST',
      `/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/reschedule`,
      { body: { version, ...body }, key }
    );
  },

  update(
    clientId: string,
    appointmentId: string,
    version: number,
    body: { agenda?: string | null; internalNote?: string | null; meetingUrl?: string | null; location?: string | null },
    key: string
  ): Promise<Appointment> {
    return call<Appointment>(
      'PATCH',
      `/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}`,
      { body: { version, ...body }, key }
    );
  },

  room(clientId: string, appointmentId: string): Promise<ConsultationRoom> {
    return call<ConsultationRoom>(
      'GET',
      `/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/room`
    );
  },

  roomEvent(clientId: string, appointmentId: string, event: 'join' | 'leave'): Promise<ConsultationRoom> {
    return call<ConsultationRoom>(
      'POST',
      `/clients/${encodeURIComponent(clientId)}/appointments/${encodeURIComponent(appointmentId)}/room/events`,
      { body: { event } }
    );
  },
};
