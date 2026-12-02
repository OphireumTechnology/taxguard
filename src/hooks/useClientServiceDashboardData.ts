import { useState } from 'react';
import type { User } from '../types';
import type {
  ClientServiceCase,
  ClientServiceSnapshot,
} from '../types/clientServiceDashboard';

const SERVICE_ROLES = new Set([
  'operations',
  'client_service',
  'practice_manager',
  'admin',
  'super_admin',
  'super_administrator',
]);

export function useClientServiceDashboardData(
  currentUser: User | null,
  authLifecycleState: string,
  _year: string,
  _refresh = 0
) {
  const allowed = Boolean(
    authLifecycleState === 'AUTHENTICATED' &&
      currentUser &&
      currentUser.status === 'active' &&
      SERVICE_ROLES.has(currentUser.role)
  );
  const sessionKey = `${currentUser?.id || ''}:${currentUser?.tenantId || ''}:${authLifecycleState}`;
  const scopeKey = `${sessionKey}:${_year}`;
  const [data] = useState<ClientServiceSnapshot | null>(
    allowed
      ? {
          tenantId: currentUser?.tenantId || 'default',
          cases: [],
          requests: [],
          threads: [],
          followUps: [],
          escalations: [],
        }
      : null
  );

  return {
    allowed,
    sessionKey,
    scopeKey,
    status: 'ready' as 'loading' | 'ready' | 'error',
    data,
  };
}

export function useClientServiceDetail(
  _tenantId: string | undefined,
  _scopeKey: string,
  _selected: ClientServiceCase | undefined,
  _kind: 'conversation' | 'request',
  _id: string,
  _refresh = 0
) {
  return {
    status: 'idle' as 'idle' | 'loading' | 'ready' | 'error',
    data: null as any,
  };
}

export function useClientServiceSearch(
  _allowed: boolean,
  _tenantId: string | undefined,
  _sessionKey: string,
  query: string,
  _year: string,
  _refresh = 0
) {
  return {
    valid: query.trim().length >= 2,
    status: 'ready' as 'loading' | 'ready' | 'error',
    matches: [] as ClientServiceCase[],
  };
}
