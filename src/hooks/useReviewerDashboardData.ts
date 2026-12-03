import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import type { ReviewerQueueCase, ReviewerSnapshot } from '../types/reviewerDashboard';

export function useReviewerDashboardData(_user?: any, _authState?: any, selectedId = '', ..._args: any[]) {
  const [queueItems, setQueueItems] = useState<ReviewerQueueCase[]>([]);
  const [snapshotData, setSnapshotData] = useState<ReviewerSnapshot | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest<{ queue?: ReviewerQueueCase[]; snapshot?: ReviewerSnapshot; cases?: ReviewerQueueCase[] }>(
        '/api/workspace/reviewer/dashboard'
      );
      setQueueItems(Array.isArray(res?.queue) ? res.queue : Array.isArray(res?.cases) ? res.cases : []);
      setSnapshotData(res?.snapshot ?? null);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load reviewer dashboard.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  const selected = queueItems.find((c) => c.id === selectedId) ?? null;

  return {
    allowed: true,
    status,
    sessionKey: 'reviewer',
    caseKey: selectedId ? `reviewer:${selectedId}` : 'reviewer',
    selected,
    queue: { status, data: queueItems, error },
    snapshot: { status, data: snapshotData, error },
    data: snapshotData,
    loading,
    error,
    refresh,
    reload: refresh,
  };
}
