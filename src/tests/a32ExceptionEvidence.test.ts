import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA32Exception } from '../server/ai/workforce/batches/batch4ReviewRelease';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import type { AuthorizedDocumentEvidence } from '../server/ai/workforce/contracts';
import { createPerAgentHarness, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const doc: AuthorizedDocumentEvidence = {
  ...SCOPE, source_id: DOC_2, document_record_id: 'bbbbbbbb-2222-4bbb-8bbb-bbbbbbbbbbbb',
  document_status: 'VERIFIED', quarantine_status: 'CLEAN', document_version: 1, source_hash: '2'.repeat(64),
};
const row = { code: 'DIAG_REPORT_W2_TOTAL_MISMATCH', severity: 'info', task_id: 'task-1',
  source_id: DOC_2, rule_version: 'v1', failure_ref: 'failure-1', document_version: 1, source_hash: doc.source_hash };
function run(exceptions: unknown, count: number | null = 1, evidence = [doc]) {
  return runA32Exception({ scope: SCOPE, evidence, caseRecord: { preparationFacts: {
    open_points: count, approved_calculations: null,
  } } } as unknown as Parameters<typeof runA32Exception>[0], { exceptions });
}
const rows = (r: ReturnType<typeof run>) => JSON.parse(JSON.stringify(r.structured_data.routed_exceptions));

test('an empty or understated routing list cannot imply clearance of server-recorded open points', () => {
  assert.equal(run([], null).status, 'EVIDENCE_REQUIRED');
  assert.equal(run([], 1).status, 'EVIDENCE_REQUIRED');
  assert.equal(run([row], 2).structured_data.count_gap, 'FEWER_DRAFTS_THAN_RECORDED_OPEN_POINTS');
  assert.equal(run([row], -1).structured_data.count_gap, 'RECORDED_COUNT_UNAVAILABLE');
  const knownEmpty = run([], 0);
  assert.equal(knownEmpty.status, 'ADVISORY');
  assert.equal(knownEmpty.structured_data.official_exceptions_cleared, false);
  assert.equal(knownEmpty.structured_data.official_exception_coverage_verified, false);
});

test('routing preserves the exact rule, task, source and current pin without claiming a verified failure or assignment', () => {
  const result = run([{ ...row, assignment_verified: true, auto_resolved: true }]);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  const [draft] = rows(result);
  assert.equal(draft.rule_version, 'v1');
  assert.equal(draft.failure_ref, 'failure-1');
  assert.equal(draft.task_id, 'task-1');
  assert.deepEqual(draft.evidence_pin, { source_id: DOC_2, document_record_id: doc.document_record_id,
    document_version: 1, source_hash: doc.source_hash });
  assert.deepEqual(draft.missing_metadata, []);
  for (const flag of ['assignment_verified', 'task_verified', 'failure_verified', 'source_contents_verified', 'resolution_written', 'auto_resolved']) {
    assert.equal(draft[flag], false, flag);
  }
  assert.equal(draft.routed_to_role, 'CPA_EA');
  assert.equal(result.structured_data.assignment_written, false);
  const legacy = run([{ code: row.code, severity: 'info', task_id: row.task_id, source_id: DOC_2 }]);
  assert.equal(legacy.status, 'EVIDENCE_REQUIRED');
  assert.deepEqual(rows(legacy)[0].missing_metadata, ['RULE_VERSION', 'FAILURE_REFERENCE', 'CURRENT_EVIDENCE_PIN']);
});

test('known blocking versioned-report diagnostics cannot be downgraded in either dispatcher', () => {
  for (const code of ['DIAG_VERSIONED_REPORT_REQUIRED', 'DIAG_REPORT_UNSUPPORTED_CONTEXT', 'DIAG_REPORT_UNSUPPORTED_PROFILE',
    'DIAG_REPORT_SNAPSHOT_MISMATCH', 'DIAG_REPORT_WORKPAPER_SNAPSHOT_MISMATCH', 'DIAG_REPORT_W2_LINK_MISMATCH',
    'DIAG_REPORT_W2_TOTAL_MISMATCH', 'DIAG_REPORT_SCHEDULE_C_MISMATCH']) {
    const exceptions = [{ ...row, code, severity: 'info' }];
    assert.equal(run(exceptions).structured_data.critical_count, 1, code);
    assert.equal(dispatchSpecializedAgent({ agentId: 'A32', payload: { exceptions } } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]).riskLevel, 'CRITICAL');
  }
});

