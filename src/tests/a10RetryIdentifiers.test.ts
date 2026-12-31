import { it } from 'vitest';
import { rejects, strictEqual } from 'node:assert/strict';
import { A10DuplicateWorkflowService, matchesA10JobTransition, matchesA10Submission } from '../server/ai/workforce/a10DuplicateWorkflow';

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

it('checks persisted A10 job chronology on submission, retry and before claiming work', async () => {
  const env = {
    verifyActor: async () => ({ tenant_id: 'firm', uid: 'staff', status: 'active', role: 'reviewer' }),
    getKillSwitches: async () => ({ stopped_agents: [], stopped_stages: [], stopped_tools: [] }),
    loadCase: async () => ({ ...scope, case_record_id: 'record', active_stage: 3, status: 'ACTIVE',
      preparer_uid: 'maker', reviewer_uid: 'staff' }),
    isStaffAssigned: async () => true,
    loadEvidence: async () => [{ ...scope, source_id: id, document_record_id: id, document_version: 1,
      source_hash: 'a'.repeat(64), quarantine_status: 'CLEAN', document_status: 'VERIFIED' }],
  };
  const created_at = '2026-12-31T09:00:00.000002Z';
  let updated_at = '2026-12-31T17:00:00.000002+08:00';
  let created = true;
  let claims = 0;
  const store = {
    createOrGetJob: async (job: object) => ({ job: { ...job, created_at, updated_at }, created }),
    getJob: async () => ({ ...scope, case_record_id: 'record', job_id: id, agent_id: 'A10',
      workflow_stage: 3, status: 'QUEUED', created_at, updated_at }),
    updateJobStatus: async () => { claims++; },
  };
  const workflow = new A10DuplicateWorkflowService(env as never, store as never);
  strictEqual((await workflow.submitDuplicateCheckJob('test', input)).created, true);
  const invalid = { code: 'A10_PROCESSING_UNCONFIRMED', status: 503 };
  for (updated_at of ['2026-12-31T09:00:00.000001Z', '2026-02-30T00:00:00Z', '']) {
    for (created of [true, false]) {
      await rejects(workflow.submitDuplicateCheckJob('test', input), invalid);
    }
    await rejects(workflow.processDuplicateCheckJob('test', 'firm', id), invalid);
  }
  strictEqual(claims, 0);
});

it('binds A10 transitions to the original submission across claim, completion and recovery', () => {
  const job = {
    ...scope, job_id: id, case_record_id: 'record', requested_by: 'staff', idempotency_key: 'key',
    agent_id: 'A10', workflow_stage: 3, evidence_source_ids: [id],
    metadata_payload: { purpose: 'DOCUMENT_DUPLICATE_CHECK', evidence_count: 1,
      evidence_fingerprint: 'a'.repeat(64), submission_request_fingerprint: 'b'.repeat(64) },
    status: 'QUEUED', advisory_id: null, error_code: null,
    created_at: '2026-12-31T09:00:00Z', updated_at: '2026-12-31T09:00:01.000002Z',
  } as const;
  const saved = { ...job, status: 'COMPLETED', advisory_id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
    created_at: '2026-12-31T17:00:00+08:00', updated_at: '2026-12-31T09:00:02Z' } as const;
  strictEqual(matchesA10JobTransition(job, saved), true);
  strictEqual(matchesA10JobTransition(job, { ...job, status: 'PROCESSING' }), true);
  for (const patch of [
    { requested_by: 'other' }, { tenant_id: 'other' }, { case_record_id: 'other' },
    { idempotency_key: 'other' }, { evidence_source_ids: [saved.advisory_id] },
    { created_at: '2026-12-31T09:00:00.000001Z' }, { updated_at: '2026-12-31T09:00:01.000001Z' },
    { metadata_payload: { ...job.metadata_payload, submission_request_fingerprint: 'c'.repeat(64) } },
    { metadata_payload: { ...job.metadata_payload, evidence_fingerprint: 'c'.repeat(64) } },
  ]) strictEqual(matchesA10JobTransition(job, { ...saved, ...patch }), false);
});

it('requires both sides of a tracked A10 replay to identify the same submission', () => {
  const fingerprint = 'a'.repeat(64);
  strictEqual(matchesA10Submission(fingerprint, fingerprint), true);
  strictEqual(matchesA10Submission(undefined, undefined), true);
  strictEqual(matchesA10Submission(fingerprint, undefined), false);
  strictEqual(matchesA10Submission(undefined, fingerprint), false);
  strictEqual(matchesA10Submission(fingerprint, 'b'.repeat(64)), false);
  for (const invalid of [null, 42, '', 'a'.repeat(63), 'A'.repeat(64)]) {
    strictEqual(matchesA10Submission(invalid, invalid), false);
  }
});

it('rejects malformed submission provenance before claiming an A10 job', async () => {
  const env = {
    verifyActor: async () => ({ tenant_id: 'firm', uid: 'staff', status: 'active', role: 'reviewer' }),
    getKillSwitches: async () => ({ stopped_agents: [], stopped_stages: [], stopped_tools: [] }),
    loadCase: async () => ({ ...scope, case_record_id: 'record', active_stage: 3, status: 'ACTIVE',
      preparer_uid: 'maker', reviewer_uid: 'staff' }),
    isStaffAssigned: async () => true,
  };
  let claims = 0;
  const store = {
    getJob: async () => ({ ...scope, case_record_id: 'record', job_id: id, agent_id: 'A10',
      workflow_stage: 3, status: 'QUEUED', created_at: '2026-12-31T09:00:00Z', updated_at: '2026-12-31T09:00:00Z',
      metadata_payload: { evidence_fingerprint: 'a'.repeat(64), submission_request_fingerprint: 'invalid' } }),
    updateJobStatus: async () => { claims++; },
  };
  const workflow = new A10DuplicateWorkflowService(env as never, store as never);
  await rejects(workflow.processDuplicateCheckJob('test', 'firm', id),
    { code: 'WORKFORCE_JOB_EVIDENCE_BINDING_INVALID', status: 409 });
  strictEqual(claims, 0);
});
