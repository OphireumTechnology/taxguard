export type CanonicalPageRoute =
  | 'home'
  | 'about'
  | 'founder'
  | 'services'
  | 'industries'
  | 'tax_strategies'
  | 'pricing'
  | 'book_consultation'
  | 'resources'
  | 'careers'
  | 'job_detail'
  | 'contact'
  | 'privacy'
  | 'terms'
  | 'accessibility'
  | 'security'
  | 'disclaimers'
  | 'cookies'
  | 'portals'
  | 'portal'
  | 'client_portal'
  | 'client_login'
  | 'client_register'
  | 'onboarding'
  | 'client_onboarding'
  | 'stage_one_onboard'
  | 'login'
  | 'register'
  | 'staff'
  | 'staff_portal'
  | 'staff_login'
  | 'staff_account_security'
  | 'staff_onboarding'
  | 'accountant_workspace'
  | 'reviewer_workspace'
  | 'senior_reviewer_workspace'
  | 'reviewer_portal'
  | 'bookkeeper_workspace'
  | 'practice_manager_workspace'
  | 'operations_workspace'
  | 'tax_forms_library'
  | 'ai_command_center'
  | 'super_admin_console'
  | 'admin_login'
  | 'admin_command_center'
  | 'admin_users'
  | 'admin_security'
  | 'admin_audit'
  | 'admin_ai_control'
  | 'admin_settings'
  | 'admin_dashboard'
  | 'admin_portal'
  | 'public_v2'
  | 'live_calendar'
  | 'virtual_consultation_room'
  | (string & {});

export interface CanonicalRouteMeta {
  path: string;
  title?: string;
}

export const CANONICAL_ROUTES: Record<string, CanonicalRouteMeta> = {
  home: { path: '/', title: 'Home' },
  about: { path: '/about', title: 'About Us' },
  founder: { path: '/founder', title: 'Founder' },
  services: { path: '/services', title: 'Services' },
  industries: { path: '/industries', title: 'Industries' },
  tax_strategies: { path: '/tax-strategies', title: 'Tax Strategies' },
  pricing: { path: '/pricing', title: 'Pricing' },
  book_consultation: { path: '/book-consultation', title: 'Book Consultation' },
  resources: { path: '/resources', title: 'Resources' },
  careers: { path: '/careers', title: 'Careers' },
  job_detail: { path: '/careers/job', title: 'Career Detail' },
  contact: { path: '/contact', title: 'Contact' },
  privacy: { path: '/privacy', title: 'Privacy Policy' },
  terms: { path: '/terms', title: 'Terms of Service' },
  accessibility: { path: '/accessibility', title: 'Accessibility' },
  security: { path: '/security', title: 'Security' },
  disclaimers: { path: '/disclaimers', title: 'Disclaimers' },
  cookies: { path: '/cookies', title: 'Cookie Policy' },
  portals: { path: '/portals', title: 'Portals' },
  portal: { path: '/portal', title: 'Client Portal' },
  client_portal: { path: '/portal', title: 'Client Portal' },
  client_login: { path: '/portal/login', title: 'Client Sign In' },
  client_register: { path: '/portal/register', title: 'Client Registration' },
  onboarding: { path: '/portal/onboarding', title: 'Onboarding' },
  client_onboarding: { path: '/portal/onboarding', title: 'Onboarding' },
  stage_one_onboard: { path: '/portal/onboarding', title: 'Stage 01 Onboarding' },
  login: { path: '/portal/login', title: 'Sign In' },
  register: { path: '/portal/register', title: 'Register' },
  staff: { path: '/staff', title: 'Staff Workspace' },
  staff_portal: { path: '/staff', title: 'Staff Workspace' },
  staff_login: { path: '/staff/login', title: 'Staff Sign In' },
  staff_account_security: { path: '/staff/account-security', title: 'Staff Account Security' },
  staff_onboarding: { path: '/staff/onboarding', title: 'Staff Onboarding' },
  accountant_workspace: { path: '/staff/accountant', title: 'Accountant Workspace' },
  reviewer_workspace: { path: '/staff/reviewer', title: 'Reviewer Workspace' },
  senior_reviewer_workspace: { path: '/staff/senior-reviewer', title: 'Senior Reviewer Workspace' },
  reviewer_portal: { path: '/staff/reviewer', title: 'Reviewer Portal' },
  bookkeeper_workspace: { path: '/staff/bookkeeper', title: 'Bookkeeper Workspace' },
  practice_manager_workspace: { path: '/staff/practice-manager', title: 'Practice Manager Workspace' },
  operations_workspace: { path: '/staff/operations', title: 'Operations Workspace' },
  tax_forms_library: { path: '/staff/forms', title: 'Tax Forms Library' },
  ai_command_center: { path: '/staff/ai-command', title: 'AI Command Center' },
  super_admin_console: { path: '/staff/super-admin', title: 'Super Admin Console' },
  admin_login: { path: '/admin/login', title: 'Administrator Login' },
  admin_command_center: { path: '/admin/dashboard', title: 'Admin Command Center' },
  admin_users: { path: '/admin/users', title: 'Admin Users' },
  admin_security: { path: '/admin/security', title: 'Admin Security' },
  admin_audit: { path: '/admin/audit', title: 'Admin Audit' },
  admin_ai_control: { path: '/admin/ai-control', title: 'Admin AI Control' },
  admin_settings: { path: '/admin/settings', title: 'Admin Settings' },
  admin_dashboard: { path: '/admin/dashboard', title: 'Admin Dashboard' },
  admin_portal: { path: '/admin', title: 'Admin Portal' },
  public_v2: { path: '/v2', title: 'TaxGuard Public' },
  live_calendar: { path: '/calendar', title: 'Consultation Calendar' },
  virtual_consultation_room: { path: '/meeting', title: 'Virtual Consultation Room' },
};

