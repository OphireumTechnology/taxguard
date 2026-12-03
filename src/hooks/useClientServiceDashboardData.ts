import { useEffect, useState } from 'react';
import { getStoredToken } from '../services/api';
import type { User } from '../types';

const SERVICE_ROLES = new Set([
  'client_service',
  'operations',
  'practice_manager',
  'admin',
  'administrator',
  'founder',
  'super_admin',
  'super_administrator',
]);

export interface ClientServiceCase {
  id: string;
  clientId: string;
  engagementId: string;
  taxYear: number;
  stage: number;
  status: string;
  documents: Record<string, number>;
}

export interface ClientServiceRequest {
  id: string;
  caseKey: string;
  type: string;
  status: string;
  priority: string;
  dueDate?: string;
  createdAt?: string;
}

export interface ClientServiceThread {
  id: string;
  caseKey: string;
  category: string;
  status: string;
  unread: number;
  lastMessageAt?: string;
}

export interface ClientServiceDashboardData {
  tenantId: string;
  cases: ClientServiceCase[];
  requests: ClientServiceRequest[];
  threads: ClientServiceThread[];
  followUps: Array<{ id: string; caseKey: string; type: string; status: string; dueDate?: string; owner?: string }>;
  escalations: Array<{ id: string; caseKey: string; category: string; level: number; status: string; createdAt?: string }>;
}

export function useClientServiceDashboardData(
  user: User | null,
  authLifecycleState: string,
  year: string,
  refresh: number,
) {
  const token = getStoredToken();
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      user &&
      user.status === 'active' &&
      user.tenantId &&
      token &&
      SERVICE_ROLES.has(String(user.role || '').toLowerCase()),
  );
  const sessionKey = `${user?.id || 'anon'}:${user?.tenantId || ''}:${token || ''}`;
  const scopeKey = `${sessionKey}:${year}`;
  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading');
  const [data, setData] = useState<ClientServiceDashboardData | null>(null);

  useEffect(() => {
    if (!allowed) {
      setStatus('error');
      setData(null);
      return;
    }
    const controller = new AbortController();
    setStatus('loading');
    fetch(`/api/workspace/client-service?taxYear=${encodeURIComponent(year)}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unavailable');
        const body = await res.json();
        setData(body?.data ?? body);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus('error');
          setData(null);
        }
      });
    return () => controller.abort();
  }, [allowed, year, token, refresh]);

  return { allowed, status, data, sessionKey, scopeKey };
}

export function useClientServiceDetail(
  tenantId: string | undefined,
  scopeKey: string,
  selected: ClientServiceCase | undefined,
  kind: 'conversation' | 'request',
  targetId: string,
  refresh: number,
) {
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [data, setData] = useState<any>(null);

  useEffect(() => {
    if (!tenantId || !selected || !targetId) {
      setStatus('idle');
      setData(null);
      return;
    }
    const token = getStoredToken();
    const controller = new AbortController();
    setStatus('loading');
    fetch(`/api/workspace/client-service/${kind}/${encodeURIComponent(targetId)}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unavailable');
        const body = await res.json();
        setData(body);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus('error');
          setData(null);
        }
      });
    return () => controller.abort();
  }, [tenantId, scopeKey, selected, kind, targetId, refresh]);

  return { status, data };
}

export function useClientServiceSearch(
  allowed: boolean,
  tenantId: string | undefined,
  sessionKey: string,
  query: string,
  year: string,
  refresh: number,
) {
  const valid = query.trim().length >= 2;
  const [status, setStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle');
  const [matches, setMatches] = useState<ClientServiceCase[]>([]);

  useEffect(() => {
    if (!allowed || !tenantId || !valid) {
      setMatches([]);
      setStatus('idle');
      return;
    }
    const token = getStoredToken();
    const controller = new AbortController();
    setStatus('loading');
    fetch(`/api/workspace/client-service/search?q=${encodeURIComponent(query.trim())}&taxYear=${encodeURIComponent(year)}`, {
      signal: controller.signal,
      headers: token ? { Authorization: `Bearer ${token}`, 'x-session-token': token } : {},
    })
      .then(async (res) => {
        if (!res.ok) throw new Error('Unavailable');
        const body = await res.json();
        setMatches(Array.isArray(body?.matches) ? body.matches : []);
        setStatus('ready');
      })
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus('error');
          setMatches([]);
        }
      });
    return () => controller.abort();
  }, [allowed, tenantId, sessionKey, query, valid, year, refresh]);

  return { valid, status, matches };
}
