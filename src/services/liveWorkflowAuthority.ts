let cachedWorkflow: unknown = null;
let cachedEligibility: unknown = null;

export const LiveWorkflowAuthority = {
  seedFromServerBundle(workflow: unknown, eligibility: unknown): void {
    cachedWorkflow = workflow;
    cachedEligibility = eligibility;
  },

  getSeededBundle(): { workflow: unknown; eligibility: unknown } {
    return { workflow: cachedWorkflow, eligibility: cachedEligibility };
  },

  clear(): void {
    cachedWorkflow = null;
    cachedEligibility = null;
  },
};
