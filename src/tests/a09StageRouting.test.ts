import { test } from 'vitest';
import assert from 'node:assert/strict';
import { assertCaseScopeMatch } from '../server/ai/workforce/authority';
import { BATCH_1_AGENT_SPECS, runA00SupervisorOrchestrator } from '../server/ai/workforce/batches/batch1FoundationCollection';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2026 };
const spec = BATCH_1_AGENT_SPECS.find(s => s.agent_id === 'A09')!;
test('A09 case guard admits collection and denies other stages', () => {
  for (const active_stage of [1, 2, 3, 4, 18]) {
    const check = () => assertCaseScopeMatch({ ...scope, active_stage, status: 'ACTIVE', preparer_uid: 'p',
      reviewer_uid: 'r', client_uid: 'u', case_record_id: 'row', engagement_id: 'eng' }, scope, spec.workflow_stages);
    if ([3, 4].includes(active_stage)) assert.doesNotThrow(check);
    else assert.throws(check, /WORKFORCE_STAGE_MISMATCH/);
  }
});
test('supervisor uses actual case stage for default and requested collection routes', () => {
  for (const active_stage of [1, 2, 3, 4]) {
    const ctx = { caseRecord: { active_stage }, workflow_stage: 3, evidence: [] } as unknown as Parameters<typeof runA00SupervisorOrchestrator>[0];
    for (const payload of [{}, { target_agents: ['A09', 'A39'] }]) {
      const result = runA00SupervisorOrchestrator(ctx, payload);
      const planned = result.structured_data.planned_agents as string[];
      assert.equal(planned.includes('A09'), [3, 4].includes(active_stage));
      assert.equal(planned.includes('A39'), false);
    }
  }
});
