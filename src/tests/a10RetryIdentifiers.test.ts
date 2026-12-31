import { it } from 'vitest';
import { rejects, strictEqual } from 'node:assert/strict';
import { A10DuplicateWorkflowService } from '../server/ai/workforce/a10DuplicateWorkflow';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
const id = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const service = new A10DuplicateWorkflowService({} as never, {} as never);
const input = { scope, request_id: 'attempt-1', evidence_source_ids: [id] };

for (const value of ['', ' attempt', 'attempt ', 'a\u200bb', 'a\nb', 'x'.repeat(129)]) {
  it('rejects ambiguous A10 retry identity ' + JSON.stringify(value), async () => {
    await rejects(service.submitDuplicateCheckJob('test', { ...input, request_id: value }),
      { code: 'WORKFORCE_INVALID_REQUEST_ID', status: 400 });
    await rejects(service.submitDuplicateCheckJob('test', { ...input, idempotency_key: value }),
      { code: 'WORKFORCE_INVALID_IDEMPOTENCY_KEY', status: 400 });
    await rejects(service.recordDuplicateDecision('test', {
      scope, request_id: value, advisory_id: id,
      decision: 'ESCALATE', rationale: 'Inspect matching records', expected_evidence_fingerprint: 'a'.repeat(64),
    }),
    { code: 'WORKFORCE_INVALID_DECISION_REQUEST', status: 400 });
  });
}

it('allows bounded retry keys to reach authorization', async () => {
  const actorCheck = new Error('actor check reached');
  const env = { verifyActor: async () => { throw actorCheck; } };
  const workflow = new A10DuplicateWorkflowService(env as never, {} as never);
  await rejects(workflow.submitDuplicateCheckJob('test', input), actorCheck);
  await rejects(workflow.submitDuplicateCheckJob('test', {
    ...input, request_id: 'x'.repeat(128), idempotency_key: 'y'.repeat(128),
  }), actorCheck);
});

it('rejects a changing selection without invoking its reader', async () => {
  let reads = 0;
  await rejects(service.submitDuplicateCheckJob('test', {
    ...input,
    get evidence_source_ids() { reads++; return [id]; },
  }), { code: 'WORKFORCE_INVALID_EVIDENCE_SELECTION', status: 400 });
  strictEqual(reads, 0);
});

it('protects the authorized case and selected sources during evidence loading', async () => {
  let protectedRead = false;
  const env = {
    verifyActor: async () => ({ tenant_id: 'firm', uid: 'staff', status: 'active', role: 'reviewer' }),
    getKillSwitches: async () => ({ stopped_agents: [], stopped_stages: [], stopped_tools: [] }),
    loadCase: async () => ({ ...scope, active_stage: 3, status: 'ACTIVE', preparer_uid: 'maker', reviewer_uid: 'staff' }),
    isStaffAssigned: async () => true,
    loadEvidence: async (tenant: string, current: typeof scope, ids: readonly string[]) => {
      protectedRead = tenant === 'firm' && current.client_id === 'client' && ids[0] === id &&
        !Reflect.set(current, 'client_id', 'other') && !Reflect.set(ids, 0, 'other');
      return [];
    },
  };
  const workflow = new A10DuplicateWorkflowService(env as never, {} as never);
  await rejects(workflow.submitDuplicateCheckJob('test', input),
    { code: 'WORKFORCE_EVIDENCE_NOT_AUTHORIZED', status: 403 });
  strictEqual(protectedRead, true);
});
