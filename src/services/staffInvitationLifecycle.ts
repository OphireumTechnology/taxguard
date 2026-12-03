export function createStaffInvitationLifecycle(
  beginFlow: () => () => void,
  onLeave: () => Promise<void>,
) {
  return {
    mount() {
      let active = true;
      const release = beginFlow();
      const pending = new Set<Promise<unknown>>();
      return {
        isActive: () => active,
        track<T>(op: Promise<T>): Promise<T> {
          pending.add(op);
          return op.finally(() => pending.delete(op));
        },
        async close() {
          active = false;
          await Promise.allSettled([...pending]);
          await onLeave().catch(() => undefined);
          release();
        },
      };
    },
  };
}
