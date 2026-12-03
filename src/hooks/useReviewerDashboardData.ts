import { useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import type { User } from '../types';
import type { ReviewerQueueItem, ReviewerSnapshot } from '../types/reviewerDashboard';

const REVIEWER_ROLES = new Set([
  'reviewer',
  'senior_reviewer',
  'admin',
  'administrator',
  'founder',
  'super_admin',
  'super_administrator',
]);

export function useReviewerDashboardData(
  user: User | null,
  authLifecycleState: string,
  selectedId: string,
  refresh: number,
) {
  const token = getStoredToken();
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      user &&
      user.status === 'active' &&
      user.tenantId &&
      token &&
      REVIEWER_ROLES.has(String(user.role || '').toLowerCase()),
  );
  const sessionKey = `${user?.id || 'anon'}:${user?.tenantId || ''}:${token || ''}`;
  const [queue, setQueue] = useState<{ status: 'loading' | 'ready' | 'error'; data: ReviewerQueueItem[]; error?: string }>({
    status: 'loading',
    data: [],
  });
  const [snapshot, setSnapshot] = useState<{ status: 'idle' | 'loading' | 'ready' | 'error'; data: ReviewerSnapshot | null; error?: string }>({
    status: 'idle',
    data: null,
  });

  useEffect(() => {
    if (!allowed) {
      setQueue({ status: 'error', data: [], error: 'Unauthorized' });
      return;
    }
    const controller = new AbortController();
    setQueue((q) => ({ ...q, status: 'loading' }));
    fetch('/api/workspace/reviewer/queue', {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Reviewer queue unavailable');
        const body = await res.json();
        setQueue({ status: 'ready', data: Array.isArray(body?.items) ? body.items : [] });
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setQueue({ status: 'error', data: [], error: err instanceof Error ? err.message : 'Reviewer queue unavailable' });
        }
      });
    return () => controller.abort();
  }, [allowed, token, refresh]);

  const selected = queue.data.find((r) => r.id === selectedId);
  const caseKey = selected ? `${sessionKey}:${selected.id}:${selected.scope.taxYear}` : sessionKey;

  useEffect(() => {
    if (!allowed || !selected) {
      setSnapshot({ status: 'idle', data: null });
      return;
    }
    const controller = new AbortController();
    setSnapshot({ status: 'loading', data: null });
    fetch(`/api/workspace/reviewer/cases/${encodeURIComponent(selected.id)}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Case review snapshot unavailable');
        const body = await res.json();
        setSnapshot({ status: 'ready', data: body?.snapshot ?? body });
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setSnapshot({ status: 'error', data: null, error: err instanceof Error ? err.message : 'Case snapshot unavailable' });
        }
      });
    return () => controller.abort();
  }, [allowed, selected, token, refresh]);

  return { allowed, sessionKey, caseKey, selected, queue, snapshot };
}
