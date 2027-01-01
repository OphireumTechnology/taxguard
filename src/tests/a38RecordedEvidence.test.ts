import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { buildEvidencePins } from '../server/ai/workforce/authority';
import { a38EvidenceStates } from '../server/ai/workforce/filingReadinessEvidence';
import type { AuthorizedDocumentEvidence, WorkforceAdvisoryOutput, WorkforceHumanDecisionRecord, WorkforceCaseRecord } from '../server/ai/workforce/contracts';
import { createPerAgentHarness, SCOPE, REVIEWER_UID } from './helpers/workforcePerAgentHarness';

const kinds = ['return', 'signature', 'release', 'authorization', 'validation'];
const checks = Object.fromEntries(['form_8879_signed', 'cpa_release_recorded', 'zero_blocking_diagnostics',
  'filing_authorization_confirmed', 'package_validated', 'evidence_supplied', 'versions_match', 'zero_open_points',
  'recorded_return_counts_available', 'recorded_current_returns_approved', 'recorded_current_returns_quality_passed',
  'recorded_current_returns_authorized', 'recorded_current_returns_released', 'recorded_current_returns_signed',
  'filing_evidence_pins_complete', 'case_ready', 'return_version_current'].map(key => [key, true]));

async function setup() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A38'));
  const docs: AuthorizedDocumentEvidence[] = kinds.map((_kind, i) => ({ ...SCOPE, source_id: `aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaa${i + 1}`,
    document_record_id: `bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbb${i + 1}`, document_version: 1, source_hash: String(i + 1).repeat(64),
    document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
  const initial = await h.env.loadCase(SCOPE.tenant_id, SCOPE);
  assert.ok(initial);
  let record: WorkforceCaseRecord = { ...initial, status: 'READY',
    preparationFacts: { open_points: 0, approved_calculations: 1, serious_diagnostics: 0,
      returns: { current: 1, approved: 1, quality_passed: 1, authorized: 1, released: 1, signed: 1 } } };
  h.env.loadCase = async () => record;
  h.env.loadEvidence = async (tenant, _scope, ids) => docs.filter(d => d.tenant_id === tenant && ids.includes(d.source_id));
  const { pins, fingerprint } = buildEvidencePins(docs);
  const advisory: WorkforceAdvisoryOutput = {
    advisory_id: 'a37-advisory', agent_id: 'A37', agent_name: 'Filing Readiness', batch_id: 'BATCH_4_REVIEW_RELEASE',
    workflow_stage: 16, scope: SCOPE, job_id: null, status: 'ADVISORY', summary: 'Synthetic readiness evidence',
    findings: [], structured_data: { checks, unmet_gates: [], recorded_case_status: 'READY',
      recorded_filing_counts_complete: true, recorded_case_facts: record.preparationFacts!,
      filing_authorized: false, filing_transmitted: false, filing_evidence_states: a38EvidenceStates(docs),
      evidence_records: docs.map((doc, i) => ({ kind: kinds[i], source_id: doc.source_id, document_record_id: doc.document_record_id,
        document_version: doc.document_version, source_hash: doc.source_hash, return_version: 1 })) },
    evidence_pins: pins, evidence_fingerprint: fingerprint, authority_citations: [],
    required_reviewer_role: 'CPA_EA', permitted_decisions: ['ACKNOWLEDGE'], output_audience: 'CPA_EA',
    human_review_required: true, authoritative_mutation: false, external_submission_allowed: false,
    created_at: '2027-01-01T00:00:00Z', requested_by: 'a37-maker',
  };
  const ack: WorkforceHumanDecisionRecord = { ...SCOPE, decision_id: 'a37-ack', advisory_id: advisory.advisory_id,
    agent_id: 'A37', decision: 'ACKNOWLEDGE', bound_evidence_fingerprint: fingerprint, bound_evidence_versions: pins,
    reviewer_uid: REVIEWER_UID, reviewer_role: 'cpa', rationale: 'Synthetic recorded acknowledgement',
    synthetic_staging_gate_used: false, authoritative_mutation: false, recorded_at: '2027-01-01T01:00:00Z' };
  await h.store.saveAdvisory(advisory);
  const input = h.input({ idempotency_key: 'a38-case-unique', evidence_source_ids: [docs[0].source_id],
    payload: { included_forms: ['Form 1040'], package_source_id: docs[0].source_id, package_version: 1, readiness_passed: true } });
  const run = () => h.dispatcher.executeAgent('executor', input);
  const accept = (a: WorkforceAdvisoryOutput) => h.dispatcher.recordHumanDecision('reviewer', {
    scope: SCOPE, request_id: 'review-a38', advisory_id: a.advisory_id, decision: 'ACKNOWLEDGE',
    expected_evidence_fingerprint: a.evidence_fingerprint, rationale: 'Reviewed the advisory metadata only.' });
  return { h, docs, advisory, ack, run, accept, input, setRecord: (r: Partial<WorkforceCaseRecord>) => { record = { ...record, ...r }; } };
}
test('typed readiness without persisted acknowledgement never clears A38', async () => {
  const f = await setup();
  const result = await f.run();
  assert.equal(result.structured_data.handoff_status, 'CORRECTION_REQUIRED');
  assert.equal(result.structured_data.readiness_evidence, null);
  assert.ok((result.structured_data.blockers as string[]).includes('A37_READINESS_REQUIRED'));
});
test('durable independent acknowledgement of exact return produces advisory-only manifest and stable replay', async () => {
  const f = await setup();
  await f.h.store.recordDecisionAtomic(f.ack);
  const result = await f.run();
  assert.equal(result.structured_data.handoff_status, 'AWAITING_FILER_REVIEW');
  assert.equal(result.structured_data.manifest_schema, 'A38-v3');
  assert.deepEqual(result.structured_data.readiness_evidence,
    { advisory_id: f.advisory.advisory_id, decision_id: f.ack.decision_id, evidence_fingerprint: f.advisory.evidence_fingerprint });
  assert.equal(result.external_submission_allowed, false);
  assert.equal(result.structured_data.filing_authorized, false);
  assert.equal((await f.run()).advisory_id, result.advisory_id);
  assert.equal((await f.accept(result)).authoritative_mutation, false);
});
test('downgraded dependency invalidates replay and acknowledgement even with unchanged version/hash', async () => {
  const f = await setup();
  await f.h.store.recordDecisionAtomic(f.ack);
  const result = await f.run();
  f.docs[1] = { ...f.docs[1], document_status: 'RELEASED' };
  await assert.rejects(f.run, { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(() => f.accept(result), { code: 'STALE_EVIDENCE_CONFLICT' });
});
test('newer failed A37 evidence, self-acknowledgement and mismatched package each fail closed', async () => {
  for (const variant of ['newer', 'self', 'package']) {
    const f = await setup();
    await f.h.store.recordDecisionAtomic({ ...f.ack, ...(variant === 'self' ? { reviewer_uid: f.advisory.requested_by } : {}) });
    if (variant === 'newer') await f.h.store.saveAdvisory({ ...f.advisory, advisory_id: 'newer-a37', created_at: '2027-01-01T02:00:00Z', status: 'REVIEW_REQUIRED' });
    const result = variant === 'package'
      ? await f.h.dispatcher.executeAgent('executor', { ...f.input, evidence_source_ids: [f.docs[1].source_id],
        payload: { ...f.input.payload, package_source_id: f.docs[1].source_id } }) : await f.run();
    assert.equal(result.structured_data.handoff_status, 'CORRECTION_REQUIRED', variant);
  }
});
test('case change invalidates retry and human acknowledgement', async () => {
  const f = await setup();
  await f.h.store.recordDecisionAtomic(f.ack);
  const result = await f.run();
  f.setRecord({ status: 'ACTIVE' });
  await assert.rejects(f.run, { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(() => f.accept(result), { code: 'STALE_EVIDENCE_CONFLICT' });
});