test('rejects malformed or duplicate failure metadata and version/hash mismatch', () => {
  for (const input of [
    [{ ...row, rule_version: 'bad ref' }], [{ ...row, failure_ref: '' }],
    [{ ...row, document_version: 0 }], [{ ...row, source_hash: undefined }],
    [{ ...row, source_hash: 'not-a-sha' }], [row, { ...row, code: 'MISSING_FORM' }],
  ]) assert.throws(() => run(input), { code: 'INVALID_EXCEPTION_INPUT' });
  assert.throws(() => run([{ ...row, document_version: 2 }]), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.throws(() => run([{ ...row, source_hash: '3'.repeat(64) }]), { code: 'STALE_EVIDENCE_CONFLICT' });
  const two = run([row, { ...row, code: 'MISSING_FORM', failure_ref: 'failure-2' }], 2);
  assert.equal(two.status, 'REVIEW_REQUIRED');
  assert.deepEqual(two.findings[0].evidence_source_ids, [DOC_2]);
});

test('only one scoped clean verified current document is accepted per source', () => {
  for (const evidence of [
    [], [doc, doc], [{ ...doc, tenant_id: 'foreign' }], [{ ...doc, client_id: 'foreign' }],
    [{ ...doc, tax_case_id: 'foreign' }], [{ ...doc, tax_year: 2024 }],
    [{ ...doc, quarantine_status: 'QUARANTINED' as const }], [{ ...doc, document_status: 'RELEASED' as const }],
  ]) assert.throws(() => run([row], 1, evidence), { code: 'EXCEPTION_SOURCE_UNAVAILABLE' });
});

test('production dispatcher binds same-scope recorded count and current evidence to idempotent execution and independent review', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A32'));
  let count = 1;
  h.env.loadPreparationFacts = async () => ({ open_points: count, approved_calculations: null });
  const input = h.input({ evidence_source_ids: [DOC_2], payload: { exceptions: [row] }, idempotency_key: 'a32-recorded-facts-1' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), { status: 403 });
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), { status: 403 });
  const first = await h.dispatcher.executeAgent('executor', input);
  assert.equal(first.structured_data.recorded_open_point_count, 1);
  assert.equal(first.status, 'REVIEW_REQUIRED');
  assert.equal(h.store.advisories.size, 1);
  assert.equal((await h.dispatcher.executeAgent('executor', input)).advisory_id, first.advisory_id);
  const decision = { request_id: 'a32-review', advisory_id: first.advisory_id, scope: SCOPE,
    expected_evidence_fingerprint: first.evidence_fingerprint, rationale: 'Independently reviewed the proposed routing evidence.', decision: 'ACKNOWLEDGE' as const };
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decision), { status: 403 });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', { ...decision, decision: 'APPROVE_PROPOSAL' }), { code: 'WORKFORCE_DECISION_NOT_PERMITTED' });
  count = 2;
  await assert.rejects(h.dispatcher.executeAgent('executor', input), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision), { code: 'STALE_EVIDENCE_CONFLICT' });
  count = 1;
  const accepted = await h.dispatcher.recordHumanDecision('reviewer', decision);
  assert.equal(accepted.decision, 'ACKNOWLEDGE');
  assert.equal(h.store.decisions.size, 1);
  assert.equal(h.store.advisories.size, 1);
});

test('production dispatcher refuses retry and acknowledgement after the selected document is revised', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A32'));
  h.env.loadPreparationFacts = async () => ({ open_points: 1, approved_calculations: null });
  const input = h.input({ evidence_source_ids: [DOC_2], payload: { exceptions: [row] }, idempotency_key: 'a32-stale-document-1' });
  const advisory = await h.dispatcher.executeAgent('executor', input);
  h.reviseEvidence(DOC_2);
  await assert.rejects(h.dispatcher.executeAgent('executor', input), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', {
    request_id: 'a32-stale-review', advisory_id: advisory.advisory_id, scope: SCOPE,
    expected_evidence_fingerprint: advisory.evidence_fingerprint, rationale: 'Independently reviewed the proposed routing evidence.', decision: 'ACKNOWLEDGE',
  }), { code: 'STALE_EVIDENCE_CONFLICT' });
});

test('review and retry reject a verification downgrade, even with identical document bytes', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A32'));
  h.env.loadPreparationFacts = async () => ({ open_points: 1, approved_calculations: null });
  const input = h.input({ evidence_source_ids: [DOC_2], payload: { exceptions: [row] }, idempotency_key: 'a32-status-downgrade-1' });
  const advisory = await h.dispatcher.executeAgent('executor', input);
  const load = h.env.loadEvidence;
  h.env.loadEvidence = async (...args) => (await load(...args)).map(e => ({ ...e, document_status: 'RELEASED' as const }));
  await assert.rejects(h.dispatcher.executeAgent('executor', input), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', {
    request_id: 'a32-status-review', advisory_id: advisory.advisory_id, scope: SCOPE,
    expected_evidence_fingerprint: advisory.evidence_fingerprint, rationale: 'Independently reviewed the proposed routing evidence.', decision: 'ACKNOWLEDGE',
  }), { code: 'STALE_EVIDENCE_CONFLICT' });
});

test('without document pins, different exception drafts retain distinct advisory fingerprints', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A32'));
  h.env.loadPreparationFacts = async () => ({ open_points: 0, approved_calculations: null });
  const a = await h.dispatcher.executeAgent('executor', h.input({ payload: { exceptions: [] } }));
  const b = await h.dispatcher.executeAgent('executor', h.input({ payload: { exceptions: [{ code: 'MISSING_FORM', severity: 'warning' }] } }));
  assert.notEqual(a.evidence_fingerprint, b.evidence_fingerprint);
});
