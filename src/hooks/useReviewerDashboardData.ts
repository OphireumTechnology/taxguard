import type { User } from '../types';
import type { ReviewerQueueCase, ReviewerSnapshot } from '../types/reviewerDashboard';
import { reviewerAccess } from '../components/workspace/reviewerDashboardModel';

export function useReviewerDashboardData(
  currentUser: User | null,
  authLifecycleState: string,
  selectedId: string,
  refresh = 0
) {
  const allowed = reviewerAccess(
    currentUser
      ? {
          role: currentUser.role,
          status: currentUser.status,
          tenantId: currentUser.tenantId,
        }
      : null,
    authLifecycleState
  );
  const sessionKey = `${currentUser?.id || ''}:${currentUser?.tenantId || ''}:${authLifecycleState}`;
  const caseKey = `${sessionKey}:${selectedId}:${refresh}`;
  const queueRows: ReviewerQueueCase[] = [];
  const selected = queueRows.find((r) => r.id === selectedId) ?? null;

  return {
    allowed,
    sessionKey,
    caseKey,
    selected,
    queue: {
      status: 'ready' as 'loading' | 'ready' | 'error',
      data: queueRows,
      error: '',
    },
    snapshot: {
      status: 'ready' as 'loading' | 'ready' | 'error',
      data: null as ReviewerSnapshot | null,
      error: '',
    },
  };
}
