const STAFF_LIBRARY_ROLES = new Set([
  'accountant',
  'preparer',
  'bookkeeper',
  'reviewer',
  'senior_reviewer',
  'practice_manager',
  'operations',
  'admin',
  'super_admin',
  'super_administrator',
]);

export function canReadTaxFormsLibrary(userOrRole?: string | { role?: string; status?: string } | null, _lifecycle?: string): boolean {
  if (!userOrRole) return false;
  if (typeof userOrRole === 'string') return STAFF_LIBRARY_ROLES.has(userOrRole);
  if (userOrRole.status && userOrRole.status !== 'active') return false;
  return Boolean(userOrRole.role && STAFF_LIBRARY_ROLES.has(userOrRole.role));
}
