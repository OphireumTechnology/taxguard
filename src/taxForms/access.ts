import type { User } from '../types';

const ALLOWED_STAFF_ROLES = new Set([
  'accountant',
  'reviewer',
  'senior_reviewer',
  'bookkeeper',
  'practice_manager',
  'client_service',
  'operations',
  'admin',
  'administrator',
  'founder',
  'super_admin',
  'super_administrator',
]);

export function canReadTaxFormsLibrary(user: User | null, authLifecycleState: string): boolean {
  if (authLifecycleState !== 'AUTHENTICATED' || !user || user.status !== 'active') {
    return false;
  }
  return ALLOWED_STAFF_ROLES.has(String(user.role || '').toLowerCase());
}
