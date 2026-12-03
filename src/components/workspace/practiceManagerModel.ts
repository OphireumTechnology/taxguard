import { ACCOUNTANT_STAGES } from './accountantDashboardModel';

export const MANAGER_MODULES = [
  'Dashboard',
  'Workload',
  'Team Capacity',
  'Deadlines',
  'SLA & Escalations',
  'Clients & Engagements',
  'Case Workflow',
  'Tax Rules',
  'Document Review',
  'Document Requests',
  'Billing',
  'Reassignment Requests',
  'Onboarding Review',
  'Consultation Requests',
  'Appointments',
  'Workflow',
  'Reports',
] as const;

export const MANAGER_STAGES = ACCOUNTANT_STAGES;

export interface ManagerCaseRecord {
  id: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  stage: number;
  status: string;
  owners: string[];
  dueDates: string[];
  updatedAt?: string;
  waiting?: boolean;
  review?: boolean;
}

export interface ManagerWorkloadRow {
  id: string;
  role: string;
  assigned: number;
  due: number;
  overdue: number;
  review: number;
}

export interface ManagerDeadlineRecord {
  id: string;
  clientId: string;
  taxYear: number;
  category: string;
  authority: string;
  dueDate: string;
  status: string;
  escalation: number;
  owner?: string;
  createdAt?: string;
}

export interface ManagerDashboardData {
  tenantId: string;
  cases: ManagerCaseRecord[];
  deadlines: ManagerDeadlineRecord[];
  workload?: ManagerWorkloadRow[];
}

export function activeCase(c: { status?: string }): boolean {
  const s = String(c.status || '').toUpperCase();
  return !['CLOSED', 'ARCHIVED', 'CANCELLED', 'COMPLETED'].includes(s);
}

export function updateAge(dateStr: string | undefined | null, now: Date): number | null {
  if (!dateStr) return null;
  const parsed = Date.parse(dateStr);
  if (!Number.isFinite(parsed)) return null;
  const days = Math.floor((now.getTime() - parsed) / (24 * 60 * 60 * 1000));
  return Math.max(0, days);
}

function isDueThisWeek(dueDates: string[], now: Date): boolean {
  const day = now.getUTCDay();
  const mondayOffset = day === 0 ? -6 : 1 - day;
  const start = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + mondayOffset);
  const end = start + 7 * 24 * 60 * 60 * 1000;
  return dueDates.some((d) => {
    const t = Date.parse(d);
    return Number.isFinite(t) && t >= start && t < end;
  });
}

function isOverdue(dueDates: string[], now: Date): boolean {
  const startOfToday = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return dueDates.some((d) => {
    const t = Date.parse(d);
    return Number.isFinite(t) && t < startOfToday;
  });
}

export function managerMatches(c: ManagerCaseRecord, filter: string, now: Date): boolean {
  switch (filter) {
    case 'All':
      return true;
    case 'Active Cases':
      return activeCase(c);
    case 'Due This Week':
      return activeCase(c) && isDueThisWeek(c.dueDates || [], now);
    case 'Overdue':
      return activeCase(c) && isOverdue(c.dueDates || [], now);
    case 'Waiting on Client':
      return activeCase(c) && Boolean(c.waiting);
    case 'Ready for Review':
      return activeCase(c) && Boolean(c.review);
    default:
      return true;
  }
}

export function managerDistribution(data: ManagerDashboardData) {
  return MANAGER_STAGES.map((name, index) => {
    const stage = index + 1;
    const count = data.cases.filter((c) => activeCase(c) && c.stage === stage).length;
    return { name, stage, count };
  });
}

export function managerMetrics(data: ManagerDashboardData, now: Date) {
  const active = data.cases.filter(activeCase).length;
  const due = data.cases.filter((c) => managerMatches(c, 'Due This Week', now)).length;
  const overdue = data.cases.filter((c) => managerMatches(c, 'Overdue', now)).length;
  const waiting = data.cases.filter((c) => managerMatches(c, 'Waiting on Client', now)).length;
  const review = data.cases.filter((c) => managerMatches(c, 'Ready for Review', now)).length;
  const escalations = data.deadlines.filter((d) => !['MET', 'WAIVED'].includes(d.status) && d.escalation > 0).length;
  return { active, due, overdue, waiting, review, escalations };
}

export function managerWorkload(data: ManagerDashboardData, now: Date): ManagerWorkloadRow[] {
  if (Array.isArray(data.workload) && data.workload.length > 0) return data.workload;
  const byOwner = new Map<string, ManagerWorkloadRow>();
  for (const c of data.cases.filter(activeCase)) {
    for (const owner of c.owners || []) {
      const existing = byOwner.get(owner) || { id: owner, role: 'staff', assigned: 0, due: 0, overdue: 0, review: 0 };
      existing.assigned += 1;
      if (isDueThisWeek(c.dueDates || [], now)) existing.due += 1;
      if (isOverdue(c.dueDates || [], now)) existing.overdue += 1;
      if (c.review) existing.review += 1;
      byOwner.set(owner, existing);
    }
  }
  return Array.from(byOwner.values());
}
