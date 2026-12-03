import { useCallback, useEffect, useState } from 'react';
import { apiRequest } from '../services/api';
import type { ClientServiceCase, ClientServiceSnapshot } from '../types/clientServiceDashboard';

export function useClientServiceDashboardData(..._args: any[]) {
  const [snapshot, setSnapshot] = useState<ClientServiceSnapshot | null>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest<ClientServiceSnapshot>('/api/workspace/client-service/dashboard');
      setSnapshot(res);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load client service dashboard.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return {
    allowed: true,
    scopeKey: 'client-service',
    sessionKey: 'client-service',
    status,
    snapshot,
    data: snapshot,
    loading,
    error,
    refresh,
    reload: refresh,
  };
}

export function useClientServiceDetail(clientId?: string | null, ..._args: any[]) {
  const [detail, setDetail] = useState<any>(null);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const refresh = useCallback(async () => {
    if (!clientId) {
      setDetail(null);
      return;
    }
    setLoading(true);
    setStatus('loading');
    setError(null);
    try {
      const res = await apiRequest(`/api/workspace/client-service/clients/${encodeURIComponent(clientId)}`);
      setDetail(res);
      setStatus('ready');
    } catch (err: any) {
      setError(err?.message || 'Unable to load client detail.');
      setStatus('error');
    } finally {
      setLoading(false);
    }
  }, [clientId]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { detail, data: detail, status, loading, error, refresh, reload: refresh };
}

export function useClientServiceSearch(...args: any[]) {
  const queryArg = typeof args[0] === 'string' ? args[0] : typeof args[3] === 'string' ? args[3] : '';
  const [results, setResults] = useState<ClientServiceCase[]>([]);
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = (queryArg || '').trim();
  const valid = trimmed.length >= 2;

  useEffect(() => {
    if (!valid) {
      setResults([]);
      setStatus('idle');
      return;
    }
    let active = true;
    setLoading(true);
    setStatus('loading');
    apiRequest<{ items?: ClientServiceCase[]; matches?: ClientServiceCase[] }>(
      `/api/workspace/client-service/search?q=${encodeURIComponent(trimmed)}`
    )
      .then((res) => {
        if (active) {
          const list = Array.isArray(res?.matches) ? res.matches : Array.isArray(res?.items) ? res.items : [];
          setResults(list);
          setStatus('ready');
        }
      })
      .catch((err: any) => {
        if (active) {
          setError(err?.message || 'Search failed.');
          setStatus('error');
        }
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [trimmed, valid]);

  return { valid, matches: results, results, items: results, status, loading, error };
}
