import { it } from 'vitest';
import { strictEqual, rejects } from 'node:assert';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';

for (const mode of ['stable', 'role', 'assignment', 'stage', 'reviewer', 'client', 'stop']) {
  it('A34 rechecks decision authority before persistence - ' + mode, async () => {
    const scope = { tenant_id: 't', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
    let auth = 0, reads = 0, assignments = 0, switches = 0, writes = 0;
    const env = {
      verifyActor: async () => ({ uid: 'r', tenant_id: 't', status: 'active',
        role: ++auth === 2 && mode === 'role' ? 'admin' : 'reviewer' }),
      loadCase: async () => ({ ...scope, status: 'IN_REVIEW', preparer_uid: 'p',
        active_stage: ++reads === 2 && mode === 'stage' ? 10 : 6,
        reviewer_uid: reads === 2 && mode === 'reviewer' ? 'other' : 'r',
        client_uid: reads === 2 && mode === 'client' ? 'R' : 'c' }),
      isStaffAssigned: async () => !(++assignments === 2 && mode === 'assignment'),
      getKillSwitches: async () => ({ global_stop: ++switches === 2 && mode === 'stop',
        stopped_agents: [], stopped_stages: [], stopped_tools: [] }),
      getSyntheticStagingConfig: () => ({}),
    };
    const store = {
      getAdvisory: async () => ({ scope, agent_id: 'A34', advisory_id: 'a', workflow_stage: 6,
        requested_by: 'maker', required_reviewer_role: 'REVIEWER', permitted_decisions: ['ACKNOWLEDGE'],
        evidence_pins: [], evidence_fingerprint: 'fingerprint' }),
      recordDecisionAtomic: async (record: unknown) => { writes++; return record; },
    };
    const result = new WorkforceDispatcher(env as never, store as never).recordHumanDecision('synthetic', {
      scope, request_id: 'req', advisory_id: 'a', decision: 'ACKNOWLEDGE',
      expected_evidence_fingerprint: 'fingerprint', rationale: 'Reviewed outstanding questions',
    });
    if (mode === 'stable') strictEqual((await result).authoritative_mutation, false);
    else await rejects(result, { code: mode === 'stop' ? 'WORKFORCE_KILL_SWITCH_ACTIVE' : 'WORKFORCE_AUTHORITY_CHANGED' });
    strictEqual(writes, mode === 'stable' ? 1 : 0);
  });
}
