import { expect, it } from 'vitest';
import { A10DuplicateWorkflowService } from '../server/ai/workforce/a10DuplicateWorkflow';
import type { WorkforceEnvironment, WorkforceStore } from '../server/ai/workforce/contracts';

const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
async function inspect(mode: string) {
  const current = { ...scope, case_record_id: 'record', active_stage: 3, status: 'ACTIVE',
    reviewer_uid: 'reviewer', preparer_uid: 'maker' };
  let reads = 0;
  const env = {
    verifyActor: async () => ({ uid: 'reviewer', tenant_id: 'tenant', role: 'reviewer', status: 'active' }),
    loadCase: async () => current,
    isStaffAssigned: async () => true,
    getSyntheticStagingConfig: () => ({}),
    getKillSwitches: async () => ({
      global_stop: mode === 'global', stopped_agents: mode === 'agent' ? ['A10'] : [],
      stopped_stages: mode === 'stage' ? [3] : [],
      stopped_tools: mode === 'tool' && reads ? ['document.read'] : [],
    }),
  } as unknown as WorkforceEnvironment;
  const store = {
    listCaseAdvisories: async () => {
      reads++;
      if (mode === 'reassign') current.reviewer_uid = 'other';
      if (mode === 'advance') current.active_stage = 4;
      return [];
    },
  } as unknown as WorkforceStore;
  try {
    await new A10DuplicateWorkflowService(env, store).getCaseDuplicateAdvisories('token', scope);
    return 'ok:' + reads;
  } catch (error) {
    return (error as Error).message + ':' + reads;
  }
}
for (const mode of ['global', 'agent', 'stage', 'tool', 'reassign', 'advance', 'clear']) {
  it('checks A10 inspection authority for ' + mode, async () => {
    const expected = mode === 'clear' ? 'ok:1'
      : mode === 'reassign' || mode === 'advance' ? 'WORKFORCE_AUTHORITY_CHANGED:1'
      : 'WORKFORCE_KILL_SWITCH_ACTIVE:' + (mode === 'tool' ? 1 : 0);
    expect(await inspect(mode)).toBe(expected);
  });
}
