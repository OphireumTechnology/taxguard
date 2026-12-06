export const LiveWorkflowAuthority = {
  seedFromServerBundle(bundleOrWorkflow: any, eligibility?: any) {
    return eligibility ? { workflow: bundleOrWorkflow, eligibility } : bundleOrWorkflow;
  },
};
