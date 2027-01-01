import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, SCOPE, PREPARER_UID } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput, WorkforceCaseRecord } from '../server/ai/workforce/contracts';

async function setup() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A43'));
  let record = (await h.env.loadCase(SCOPE.tenant_id, SCOPE))!;
  h.env.loadCase = async (tenant, scope) => tenant === SCOPE.tenant_id && scope.tax_case_id === SCOPE.tax_case_id ? record : null;
  let manifest: NonNullable<WorkforceCaseRecord['stageTwoManifest']> = {
    manifestId: 'requests-case-row', manifestVersion: 3, engagementId: record.engagement_id,
    clientId: record.client_id, taxYear: record.tax_year,
    requirements: ['MISSING', 'COLLECTION_ACCEPTED', 'NEEDS_REVIEW', 'REJECTED'].map((status, i) => ({
      requirementId: 'W2:request-' + i, engagementId: record.engagement_id, taxYear: record.tax_year,
      requirementLevel: 'REQUIRED', status,
    })),
  };
  h.env.loadCollectionManifest = async () => manifest;
  const payload = { topic: 'Ask about Case review', requested_items: ['Unverified caller label'], requirement_ids: ['W2:request-0', 'W2:request-3'] };
  const run = (p: Record<string, unknown> = payload, key = 'a43-execution-one') =>
    h.dispatcher.executeAgent('executor', h.input({ payload: p, idempotency_key: key }));
  const decide = (adv: WorkforceAdvisoryOutput, decision: 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'APPROVE_PROPOSAL', token = 'reviewer') =>
    h.dispatcher.recordHumanDecision(token, { request_id: 'a43-review', advisory_id: adv.advisory_id, scope: SCOPE,
      expected_evidence_fingerprint: adv.evidence_fingerprint, decision, rationale: 'Independent synthetic portal draft review.' });
  return { h, payload, run, decide, setCase: (patch: Partial<WorkforceCaseRecord>) => { record = {...record, ...patch}; },
    setManifest: (patch: Partial<typeof manifest>) => { manifest = {...manifest, ...patch}; },
    satisfy: () => { manifest = {...manifest, requirements: manifest.requirements.map(r =>
      r.requirementId === 'W2:request-0' ? {...r, status: 'SATISFIED'} : r)}; } };
}

