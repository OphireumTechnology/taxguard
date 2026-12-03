let activeFlows = 0;

export function isProviderOnlyIdentityFlowActive(): boolean {
  return activeFlows > 0;
}

export function beginProviderOnlyIdentityFlow(): () => void {
  activeFlows += 1;
  let closed = false;
  return () => {
    if (!closed) {
      closed = true;
      activeFlows = Math.max(0, activeFlows - 1);
    }
  };
}
