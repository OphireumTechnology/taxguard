import { it } from 'vitest';
import { deepStrictEqual, rejects, strictEqual } from 'node:assert/strict';
import { A10DuplicateWorkflowService } from '../server/ai/workforce/a10DuplicateWorkflow';
import { buildEvidencePins } from '../server/ai/workforce/authority';
import type {
  AuthorizedDocumentEvidence, WorkforceAdvisoryOutput, WorkforceEnvironment,
  WorkforceJobRecord, WorkforceStore,
} from '../server/ai/workforce/contracts';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2026 };
const jobId = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const otherClaim = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const sourceIds = ['11111111-1111-4111-8111-111111111111', '22222222-2222-4222-8222-222222222222'];
const evidence: readonly AuthorizedDocumentEvidence[] = sourceIds.map(source_id => ({
  ...scope, source_id, document_record_id: source_id, document_version: 1,
  source_hash: 'a'.repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN',
}));
const fixedTime = '2026-12-31T09:00:00Z';

type ClaimMode = 'owned' | 'foreign' | 'missing' | 'owned-lost' | 'foreign-lost';

function harness(mode: ClaimMode = 'owned', change?: 'assignment' | 'kill-switch' | 'replay-assignment') {
  let assigned = true;
  let stopped = false;
  let stored: WorkforceJobRecord = {
    ...scope, job_id: jobId, case_record_id: 'record', requested_by: 'staff', idempotency_key: 'key',
    agent_id: 'A10', workflow_stage: 3, evidence_source_ids: sourceIds,
    metadata_payload: {
      purpose: 'DOCUMENT_DUPLICATE_CHECK', evidence_count: evidence.length,
      evidence_fingerprint: buildEvidencePins(evidence).fingerprint,
      submission_request_fingerprint: 'b'.repeat(64),
    },
    status: 'QUEUED', advisory_id: null, error_code: null,
    created_at: fixedTime, updated_at: fixedTime,
  };
  let saved: WorkforceAdvisoryOutput | null = null;
  let reads = 0;
  const writes: string[] = [];
  const env: Pick<WorkforceEnvironment, 'verifyActor' | 'getKillSwitches' | 'loadCase' | 'isStaffAssigned' | 'loadEvidence'> = {
    verifyActor: async () => ({ tenant_id: 'firm', uid: 'staff', status: 'active', role: 'reviewer' }),
    getKillSwitches: async () => ({ global_stop: stopped, stopped_agents: [], stopped_stages: [], stopped_tools: [] }),
    loadCase: async () => ({ ...scope, case_record_id: 'record', engagement_id: 'engagement', active_stage: 3, status: 'ACTIVE',
      preparer_uid: 'maker', reviewer_uid: 'staff', client_uid: 'client-user' }),
    isStaffAssigned: async () => assigned,
    loadEvidence: async (tenant, currentScope, ids) => {
      strictEqual(tenant, scope.tenant_id);
      deepStrictEqual(currentScope, scope);
      deepStrictEqual(ids, sourceIds);
      reads++;
      return evidence;
    },
  };
  const store: Pick<WorkforceStore, 'getJob' | 'updateJobStatus' | 'completeJobWithAdvisory' | 'getAdvisory'> = {
    getJob: async (tenant, id) => {
      strictEqual(tenant, scope.tenant_id);
      strictEqual(id, jobId);
      return stored;
    },
    updateJobStatus: async (tenant, id, status, patch) => {
      strictEqual(tenant, scope.tenant_id);
      strictEqual(id, jobId);
      writes.push(status);
      if (status === 'PROCESSING') {
        const claim = mode === 'missing' ? undefined : mode.startsWith('foreign') ? otherClaim : patch?.claim_id;
        stored = { ...stored, status, metadata_payload: {
          ...stored.metadata_payload, ...(claim === undefined ? {} : { processing_claim: claim }),
        } };
        if (change === 'assignment') assigned = false;
        if (change === 'kill-switch') stopped = true;
        if (mode.endsWith('lost')) throw new Error('Claim response lost after commit');
      } else {
        strictEqual(patch?.claim_id, stored.metadata_payload.processing_claim);
        const { processing_claim: _claim, ...metadata_payload } = stored.metadata_payload;
        stored = { ...stored, status, metadata_payload, error_code: patch?.error_code ?? null };
      }
      return stored;
    },
    completeJobWithAdvisory: async (advisory, claim) => {
      strictEqual(claim, stored.metadata_payload.processing_claim);
      strictEqual(advisory.scope.tenant_id, scope.tenant_id);
      writes.push('COMPLETED');
      const { processing_claim: _claim, ...metadata_payload } = stored.metadata_payload;
      stored = { ...stored, metadata_payload, status: 'COMPLETED', advisory_id: advisory.advisory_id };
      saved = advisory;
      return stored;
    },
    getAdvisory: async (tenant, id) => {
      strictEqual(tenant, scope.tenant_id);
      strictEqual(id, saved?.advisory_id);
      if (change === 'replay-assignment') assigned = false;
      return saved;
    },
  };
  const service = new A10DuplicateWorkflowService(env as WorkforceEnvironment, store as WorkforceStore, () => fixedTime);
  return {
    process: () => service.processDuplicateCheckJob('test', scope.tenant_id, jobId),
    state: () => ({ stored, reads, writes: [...writes], saved }),
  };
}

