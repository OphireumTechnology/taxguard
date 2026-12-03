import { ACCOUNTANT_STAGES } from './accountantDashboardModel';

export const CLIENT_SERVICE_MODULES = [
  'Dashboard',
  'Client Requests',
  'Messages',
  'Appointments',
  'Follow-Up',
  'SLA & Escalations',
  'Client Search',
  'Reports',
] as const;

export function openRequest(request: { status?: string }): boolean {
  const s = String(request.status || '').toUpperCase();
  return !['RESOLVED', 'CLOSED', 'WAIVED', 'COMPLETED', 'CANCELLED'].includes(s);
}

export function clientNextRequest<T extends { caseKey: string; status?: string }>(
  data: { requests: T[] },
  caseId: string,
): T | undefined {
  return data.requests.find((r) => r.caseKey === caseId && openRequest(r));
}

export function serviceRequestMatches(
  r: { status?: string; dueDate?: string | null },
  filter: string,
  _data: unknown,
  now: Date,
): boolean {
  const s = String(r.status || '').toUpperCase();
  const isOpen = openRequest(r);
  const dueTs = r.dueDate ? Date.parse(r.dueDate) : NaN;
  const isOverdue = isOpen && Number.isFinite(dueTs) && dueTs < now.getTime();
  switch (filter) {
    case 'All':
      return true;
    case 'Open':
      return isOpen;
    case 'Waiting':
      return ['OPEN', 'SENT', 'VIEWED', 'WAITING_ON_CLIENT', 'PENDING_CLIENT'].includes(s);
    case 'Overdue':
      return isOverdue;
    case 'Resolved':
      return !isOpen;
    default:
      return true;
  }
}

export function clientServiceMetrics(
  data: {
    requests: Array<{ status?: string; dueDate?: string | null }>;
    threads: Array<{ unread?: number }>;
    followUps: Array<{ status?: string; dueDate?: string | null }>;
    escalations: Array<{ status?: string }>;
  },
  now: Date,
) {
  const open = data.requests.filter((r) => openRequest(r)).length;
  const unread = data.threads.reduce((acc, t) => acc + (Number(t.unread) || 0), 0);
  const waiting = data.requests.filter((r) => serviceRequestMatches(r, 'Waiting', data, now)).length;
  const overdue =
    data.requests.filter((r) => serviceRequestMatches(r, 'Overdue', data, now)).length +
    data.followUps.filter((f) => {
      const due = f.dueDate ? Date.parse(f.dueDate) : NaN;
      return !['COMPLETED', 'RESOLVED', 'CLOSED'].includes(String(f.status || '').toUpperCase()) && Number.isFinite(due) && due < now.getTime();
    }).length;
  const escalations = data.escalations.filter((e) => !['RESOLVED', 'CLOSED', 'WAIVED'].includes(String(e.status || '').toUpperCase())).length;
  const resolved =
    data.requests.filter((r) => !openRequest(r)).length +
    data.followUps.filter((f) => ['COMPLETED', 'RESOLVED', 'CLOSED'].includes(String(f.status || '').toUpperCase())).length;

  return {
    open,
    unread,
    appointments: null as number | null,
    waiting,
    overdue,
    escalations,
    resolved,
    stageCount: ACCOUNTANT_STAGES.length,
  };
}
