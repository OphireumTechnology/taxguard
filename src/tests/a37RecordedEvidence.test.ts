import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { AuthorizedDocumentEvidence, PreparationFacts, WorkforceCaseRecord } from '../server/ai/workforce/contracts';
import { createPerAgentHarness, DOC_1, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const sources = [DOC_1, DOC_2, 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  'dddddddd-dddd-4ddd-8ddd-dddddddddddd', 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee'];
const roles = ['return', 'signature', 'release', 'authorization', 'validation'];
function fixture() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A37'));
  let facts: PreparationFacts = { open_points: 0, serious_diagnostics: 0, approved_calculations: 1,
    returns: { current: 1, approved: 1, quality_passed: 1, authorized: 1, released: 1, signed: 1 } };
  let casePatch: Partial<WorkforceCaseRecord> = { status: 'READY' };
  let evidence: AuthorizedDocumentEvidence[] = sources.map((source_id, i) => ({
    ...SCOPE, source_id, document_record_id: source_id, document_version: 1,
    source_hash: String(i + 1).repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN',
  }));
  const load = h.env.loadCase.bind(h.env);
  h.env.loadCase = async (tenantId, scope) => {
    const c = await load(tenantId, scope);
    return c ? { ...c, ...casePatch } : null;
  };
  h.env.loadEvidence = async (tenantId, _scope, ids) => evidence.filter(e => e.tenant_id === tenantId && ids.includes(e.source_id));
  h.env.loadPreparationFacts = async () => facts;
  const input = h.input({ evidence_source_ids: sources, idempotency_key: 'a37-fixture',
    payload: { form_8879_signed: true, cpa_release_recorded: true, blocking_diagnostics: 0,
      filing_authorization_confirmed: true, package_validated: true, return_version: 1,
      signature_return_version: 1, release_return_version: 1, authorization_return_version: 1, validation_return_version: 1,
      return_source_id: sources[0], signature_source_id: sources[1], release_source_id: sources[2],
      authorization_source_id: sources[3], validation_source_id: sources[4] } });
  const execute = () => h.dispatcher.executeAgent('executor', input);
  const decide = (a: Awaited<ReturnType<typeof execute>>, decision: 'ACKNOWLEDGE' | 'RETURN_FOR_CORRECTION' | 'ESCALATE', token = 'reviewer') =>
    h.dispatcher.recordHumanDecision(token, { request_id: 'req-a37-human', scope: SCOPE, advisory_id: a.advisory_id,
      expected_evidence_fingerprint: a.evidence_fingerprint, decision, rationale: 'Independent synthetic filing review.' });
  return { ...h, input, execute, decide,
    downgrade: () => { evidence = evidence.map(e => e.source_id === sources[1] ? { ...e, document_status: 'RELEASED' } : e); },
    changeFacts: () => { facts = { ...facts, returns: { ...facts.returns!, signed: 0 } }; },
    patchCase: (patch: Partial<WorkforceCaseRecord>) => { casePatch = { ...casePatch, ...patch }; } };
}
test('five filing roles persist their exact pins and independent CPA acknowledgement never authorizes filing', async () => {
  const h = fixture(); const a = await h.execute();
  assert.equal(a.status, 'ADVISORY');
  assert.deepEqual(a.structured_data.evidence_records, roles.map((kind, i) => ({
    kind, source_id: sources[i], return_version: 1, document_version: 1,
    document_record_id: sources[i], source_hash: String(i + 1).repeat(64),
  })));
  assert.equal((await h.execute()).advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', h.input));
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE', 'executor'));
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE', 'second_executor'));
  await h.decide(a, 'ACKNOWLEDGE');
  assert.equal(h.store.decisions.size, 1);
  assert.equal(a.structured_data.filing_authorized, false);
  assert.equal(a.structured_data.filing_transmitted, false);
  assert.equal(a.external_submission_allowed, false);
});
test('same bytes after verification downgrade invalidate replay and ACK but still allow correction', async () => {
  const h = fixture(); const a = await h.execute(); h.downgrade();
  await assert.rejects(h.execute(), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE'), { code: 'STALE_EVIDENCE_CONFLICT' });
  await h.decide(a, 'RETURN_FOR_CORRECTION');
});
test('changed case readiness invalidates replay and ACK but allows escalation', async () => {
  const h = fixture(); const a = await h.execute(); h.patchCase({ status: 'IN_REVIEW' });
  await assert.rejects(h.execute(), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE'), { code: 'STALE_EVIDENCE_CONFLICT' });
  await h.decide(a, 'ESCALATE');
});
test('recorded signatures lost after execution invalidate replay and acknowledgement', async () => {
  const h = fixture(); const a = await h.execute(); h.changeFacts();
  await assert.rejects(h.execute(), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE'), { code: 'STALE_EVIDENCE_CONFLICT' });
});
test('client reassignment to executor alias blocks replay; to reviewer alias blocks ACK', async () => {
  const h = fixture(); const a = await h.execute();
  h.patchCase({ client_uid: 'SYNTHETIC_PREPARER' });
  await assert.rejects(h.execute(), { code: 'FILING_SCOPE_DENIED' });
  h.patchCase({ client_uid: 'SYNTHETIC_REVIEWER' });
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE'), { code: 'WORKFORCE_AUTHORITY_CHANGED' });
});
test('a stage advance after execution cannot acknowledge a stale filing advisory', async () => {
  const h = fixture(); const a = await h.execute(); h.patchCase({ active_stage: h.stage + 1 });
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE'), { code: 'WORKFORCE_AUTHORITY_CHANGED' });
});
