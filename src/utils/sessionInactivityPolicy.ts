export const SESSION_BROADCAST_CHANNEL = 'destria_session_sync';
export const SESSION_LOGOUT_SYNC_KEY = 'destria_session_logout_sync';
export const SESSION_SYNC_STORAGE_KEY = 'destria_session_activity_sync';

export interface CrossTabSessionMessage {
  type: 'ACTIVITY' | 'LOGOUT';
  timestamp: number;
  reason?: 'idle_timeout' | 'absolute_timeout';
}

export interface SessionTimeoutPolicy {
  tier: 'client' | 'staff' | 'admin';
  idleTimeoutMs: number;
  absoluteTimeoutMs: number;
  warningThresholdMs: number;
}

export function getSessionTimeoutPolicy(role?: string): SessionTimeoutPolicy {
  if (role === 'super_admin' || role === 'super_administrator' || role === 'admin') {
    return {
      tier: 'admin',
      idleTimeoutMs: 15 * 60 * 1000,
      absoluteTimeoutMs: 8 * 60 * 60 * 1000,
      warningThresholdMs: 2 * 60 * 1000,
    };
  }
  if (role && role !== 'client' && role !== 'prospective_client') {
    return {
      tier: 'staff',
      idleTimeoutMs: 30 * 60 * 1000,
      absoluteTimeoutMs: 12 * 60 * 60 * 1000,
      warningThresholdMs: 3 * 60 * 1000,
    };
  }
  return {
    tier: 'client',
    idleTimeoutMs: 20 * 60 * 1000,
    absoluteTimeoutMs: 10 * 60 * 60 * 1000,
    warningThresholdMs: 2 * 60 * 1000,
  };
}

export function evaluateSessionLock(params: {
  now: number;
  lastActivityAt: number;
  sessionStartedAt: number;
  policy: SessionTimeoutPolicy;
}): { status: 'active' | 'warning' | 'expired_idle' | 'expired_absolute'; remainingMs: number } {
  const { now, lastActivityAt, sessionStartedAt, policy } = params;
  const absoluteRemaining = sessionStartedAt + policy.absoluteTimeoutMs - now;
  if (absoluteRemaining <= 0) {
    return { status: 'expired_absolute', remainingMs: 0 };
  }
  const idleRemaining = lastActivityAt + policy.idleTimeoutMs - now;
  if (idleRemaining <= 0) {
    return { status: 'expired_idle', remainingMs: 0 };
  }
  const remainingMs = Math.min(idleRemaining, absoluteRemaining);
  if (remainingMs <= policy.warningThresholdMs) {
    return { status: 'warning', remainingMs };
  }
  return { status: 'active', remainingMs };
}

export function formatRemainingCountdown(ms: number): string {
  const totalSec = Math.max(0, Math.ceil(ms / 1000));
  const mins = Math.floor(totalSec / 60);
  const secs = totalSec % 60;
  return `${mins}:${String(secs).padStart(2, '0')}`;
}

export function broadcastSessionEvent(message: CrossTabSessionMessage): void {
  if (typeof window === 'undefined') return;
  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const ch = new BroadcastChannel(SESSION_BROADCAST_CHANNEL);
      ch.postMessage(message);
      ch.close();
    }
    if (message.type === 'ACTIVITY') {
      window.localStorage.setItem(SESSION_SYNC_STORAGE_KEY, String(message.timestamp));
    } else if (message.type === 'LOGOUT') {
      window.localStorage.setItem(SESSION_LOGOUT_SYNC_KEY, JSON.stringify(message));
    }
  } catch {
    // ignore storage/channel errors
  }
}
