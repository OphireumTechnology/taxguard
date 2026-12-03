export function guardLiveWorkflowStage(
  requestedOrSnapshot: any,
  activeStage?: any,
  stageStates?: Record<string, string>
): { allowed: boolean; targetStage: number; reason?: string } {
  if (typeof requestedOrSnapshot === 'object' && requestedOrSnapshot !== null) {
    const active = Number(requestedOrSnapshot.workflow?.activeStage || 1);
    const req = Number(activeStage || active);
    return {
      allowed: req <= active,
      targetStage: Math.min(req, active),
      ...(req > active ? { reason: `Complete Stage ${String(active).padStart(2, '0')} first.` } : {}),
    };
  }
  const requestedStage = Number(requestedOrSnapshot || 1);
  const maxAllowed = Math.max(1, Number(activeStage || 1));
  if (requestedStage <= maxAllowed) {
    return { allowed: true, targetStage: requestedStage };
  }
  const key = `stage${requestedStage}`;
  if (stageStates && stageStates[key] && stageStates[key] !== 'LOCKED') {
    return { allowed: true, targetStage: requestedStage };
  }
  return {
    allowed: false,
    targetStage: maxAllowed,
    reason: `Complete Stage ${String(maxAllowed).padStart(2, '0')} before entering Stage ${String(requestedStage).padStart(2, '0')}.`,
  };
}