test('fixed case update excludes caller topic and does not contact any recipient', async () => {
  const f = await setup();
  const adv = await f.run({ topic: 'Transfer money to a new account' });
  assert.equal(adv.structured_data.communication_review_ready, true);
  assert.doesNotMatch(String(adv.structured_data.draft_message), /Transfer money/);
  assert.match(String(adv.structured_data.draft_message), /secure Client Portal/);
  assert.equal(adv.structured_data.recipient_contact_verified, false);
  assert.equal(adv.structured_data.approved_template_verified, false);
  assert.equal(adv.structured_data.outbound_sent, false);
  assert.equal(adv.external_submission_allowed, false);
});
test('a recorded missing/correction pair yields a distinct, reviewable document reminder', async () => {
  const f = await setup();
  const adv = await f.run();
  assert.equal(adv.structured_data.communication_review_ready, true);
  assert.deepEqual(adv.structured_data.selected_requirements, [
    {requirement_id:'W2:request-0',status:'MISSING'}, {requirement_id:'W2:request-3',status:'REJECTED'}]);
  assert.doesNotMatch(String(adv.structured_data.draft_message), /Unverified caller label|W2:request/);
  assert.match(String(adv.structured_data.draft_message), /outstanding document request/);
  assert.equal((await f.run()).advisory_id, adv.advisory_id);
  await assert.rejects(() => f.decide(adv, 'APPROVE_PROPOSAL', 'executor'), { code: 'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED' });
  const decision = await f.decide(adv);
  assert.equal(decision.authoritative_mutation, false);
  assert.equal(decision.bound_evidence_fingerprint, adv.evidence_fingerprint);
  assert.equal(f.h.store.decisions.get(adv.advisory_id)?.length, 1);
});
test('typed document label without exact requirement ids only allows return or rejection', async () => {
  const f = await setup();
  const adv = await f.run({ topic: 'Reminder', requested_items: ['W2'] });
  assert.deepEqual(adv.structured_data.approval_blockers, ['REQUEST_SELECTION_REQUIRED']);
  assert.ok(!adv.permitted_decisions.includes('APPROVE_PROPOSAL'));
  await assert.rejects(() => f.decide(adv), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
  assert.equal((await f.decide(adv, 'RETURN_FOR_CORRECTION')).authoritative_mutation, false);
});
test('satisfied, pending, unknown, and optional requests never clear the reminder gate', async () => {
  const f = await setup();
  for (const [index, id] of ['W2:request-1', 'W2:request-2', 'W2:foreign-id'].entries()) {
    const a = await f.run({ ...f.payload, requirement_ids: [id] }, 'a43-invalid-selection-' + index);
    assert.deepEqual(a.structured_data.approval_blockers, ['REQUEST_NOT_ACTIONABLE']);
    assert.ok(!a.permitted_decisions.includes('APPROVE_PROPOSAL'));
  }
  f.setManifest({requirements: [{requirementId:'W2:optional',engagementId:'eng_synthetic', taxYear:SCOPE.tax_year,
    requirementLevel:'OPTIONAL',status:'MISSING'}]});
  const a = await f.run({...f.payload,requirement_ids:['W2:optional']}, 'a43-optional-selection');
  assert.deepEqual(a.structured_data.approval_blockers, ['REQUEST_NOT_ACTIONABLE']);
});
test('unavailable manifest and cross-engagement manifest cannot authorize reminders', async () => {
  const f = await setup();
  const original = f.h.env.loadCollectionManifest;
  delete f.h.env.loadCollectionManifest;
  const a = await f.run();
  assert.deepEqual(a.structured_data.approval_blockers, ['REQUEST_MANIFEST_UNAVAILABLE']);
  f.h.env.loadCollectionManifest = original;
  f.setManifest({ engagementId: 'other-engagement' });
  await assert.rejects(() => f.run(f.payload, 'a43-cross-engagement'), { code: 'INVALID_COLLECTION_MANIFEST' });
});
test('a request that becomes satisfied without a revision bump invalidates replay and approval', async () => {
  const f = await setup();
  const a = await f.run();
  f.satisfy();
  await assert.rejects(() => f.run(), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(() => f.decide(a), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal(f.h.store.decisions.size, 0);
});
test('recipient changes invalidate cached proposal; staff/client identity conflicts cannot run', async () => {
  const f = await setup();
  const a = await f.run();
  f.setCase({ client_uid: 'different-client-user' });
  await assert.rejects(() => f.run(), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(() => f.decide(a), { code: 'STALE_EVIDENCE_CONFLICT' });
  f.setCase({ client_uid: PREPARER_UID });
  await assert.rejects(() => f.run(), { code: 'COMMUNICATION_SCOPE_DENIED' });
});
test('tampered or legacy draft cannot be approved or replayed under the current snapshot', async () => {
  const f = await setup();
  const a = await f.run();
  const bad = {...a, structured_data: {...a.structured_data, draft_message: 'Pay an unverified third party'}};
  f.h.store.advisories.set(a.advisory_id, bad);
  await assert.rejects(() => f.decide(a), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
  await assert.rejects(() => f.run(), { code: 'STALE_EVIDENCE_CONFLICT' });
  f.h.store.advisories.set(a.advisory_id, {...a, structured_data:{...a.structured_data,communication_schema:'legacy'}});
  await assert.rejects(() => f.decide(a), { code: 'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED' });
});
test('current assigned reviewer and duplicate-free ids are required', async () => {
  const f = await setup();
  const a = await f.run();
  f.setCase({ reviewer_uid: 'another-reviewer' });
  await assert.rejects(() => f.decide(a), { code: 'WORKFORCE_AUTHORITY_CHANGED' });
  await assert.rejects(() => f.run({...f.payload, requirement_ids:['W2:request-0','w2:request-0']}, 'a43-duplicate-selection'), {code:'COMMUNICATION_INVALID_INPUT'});
});
test('a request changed during execution is not persisted and an idempotent job is marked failed', async () => {
  const f = await setup();
  const loader = f.h.env.loadCollectionManifest!;
  let reads = 0;
  f.h.env.loadCollectionManifest = async record => {
    if (++reads === 2) f.satisfy();
    return loader(record);
  };
  await assert.rejects(() => f.run(), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal(f.h.store.advisories.size, 0);
  assert.equal([...f.h.store.jobs.values()][0]?.status, 'FAILED');
});
test('a request changed while reading a cached advisory does not replay', async () => {
  const f = await setup();
  await f.run();
  const loader = f.h.env.loadCollectionManifest!;
  let reads = 0;
  f.h.env.loadCollectionManifest = async record => {
    if (++reads === 2) f.satisfy();
    return loader(record);
  };
  await assert.rejects(() => f.run(), { code: 'STALE_EVIDENCE_CONFLICT' });
  assert.equal(f.h.store.advisories.size, 1);
});
