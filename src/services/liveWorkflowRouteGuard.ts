export interface LiveWorkflowRouteDecision {
  allowed: boolean;
  stage: number;
  reason?: string;
}

export function guardLiveWorkflowStage(
  contextOrRequestedStage:
    | number
    | {
        status?: string;
        taxYear?: number;
        workflow?: { activeStage?: number; [key: string]: any } | null;
        eligibility?: { eligibleStages?: number[]; [key: string]: any } | null;
        error?: string | null;
      },
  stageOrActiveStage: number
): LiveWorkflowRouteDecision {
  if (typeof contextOrRequestedStage === 'number') {
    const allowed = Number.isFinite(contextOrRequestedStage) && contextOrRequestedStage <= stageOrActiveStage;
    return {
      allowed,
      stage: allowed ? contextOrRequestedStage : stageOrActiveStage,
      reason: allowed ? undefined : 'Stage not yet unlocked.',
    };
  }
  const activeStage = contextOrRequestedStage.workflow?.activeStage ?? 1;
  const eligible = contextOrRequestedStage.eligibility?.eligibleStages;
  const allowed = Array.isArray(eligible)
    ? eligible.includes(stageOrActiveStage) || stageOrActiveStage <= activeStage
    : stageOrActiveStage <= activeStage;
  return {
    allowed,
    stage: stageOrActiveStage,
    reason: allowed ? undefined : 'Complete prior workflow stages to unlock this stage.',
  };
}