const LEGACY_MAP: Record<string, { canonicalPath: string; page: CanonicalPageRoute }> = {
  'client-portal': { canonicalPath: '/portal', page: 'portal' },
  'client_portal': { canonicalPath: '/portal', page: 'portal' },
  'client/login': { canonicalPath: '/portal/login', page: 'client_login' },
  'client/register': { canonicalPath: '/portal/register', page: 'client_register' },
  'staff-portal': { canonicalPath: '/staff', page: 'staff' },
  'cpa-portal': { canonicalPath: '/staff', page: 'staff' },
  'accountant-workspace': { canonicalPath: '/staff', page: 'staff' },
  'reviewer-portal': { canonicalPath: '/staff', page: 'staff' },
  'reviewer-workspace': { canonicalPath: '/staff', page: 'staff' },
  'admin-portal': { canonicalPath: '/admin', page: 'admin_portal' },
};

export function resolvePageFromUrl(pathname: string, hash = ''): CanonicalPageRoute | null {
  const legacy = normalizeLegacyUrl(hash, pathname);
  if (legacy?.page) return legacy.page;

  const cleanHash = (hash || '').replace(/^#\/?/, '').replace(/\/+$/, '').toLowerCase();
  const cleanPath = (pathname || '/').replace(/\/+$/, '').toLowerCase() || '/';

  if (cleanHash) {
    const normalizedHash = cleanHash.startsWith('/') ? cleanHash : `/${cleanHash}`;
    for (const [key, meta] of Object.entries(CANONICAL_ROUTES)) {
      if (meta.path === normalizedHash || key === cleanHash.replace(/-/g, '_')) {
        return key;
      }
    }
  }

  for (const [key, meta] of Object.entries(CANONICAL_ROUTES)) {
    if (meta.path === cleanPath) return key;
  }

  if (cleanPath.startsWith('/portal')) return 'portal';
  if (cleanPath.startsWith('/staff')) return 'staff';
  if (cleanPath.startsWith('/admin/login')) return 'admin_login';
  if (cleanPath.startsWith('/admin')) return 'admin_dashboard';
  return 'home';
}

export function normalizeLegacyUrl(
  hash: string,
  pathname: string,
): { canonicalPath: string; page: CanonicalPageRoute } | null {
  const cleanHash = (hash || '').replace(/^#\/?/, '').replace(/^\/+|\/+$/g, '').toLowerCase();
  const cleanPath = (pathname || '').replace(/^\/+|\/+$/g, '').toLowerCase();
  const target = cleanHash || cleanPath;
  if (!target) return null;
  return LEGACY_MAP[target] || null;
}

export function applyCanonicalUrl(canonicalPath: string, page?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.location.pathname !== canonicalPath) {
      window.history.replaceState({ page }, '', canonicalPath);
    }
  } catch {
    // ignore history errors
  }
}

export function isSuperAdministratorRole(role?: string | null): boolean {
  return role === 'super_admin' || role === 'super_administrator';
}

export function canAccessStaffWorkspace(role?: string | null): boolean {
  return Boolean(
    role &&
      [
        'accountant',
        'cpa',
        'reviewer',
        'senior_reviewer',
        'bookkeeper',
        'practice_manager',
        'operations',
        'recruiter',
        'admin',
        'administrator',
        'super_admin',
        'super_administrator',
        'compliance_officer',
      ].includes(role),
  );
}

export function resolveAuthoritativeStaffWorkspace(role?: string | null): string | null {
  if (!role) return null;
  if (role === 'admin' || role === 'administrator' || isSuperAdministratorRole(role)) return 'admin_dashboard';
  if (role === 'operations' || role === 'recruiter') return 'operations_workspace';
  if (role === 'practice_manager') return 'practice_manager_workspace';
  if (role === 'bookkeeper') return 'bookkeeper_workspace';
  if (role === 'reviewer' || role === 'senior_reviewer') return 'reviewer_workspace';
  if (role === 'accountant' || role === 'cpa' || role === 'compliance_officer') return 'accountant_workspace';
  return null;
}

export function isProtectedAdminPageRoute(page: string): boolean {
  return [
    'admin_command_center',
    'admin_users',
    'admin_security',
    'admin_audit',
    'admin_ai_control',
    'admin_settings',
    'admin_dashboard',
    'admin_portal',
  ].includes(page);
}
