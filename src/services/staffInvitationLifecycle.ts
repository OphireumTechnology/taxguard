export interface StaffInvitationLease {
  isActive(): boolean;
  track(promise: Promise<unknown>): Promise<void>;
  close(): Promise<void>;
}

export interface StaffInvitationLifecycle {
  mount(): StaffInvitationLease;
}

export function createStaffInvitationLifecycle(
  beginProviderOnlyIdentityFlow: () => () => void,
  signOut: () => Promise<void>
): StaffInvitationLifecycle {
  return {
    mount(): StaffInvitationLease {
      let active = true;
      const release = beginProviderOnlyIdentityFlow();
      const pending = new Set<Promise<unknown>>();
      return {
        isActive: () => active,
        async track(promise: Promise<unknown>) {
          pending.add(promise);
          try {
            await promise;
          } finally {
            pending.delete(promise);
          }
        },
        async close() {
          active = false;
          await Promise.allSettled([...pending]);
          await signOut().catch(() => undefined);
          release();
        },
      };
    },
  };
}
