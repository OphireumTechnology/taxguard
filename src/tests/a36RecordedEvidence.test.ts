import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { AuthorizedDocumentEvidence, PreparationFacts } from '../server/ai/workforce/contracts';
import { createPerAgentHarness, DOC_1, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const DOC_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
function fixture() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A36'));
  let facts: PreparationFacts = { open_points: 0, serious_diagnostics: 0, approved_calculations: 1,
    returns: { current: 1, approved: 1, quality_passed: 1, authorized: 1, released: 1, signed: null } };
  let evidence: AuthorizedDocumentEvidence[] = [DOC_1, DOC_2, DOC_3].map((source_id, i) => ({
    ...SCOPE, source_id, document_record_id: source_id, document_version: 1,
    source_hash: String(i + 1).repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN',
  }));
  h.env.loadEvidence = async (tenantId, _scope, ids) => evidence.filter(e => e.tenant_id === tenantId && ids.includes(e.source_id));
  h.env.loadPreparationFacts = async () => facts;
  const now = Date.now();
  const input = h.input({ evidence_source_ids: [DOC_1, DOC_2, DOC_3], idempotency_key: 'a36-fixture',
    payload: { qc_approved: true, identity_verified: true, open_exceptions: 0, final_return_locked: true, consent_active: true,
      approved_return_version: 1, package_return_version: 1, consent_return_version: 1,
      package_issued_at_ms: now - 1000, package_expires_at_ms: now + 60000,
      return_source_id: DOC_1, package_source_id: DOC_2, consent_source_id: DOC_3 } });
  const execute = () => h.dispatcher.executeAgent('executor', input);
  const decide = (a: Awaited<ReturnType<typeof execute>>, decision: 'ACKNOWLEDGE' | 'RETURN_FOR_CORRECTION', token = 'reviewer') =>
    h.dispatcher.recordHumanDecision(token, { request_id: 'req-a36-human', scope: SCOPE, advisory_id: a.advisory_id,
      expected_evidence_fingerprint: a.evidence_fingerprint, decision, rationale: 'Independent synthetic staff review.' });
  return { ...h, input, execute, decide, downgrade: () => { evidence = evidence.map(e => e.source_id === DOC_2
    ? { ...e, document_status: 'RELEASED' } : e); }, changeFacts: () => { facts = { ...facts, serious_diagnostics: 1 }; } };
}
test('recorded readiness persists distinct role pins and same-window replay; only human may acknowledge', async () => {
  const h = fixture();
  const a = await h.execute();
  assert.equal(a.status, 'ADVISORY');
  assert.deepEqual(a.structured_data.signature_evidence_pins, {
    return: { source_id: DOC_1, document_record_id: DOC_1, document_version: 1, source_hash: '1'.repeat(64) },
    package: { source_id: DOC_2, document_record_id: DOC_2, document_version: 1, source_hash: '2'.repeat(64) },
    consent: { source_id: DOC_3, document_record_id: DOC_3, document_version: 1, source_hash: '3'.repeat(64) },
  });
  assert.equal((await h.execute()).advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', h.input));
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE', 'executor'));
  await h.decide(a, 'ACKNOWLEDGE');
  assert.equal(h.store.decisions.size, 1);
  assert.equal(a.structured_data.routing_authorized, false);
  assert.equal(a.structured_data.signature_applied, false);
});
test('same bytes with downgraded document status cannot replay or be acknowledged, but may be corrected', async () => {
  const h = fixture(); const a = await h.execute(); h.downgrade();
  await assert.rejects(h.execute(), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE'), { code: 'STALE_EVIDENCE_CONFLICT' });
  await h.decide(a, 'RETURN_FOR_CORRECTION');
});
test('package expiry invalidates replay and acknowledgement without changing document bytes', async () => {
  const realNow = Date.now; let now = 1800000000000; Date.now = () => now;
  try {
    const h = fixture(); const a = await h.execute();
    now += 60000;
    await assert.rejects(h.execute(), { code: 'STALE_EVIDENCE_CONFLICT' });
    await assert.rejects(h.decide(a, 'ACKNOWLEDGE'), { code: 'STALE_EVIDENCE_CONFLICT' });
    await h.decide(a, 'RETURN_FOR_CORRECTION');
  } finally { Date.now = realNow; }
});
test('recorded diagnostics becoming serious invalidates replay and acknowledgement', async () => {
  const h = fixture(); const a = await h.execute(); h.changeFacts();
  await assert.rejects(h.execute(), { code: 'STALE_EVIDENCE_CONFLICT' });
  await assert.rejects(h.decide(a, 'ACKNOWLEDGE'), { code: 'STALE_EVIDENCE_CONFLICT' });
});

test('client alias reassignment blocks even a previously authorized idempotent replay', async () => {
  const h = fixture(); await h.execute();
  const original = h.env.loadCase.bind(h.env);
  h.env.loadCase = async (tenantId, scope) => {
    const c = await original(tenantId, scope);
    return c ? { ...c, client_uid: 'SYNTHETIC_PREPARER' } : null;
  };
  await assert.rejects(h.execute(), { code: 'SIGNATURE_SCOPE_DENIED' });
});
