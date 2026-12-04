/**
 * Automatic Session Lock & Inactivity Protection Policy (Master Recovery 10.0 — Section 20)
 *
 * Role-based client-side inactivity timeouts, pre-expiration warnings, absolute session
 * ceilings, and cross-tab activity/logout synchronization. Server-side expiration remains
 * authoritative; this module ensures unattended browser sessions lock promptly and clear
 * in-memory state across all open tabs.
 */

import type { UserRole } from '../types';

export interface SessionTimeoutPolicy {
  /** Inactivity window (ms) before automatic sign-out and state clearing. */
  idleTimeoutMs: number;
  /** Lead time (ms) before idle timeout when the warning dialog is shown. */
  warningWindowMs: number;
  /** Maximum session duration (ms) regardless of ongoing activity. */
  absoluteTimeoutMs: number;
  /** Human-readable policy label for security notices. */
  tier: 'administrator' | 'staff' | 'client';
}

export const SESSION_SYNC_STORAGE_KEY = 'taxguard_session_activity_ts';
export const SESSION_LOGOUT_SYNC_KEY = 'taxguard_session_logout_event';
export const SESSION_BROADCAST_CHANNEL = 'taxguard_session_security_v1';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;

const ADMIN_ROLES = new Set<string>(['admin', 'administrator', 'super_admin', 'super_administrator']);
const CLIENT_ROLES = new Set<string>(['client', 'prospective_client']);

export function getSessionTimeoutPolicy(role: UserRole | string | undefined | null): SessionTimeoutPolicy {
  const normalized = String(role || 'client').toLowerCase();
  if (ADMIN_ROLES.has(normalized)) {
    return {
      idleTimeoutMs: 30 * MINUTE,
      warningWindowMs: 2 * MINUTE,
      absoluteTimeoutMs: 8 * HOUR,
      tier: 'administrator',
    };
  }
  if (CLIENT_ROLES.has(normalized)) {
    return {
      idleTimeoutMs: 60 * MINUTE,
      warningWindowMs: 3 * MINUTE,
      absoluteTimeoutMs: 12 * HOUR,
      tier: 'client',
    };
  }
  return {
    idleTimeoutMs: 45 * MINUTE,
    warningWindowMs: 3 * MINUTE,
    absoluteTimeoutMs: 12 * HOUR,
    tier: 'staff',
  };
}

export interface SessionLockEvaluation {
  status: 'active' | 'warning' | 'expired_idle' | 'expired_absolute';
  remainingMs: number;
}

export function evaluateSessionLock(params: {
  now: number;
  lastActivityAt: number;
  sessionStartedAt: number;
  policy: SessionTimeoutPolicy;
}): SessionLockEvaluation {
  const { now, lastActivityAt, sessionStartedAt, policy } = params;
  const idleDeadline = lastActivityAt + policy.idleTimeoutMs;
  const absoluteDeadline = sessionStartedAt + policy.absoluteTimeoutMs;

  if (now >= absoluteDeadline) {
    return { status: 'expired_absolute', remainingMs: 0 };
  }
  if (now >= idleDeadline) {
    return { status: 'expired_idle', remainingMs: 0 };
  }

  const effectiveDeadline = Math.min(idleDeadline, absoluteDeadline);
  const remainingMs = Math.max(0, effectiveDeadline - now);
  if (remainingMs <= policy.warningWindowMs) {
    return { status: 'warning', remainingMs };
  }
  return { status: 'active', remainingMs };
}

export function formatRemainingCountdown(remainingMs: number): string {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${minutes}:${String(seconds).padStart(2, '0')}`;
}

export type CrossTabSessionMessage =
  | { type: 'ACTIVITY'; timestamp: number }
  | { type: 'LOGOUT'; timestamp: number; reason: 'manual' | 'idle_timeout' | 'absolute_timeout' };

export function broadcastSessionEvent(message: CrossTabSessionMessage): void {
  if (typeof window === 'undefined') return;
  try {
    if (message.type === 'ACTIVITY') {
      window.localStorage.setItem(SESSION_SYNC_STORAGE_KEY, String(message.timestamp));
    } else if (message.type === 'LOGOUT') {
      window.localStorage.setItem(SESSION_LOGOUT_SYNC_KEY, JSON.stringify(message));
    }
  } catch {
    // Storage may be unavailable in restricted contexts.
  }

  try {
    if (typeof BroadcastChannel !== 'undefined') {
      const channel = new BroadcastChannel(SESSION_BROADCAST_CHANNEL);
      channel.postMessage(message);
      channel.close();
    }
  } catch {
    // BroadcastChannel is optional; localStorage storage events still synchronize tabs.
  }
}