for (const mode of ['foreign', 'missing', 'foreign-lost'] as const) {
  it('refuses an unowned A10 claim receipt without touching evidence or terminal state: ' + mode, async () => {
    const h = harness(mode);
    await rejects(h.process(), { code: 'A10_PROCESSING_UNCONFIRMED', status: 503 });
    const s = h.state();
    strictEqual(s.reads, 0);
    strictEqual(s.saved, null);
    deepStrictEqual(s.writes, ['PROCESSING']);
    strictEqual(s.stored.status, 'PROCESSING');
  });
}

for (const mode of ['owned', 'owned-lost'] as const) {
  it('executes the real duplicate check only under its own current claim: ' + mode, async () => {
    const h = harness(mode);
    const result = await h.process();
    strictEqual(result.replayed, false);
    strictEqual(result.job.status, 'COMPLETED');
    strictEqual(result.advisory.structured_data.duplicate_group_count, 1);
    strictEqual(result.advisory.structured_data.additional_matching_record_count, 1);
    strictEqual(result.advisory.structured_data.fraud_assessed, false);
    strictEqual(result.advisory.human_review_required, true);
    strictEqual(result.advisory.authoritative_mutation, false);
    strictEqual(result.advisory.external_submission_allowed, false);
    deepStrictEqual(h.state().writes, ['PROCESSING', 'COMPLETED']);
    strictEqual(h.state().reads, 1);
    strictEqual((await h.process()).replayed, true);
    deepStrictEqual(h.state().writes, ['PROCESSING', 'COMPLETED']);
  });

  it('denies an owned claim before evidence read when assignment is revoked: ' + mode, async () => {
    const h = harness(mode, 'assignment');
    await rejects(h.process(), { code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 });
    const s = h.state();
    strictEqual(s.reads, 0);
    strictEqual(s.saved, null);
    deepStrictEqual(s.writes, ['PROCESSING', 'DENIED']);
    strictEqual(s.stored.status, 'DENIED');
  });
}

it('honors a kill switch enabled during claim persistence before opening evidence', async () => {
  const h = harness('owned', 'kill-switch');
  await rejects(h.process(), { code: 'WORKFORCE_KILL_SWITCH_ACTIVE', status: 403 });
  strictEqual(h.state().reads, 0);
  deepStrictEqual(h.state().writes, ['PROCESSING', 'DENIED']);
});

it('does not re-read protected evidence after assignment changes during completed advisory lookup', async () => {
  const h = harness('owned', 'replay-assignment');
  await h.process();
  await rejects(h.process(), { code: 'WORKFORCE_AUTHORITY_CHANGED', status: 403 });
  strictEqual(h.state().reads, 1);
  strictEqual(h.state().stored.status, 'COMPLETED');
  deepStrictEqual(h.state().writes, ['PROCESSING', 'COMPLETED']);
});
