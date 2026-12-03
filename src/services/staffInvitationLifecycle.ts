export interface StaffInvitationLease {
  isActive: () => boolean;
  track: <T>(operation: Promise<T>) => Promise<T>;
  close: () => Promise<void>;
}

export function createStaffInvitationLifecycle(
  beginFlow?: () => () => void,
  onSignOut?: () => Promise<void> | void
) {
  return {
    mount(): StaffInvitationLease {
      let active = true;
      const endFlow = beginFlow ? beginFlow() : undefined;
      const pending = new Set<Promise<any>>();
      return {
        isActive: () => active,
        async track<T>(operation: Promise<T>): Promise<T> {
          pending.add(operation);
          try {
            return await operation;
          } finally {
            pending.delete(operation);
          }
        },
        async close(): Promise<void> {
          if (!active) return;
          active = false;
          try {
            await Promise.allSettled(Array.from(pending));
          } finally {
            endFlow?.();
            await onSignOut?.();
          }
        },
      };
    },
  };
}
