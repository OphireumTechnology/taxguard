export function guardLiveWorkflowStage(
  context: {
    status: string;
    taxYear: number;
    workflow: any;
    eligibility: any;
    error?: string | null;
  },
  targetStage: number,
): { allowed: boolean; reason?: string } {
  if (context.status !== 'ready' || !context.workflow) {
    return { allowed: false, reason: context.error || 'Workflow authority is unavailable.' };
  }
  const activeStage = Number(context.workflow.activeStage || 1);
  if (targetStage > activeStage) {
    return {
      allowed: false,
      reason: `Stage ${String(targetStage).padStart(2, '0')} is locked until Stage ${String(activeStage).padStart(2, '0')} completes.`,
    };
  }
  return { allowed: true };
}
