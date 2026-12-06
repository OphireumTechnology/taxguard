export function createStaffInvitationLifecycle(
  beginFlow: () => () => void,
  signOutFn: () => Promise<void>,
) {
  return {
    mount() {
      let active = true;
      const endFlow = beginFlow();
      const pendingOps = new Set<Promise<unknown>>();
      return {
        isActive: () => active,
        track<T>(op: Promise<T>): Promise<T> {
          pendingOps.add(op);
          return op.finally(() => {
            pendingOps.delete(op);
          });
        },
        async close() {
          active = false;
          endFlow();
          await Promise.allSettled([...pendingOps]);
          await signOutFn().catch(() => undefined);
        },
      };
    },
  };
}
