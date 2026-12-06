export const CANONICAL_ROUTES: Record<string, string> = {
  home: '/',
  about: '/about',
  founder: '/founder',
  services: '/services',
  industries: '/industries',
  tax_strategies: '/tax-strategies',
  pricing: '/pricing',
  book_consultation: '/book-consultation',
  resources: '/resources',
  careers: '/careers',
  job_detail: '/careers/job',
  contact: '/contact',
  privacy: '/privacy',
  terms: '/terms',
  accessibility: '/accessibility',
  security: '/security',
  disclaimers: '/disclaimers',
  cookies: '/cookies',
  portals: '/portals',
  portal: '/portal',
  client_portal: '/portal',
  client_login: '/portal/login',
  client_register: '/portal/register',
  login: '/portal/login',
  register: '/portal/register',
  staff: '/staff',
  staff_login: '/staff/login',
  staff_onboarding: '/staff/onboarding',
  staff_account_security: '/staff/account-security',
  tax_forms_library: '/staff/forms',
  ai_command_center: '/staff/ai-command-center',
  super_admin_console: '/staff/super-admin',
  admin_login: '/admin/login',
  admin_command_center: '/admin/dashboard',
  admin_users: '/admin/users',
  admin_security: '/admin/security',
  admin_audit: '/admin/audit',
  admin_ai_control: '/admin/ai-control',
  admin_settings: '/admin/settings',
  admin_dashboard: '/admin/dashboard',
  admin_portal: '/admin',
  not_found: '/404',
};

const PATH_TO_PAGE: Record<string, string> = {
  '': 'home',
  'home': 'home',
  'about': 'about',
  'founder': 'founder',
  'services': 'services',
  'industries': 'industries',
  'tax-strategies': 'tax_strategies',
  'pricing': 'pricing',
  'book-consultation': 'book_consultation',
  'resources': 'resources',
  'careers': 'careers',
  'careers/job': 'job_detail',
  'contact': 'contact',
  'privacy': 'privacy',
  'terms': 'terms',
  'accessibility': 'accessibility',
  'security': 'security',
  'disclaimers': 'disclaimers',
  'cookies': 'cookies',
  'portals': 'portals',
  'portal': 'portal',
  'portal/login': 'client_login',
  'portal/register': 'client_register',
  'client/login': 'client_login',
  'client/register': 'client_register',
  'login': 'client_login',
  'register': 'client_register',
  'staff': 'staff',
  'staff/login': 'staff_login',
  'staff/workspace': 'staff',
  'staff/onboarding': 'staff_onboarding',
  'staff/account-security': 'staff_account_security',
  'staff/forms': 'tax_forms_library',
  'staff/super-admin': 'super_admin_console',
  'admin': 'admin_command_center',
  'admin/login': 'admin_login',
  'admin/dashboard': 'admin_command_center',
  'admin/users': 'admin_users',
  'admin/security': 'admin_security',
  'admin/audit': 'admin_audit',
  'admin/ai-control': 'admin_ai_control',
  'admin/settings': 'admin_settings',
};

import type { PageRoute } from '../context/AppContext';

export function normalizeLegacyUrl(hash: string, pathname: string): { canonicalPath: string; page: PageRoute } | null {
  const cleanHash = (hash || '').replace(/^#\/?/, '').replace(/^\/+|\/+$/g, '').toLowerCase();
  const cleanPath = (pathname || '').replace(/^\/+|\/+$/g, '').toLowerCase();
  const target = cleanHash || cleanPath;
  if (!target) return null;
  const mapped = PATH_TO_PAGE[target] as PageRoute | undefined;
  if (mapped && cleanHash) {
    return { canonicalPath: CANONICAL_ROUTES[mapped] || `/${target}`, page: mapped };
  }
  return null;
}

export function applyCanonicalUrl(canonicalPath: string, _page?: string): void {
  if (typeof window === 'undefined') return;
  try {
    if (window.location.pathname !== canonicalPath) {
      window.history.replaceState(null, '', canonicalPath);
    }
  } catch {
    // ignore history errors
  }
}

export function isSuperAdministratorRole(role: string | undefined | null): boolean {
  return role === 'super_admin' || role === 'super_administrator';
}

export function canAccessStaffWorkspace(role: string | undefined | null): boolean {
  if (!role) return false;
  return role !== 'client' && role !== 'prospective_client';
}

export function resolveAuthoritativeStaffWorkspace(role: string | undefined | null): string | null {
  if (!role || role === 'client' || role === 'prospective_client') return null;
  switch (role) {
    case 'admin':
    case 'super_admin':
    case 'super_administrator':
      return 'admin_dashboard';
    case 'operations':
    case 'client_service':
      return 'operations_workspace';
    case 'practice_manager':
      return 'practice_manager_workspace';
    case 'bookkeeper':
      return 'bookkeeper_workspace';
    case 'reviewer':
    case 'senior_reviewer':
      return 'reviewer_workspace';
    default:
      return 'accountant_workspace';
  }
}

export function isProtectedAdminPageRoute(page: string): boolean {
  return [
    'admin_command_center',
    'admin_users',
    'admin_security',
    'admin_audit',
    'admin_ai_control',
    'admin_settings',
  ].includes(page);
}
