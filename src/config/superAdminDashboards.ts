export interface DashboardDirectoryEntry {
  id: string;
  label: string;
  role: string;
  mode: 'console' | 'live' | 'admin_live' | 'restricted' | 'not_built';
  status: string;
}

export const SUPER_ADMIN_CONSOLE_PATH = '/staff/super-admin';

export const DASHBOARD_DIRECTORY: DashboardDirectoryEntry[] = [
  {
    id: 'super_admin',
    label: 'Super Administrator Console',
    role: 'super_admin',
    mode: 'console',
    status: 'Authoritative governance console',
  },
  {
    id: 'administrator',
    label: 'Practice Administrator',
    role: 'admin',
    mode: 'admin_live',
    status: 'Live administrative workspace',
  },
  {
    id: 'accountant',
    label: 'Preparer / Accountant',
    role: 'accountant',
    mode: 'live',
    status: 'Inspection mode',
  },
  {
    id: 'reviewer',
    label: 'Reviewer / Senior CPA',
    role: 'reviewer',
    mode: 'live',
    status: 'Inspection mode',
  },
  {
    id: 'bookkeeper',
    label: 'Bookkeeper Ledger',
    role: 'bookkeeper',
    mode: 'live',
    status: 'Inspection mode',
  },
  {
    id: 'practice_manager',
    label: 'Practice Manager',
    role: 'practice_manager',
    mode: 'live',
    status: 'Inspection mode',
  },
  {
    id: 'client_service',
    label: 'Client Service & Operations',
    role: 'operations',
    mode: 'live',
    status: 'Inspection mode',
  },
  {
    id: 'client',
    label: 'Client Tax Center',
    role: 'client',
    mode: 'restricted',
    status: 'Restricted to authenticated client owner session',
  },
];

export function findDashboard(id: string | null | undefined): DashboardDirectoryEntry | undefined {
  if (!id) return undefined;
  return DASHBOARD_DIRECTORY.find((d) => d.id === id);
}
