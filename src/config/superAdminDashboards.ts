export const SUPER_ADMIN_CONSOLE_PATH = '/staff/super-admin';

export type DashboardDirectoryMode =
  | 'console'
  | 'live'
  | 'admin_live'
  | 'restricted'
  | 'not_built';

export interface DashboardDirectoryEntry {
  id: string;
  key: string;
  label: string;
  title: string;
  description: string;
  role: string;
  path: string;
  category: string;
  mode: DashboardDirectoryMode;
  status: string;
}

export const DASHBOARD_DIRECTORY: DashboardDirectoryEntry[] = [
  {
    id: 'super_admin',
    key: 'super_admin',
    label: 'Super Admin Console',
    title: 'Super Administrator Command Center',
    description: 'Governance, security audit, AI workforce controls, and access.',
    role: 'super_admin',
    path: '/staff/super-admin',
    category: 'Administration',
    mode: 'console',
    status: 'Authoritative governance console',
  },
  {
    id: 'accountant',
    key: 'accountant',
    label: 'Accountant Workspace',
    title: 'Accountant Preparation Workspace',
    description: 'Tax return preparation, workpapers, and client document requests.',
    role: 'accountant',
    path: '/staff',
    category: 'Staff',
    mode: 'live',
    status: 'Available for layout inspection',
  },
  {
    id: 'reviewer',
    key: 'reviewer',
    label: 'Reviewer Workspace',
    title: 'Quality Control & Sign-Off',
    description: 'Technical review queue, variance checks, and return authorization.',
    role: 'reviewer',
    path: '/staff',
    category: 'Staff',
    mode: 'live',
    status: 'Available for layout inspection',
  },
  {
    id: 'bookkeeper',
    key: 'bookkeeper',
    label: 'Bookkeeper Dashboard',
    title: 'General Ledger & Book-to-Tax',
    description: 'Trial balance reconciliation and monthly close workqueue.',
    role: 'bookkeeper',
    path: '/staff',
    category: 'Staff',
    mode: 'live',
    status: 'Available for layout inspection',
  },
  {
    id: 'practice_manager',
    key: 'practice_manager',
    label: 'Practice Manager',
    title: 'Practice Operations & Assignments',
    description: 'Staff capacity, deadline escalation, and engagement staffing.',
    role: 'practice_manager',
    path: '/staff',
    category: 'Management',
    mode: 'live',
    status: 'Available for layout inspection',
  },
  {
    id: 'client_service',
    key: 'client_service',
    label: 'Client Service',
    title: 'Client Service & Intake Operations',
    description: 'Client onboarding follow-ups and appointment coordination.',
    role: 'client_service',
    path: '/staff',
    category: 'Staff',
    mode: 'live',
    status: 'Available for layout inspection',
  },
  {
    id: 'admin',
    key: 'admin',
    label: 'Practice Administration',
    title: 'Practice Admin Workspace',
    description: 'Tenant configuration, staff access management, and billing controls.',
    role: 'admin',
    path: '/admin/dashboard',
    category: 'Administration',
    mode: 'admin_live',
    status: 'Live administrative workspace',
  },
  {
    id: 'client',
    key: 'client',
    label: 'Client Portal',
    title: 'Client Tax Center',
    description: 'Taxpayer onboarding, document vault, status tracker, and billing.',
    role: 'client',
    path: '/portal',
    category: 'Client',
    mode: 'restricted',
    status: 'Restricted: client owner session only',
  },
];

export function findDashboard(idOrKey: string | null | undefined): DashboardDirectoryEntry | undefined {
  if (!idOrKey) return undefined;
  return DASHBOARD_DIRECTORY.find((d) => d.id === idOrKey || d.key === idOrKey);
}
