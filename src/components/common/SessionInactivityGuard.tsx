import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Clock, LogOut, ShieldAlert } from 'lucide-react';
import { useApp } from '../../context/AppContext';
import {
  broadcastSessionEvent,
  evaluateSessionLock,
  formatRemainingCountdown,
  getSessionTimeoutPolicy,
  SESSION_BROADCAST_CHANNEL,
  SESSION_LOGOUT_SYNC_KEY,
  SESSION_SYNC_STORAGE_KEY,
  type CrossTabSessionMessage,
} from '../../utils/sessionInactivityPolicy';

const ACTIVITY_EVENTS = ['mousedown', 'keydown', 'touchstart', 'scroll', 'pointerdown'] as const;
const ACTIVITY_BROADCAST_THROTTLE_MS = 15_000;
const TICK_INTERVAL_MS = 1_000;

/**
 * Automatic Session Lock & Inactivity Protection Guard (Section 20).
 *
 * Active only for authenticated portal sessions. Tracks user activity across tabs,
 * displays a pre-timeout warning countdown, and automatically signs out and clears
 * client session state upon idle or absolute session expiration.
 */
export const SessionInactivityGuard: React.FC = () => {
  const { currentUser, authLifecycleState, logout } = useApp();
  const isAuthenticated = Boolean(currentUser && authLifecycleState === 'AUTHENTICATED');

  const [warningRemainingMs, setWarningRemainingMs] = useState<number | null>(null);
  const [timeoutNotice, setTimeoutNotice] = useState<string | null>(null);

  const sessionStartedAtRef = useRef<number>(Date.now());
  const lastActivityAtRef = useRef<number>(Date.now());
  const lastBroadcastAtRef = useRef<number>(0);
  const logoutInFlightRef = useRef<boolean>(false);

  const policy = getSessionTimeoutPolicy(currentUser?.role);

  const performForcedSignOut = useCallback(
    async (reason: 'idle_timeout' | 'absolute_timeout', broadcast: boolean) => {
      if (logoutInFlightRef.current) return;
      logoutInFlightRef.current = true;
      setWarningRemainingMs(null);
      if (broadcast) {
        broadcastSessionEvent({ type: 'LOGOUT', timestamp: Date.now(), reason });
      }
      setTimeoutNotice(
        reason === 'absolute_timeout'
          ? 'Your secure session reached its maximum authorized duration and has been signed out.'
          : 'Your secure session was automatically signed out due to inactivity to protect client tax records.'
      );
      try {
        await logout();
      } finally {
        logoutInFlightRef.current = false;
      }
    },
    [logout]
  );

  const recordActivity = useCallback((shouldBroadcast = true) => {
    const now = Date.now();
    lastActivityAtRef.current = now;
    setWarningRemainingMs(null);
    if (shouldBroadcast && now - lastBroadcastAtRef.current >= ACTIVITY_BROADCAST_THROTTLE_MS) {
      lastBroadcastAtRef.current = now;
      broadcastSessionEvent({ type: 'ACTIVITY', timestamp: now });
    }
  }, []);

  // Reset timers whenever a fresh authenticated session begins.
  useEffect(() => {
    if (!isAuthenticated) {
      setWarningRemainingMs(null);
      return;
    }
    const now = Date.now();
    sessionStartedAtRef.current = now;
    lastActivityAtRef.current = now;
    logoutInFlightRef.current = false;
    setTimeoutNotice(null);
  }, [isAuthenticated, currentUser?.id]);

  // Monitor local DOM activity and cross-tab activity/logout broadcasts.
  useEffect(() => {
    if (!isAuthenticated) return;

    const handleUserActivity = () => recordActivity(true);
    for (const eventName of ACTIVITY_EVENTS) {
      window.addEventListener(eventName, handleUserActivity, { passive: true });
    }

    const handleCrossTabMessage = (message: CrossTabSessionMessage | null) => {
      if (!message) return;
      if (message.type === 'ACTIVITY' && typeof message.timestamp === 'number') {
        if (message.timestamp > lastActivityAtRef.current) {
          lastActivityAtRef.current = message.timestamp;
          setWarningRemainingMs(null);
        }
      } else if (message.type === 'LOGOUT') {
        void performForcedSignOut(
          message.reason === 'absolute_timeout' ? 'absolute_timeout' : 'idle_timeout',
          false
        );
      }
    };

    const handleStorage = (event: StorageEvent) => {
      if (event.key === SESSION_SYNC_STORAGE_KEY && event.newValue) {
        const ts = Number(event.newValue);
        if (Number.isFinite(ts)) handleCrossTabMessage({ type: 'ACTIVITY', timestamp: ts });
      } else if (event.key === SESSION_LOGOUT_SYNC_KEY && event.newValue) {
        try {
          const parsed = JSON.parse(event.newValue) as CrossTabSessionMessage;
          handleCrossTabMessage(parsed);
        } catch {
          // Ignore malformed storage entries.
        }
      }
    };

    window.addEventListener('storage', handleStorage);

    let channel: BroadcastChannel | null = null;
    try {
      if (typeof BroadcastChannel !== 'undefined') {
        channel = new BroadcastChannel(SESSION_BROADCAST_CHANNEL);
        channel.onmessage = (event: MessageEvent<CrossTabSessionMessage>) => {
          handleCrossTabMessage(event.data);
        };
      }
    } catch {
      channel = null;
    }

    const interval = window.setInterval(() => {
      const evaluation = evaluateSessionLock({
        now: Date.now(),
        lastActivityAt: lastActivityAtRef.current,
        sessionStartedAt: sessionStartedAtRef.current,
        policy,
      });
      if (evaluation.status === 'expired_absolute') {
        void performForcedSignOut('absolute_timeout', true);
      } else if (evaluation.status === 'expired_idle') {
        void performForcedSignOut('idle_timeout', true);
      } else if (evaluation.status === 'warning') {
        setWarningRemainingMs(evaluation.remainingMs);
      } else {
        setWarningRemainingMs(prev => (prev === null ? null : null));
      }
    }, TICK_INTERVAL_MS);

    return () => {
      window.clearInterval(interval);
      window.removeEventListener('storage', handleStorage);
      for (const eventName of ACTIVITY_EVENTS) {
        window.removeEventListener(eventName, handleUserActivity);
      }
      if (channel) {
        try {
          channel.close();
        } catch {
          // Ignore close errors.
        }
      }
    };
  }, [isAuthenticated, policy, performForcedSignOut, recordActivity]);

  if (!isAuthenticated && timeoutNotice) {
    return (
      <div
        role="status"
        aria-live="polite"
        className="fixed bottom-4 right-4 z-50 max-w-md rounded-xl border border-[#D4A843]/40 bg-[#06182B] p-4 text-sm text-slate-100 shadow-2xl"
      >
        <div className="flex items-start gap-3">
          <ShieldAlert className="mt-0.5 h-5 w-5 flex-shrink-0 text-[#D4A843]" />
          <div className="flex-1">
            <p className="font-semibold text-white">Session Locked for Security</p>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">{timeoutNotice}</p>
          </div>
          <button
            type="button"
            onClick={() => setTimeoutNotice(null)}
            className="text-xs font-semibold text-slate-400 hover:text-white"
            aria-label="Dismiss session timeout notice"
          >
            Dismiss
          </button>
        </div>
      </div>
    );
  }

  if (!isAuthenticated || warningRemainingMs === null) {
    return null;
  }

  return (
    <div
      role="alertdialog"
      aria-modal="true"
      aria-labelledby="session-timeout-warning-title"
      aria-describedby="session-timeout-warning-description"
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#040D18]/80 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl border border-[#D4A843]/40 bg-[#06182B] p-6 text-slate-100 shadow-2xl">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-full bg-[#D4A843]/15 text-[#D4A843]">
            <Clock className="h-5 w-5" />
          </div>
          <div>
            <h2 id="session-timeout-warning-title" className="text-base font-semibold text-white">
              Session Inactivity Warning
            </h2>
            <p className="text-xs text-slate-400">
              Automatic sign-out in{' '}
              <span className="font-mono font-semibold text-[#D4A843]">
                {formatRemainingCountdown(warningRemainingMs)}
              </span>
            </p>
          </div>
        </div>
        <p id="session-timeout-warning-description" className="mt-4 text-sm leading-relaxed text-slate-300">
          To protect confidential tax records under Destria Tax Services security policy, inactive{' '}
          {policy.tier} sessions are automatically signed out across all open browser tabs.
        </p>
        <div className="mt-6 flex items-center justify-end gap-3">
          <button
            type="button"
            onClick={() => void performForcedSignOut('idle_timeout', true)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-600 px-4 py-2 text-xs font-semibold text-slate-200 hover:bg-slate-800"
          >
            <LogOut className="h-3.5 w-3.5" />
            Sign Out Now
          </button>
          <button
            type="button"
            onClick={() => recordActivity(true)}
            className="rounded-lg bg-[#D4A843] px-4 py-2 text-xs font-semibold text-[#06182B] hover:bg-[#E2BD67]"
          >
            Stay Signed In
          </button>
        </div>
      </div>
    </div>
  );
};
