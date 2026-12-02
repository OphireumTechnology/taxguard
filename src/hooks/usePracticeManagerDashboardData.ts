import type { User } from '../types';
import type { PracticeManagerSnapshot } from '../types/practiceManagerDashboard';

const MANAGER_ROLES = new Set([
  'practice_manager',
  'admin',
  'super_admin',
  'super_administrator',
]);

export function usePracticeManagerDashboardData(
  currentUser: User | null,
  authLifecycleState: string,
  _year: string,
  _refresh = 0
) {
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      currentUser &&
      currentUser.status === 'active' &&
      MANAGER_ROLES.has(currentUser.role)
  );

  const data: PracticeManagerSnapshot | null = allowed
    ? {
        cases: [],
        staff: [],
        deadlines: [],
      }
    : null;

  return {
    allowed,
    status: 'ready' as 'loading' | 'ready' | 'error',
    data,
  };
}
