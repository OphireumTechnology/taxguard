import type { User } from '../types';

const ALLOWED_STAFF_ROLES = new Set([
  'accountant',
  'reviewer',
  'senior_reviewer',
  'bookkeeper',
  'practice_manager',
  'operations',
  'admin',
  'super_admin',
  'super_administrator',
]);

export function canReadTaxFormsLibrary(
  user: User | null | undefined,
  authLifecycleState: string
): boolean {
  return Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      user &&
      user.status === 'active' &&
      ALLOWED_STAFF_ROLES.has(user.role)
  );
}
