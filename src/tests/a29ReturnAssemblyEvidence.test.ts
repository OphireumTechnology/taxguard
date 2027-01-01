import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA29ReturnPreparation as prepare } from '../server/ai/workforce/batches/batch3TaxPreparation';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { AuthorizedDocumentEvidence, WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { AGENT_INPUT_FIELDS } from '../ai/agentInputFields';
import { createPerAgentHarness, DOC_1, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const DOC_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DOC_4 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const DOC_5 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const docs: AuthorizedDocumentEvidence[] = [DOC_1, DOC_2, DOC_3, DOC_4, DOC_5].map((source_id, i) => ({
  ...SCOPE, source_id, document_record_id: source_id.replace(/-4/, '-5'), document_version: i + 1,
  source_hash: String(i + 1).repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN',
}));
const forms = [{ form_id: 'Base', mapping_source_id: DOC_4, depends_on: ['Detail'] },
  { form_id: 'Detail', mapping_source_id: DOC_5 }];
const evidence = {
  tax_year: 2025,
  facts: { source_id: DOC_1, snapshot_ref: 'snapshot-1', complete: true },
  calculation: { source_id: DOC_2, snapshot_ref: 'snapshot-1', calculation_ref: 'calc-1', approval_ref: 'calc-approved-1', approved: true },
  case_approval: { source_id: DOC_3, snapshot_ref: 'snapshot-1', calculation_ref: 'calc-1',
    calculation_approval_ref: 'calc-approved-1', approval_ref: 'case-approved-1', approved: true,
    open_blocking_exceptions: 0, required_forms: ['Detail', 'BASE'] },
  mappings: [
    { form_id: 'Base', source_id: DOC_4, schema_version: 'schema-2025-v1', mapping_ref: 'map-base', snapshot_ref: 'snapshot-1', calculation_ref: 'calc-1', depends_on: ['Detail'] },
    { form_id: 'Detail', source_id: DOC_5, schema_version: 'schema-2025-v1', mapping_ref: 'map-detail', snapshot_ref: 'snapshot-1', calculation_ref: 'calc-1', depends_on: [] },
  ],
};
const payload = { verified_facts_complete: true, approved_calculation_run: true, form_mapping_complete: true,
  open_blocking_exceptions: 0, selected_forms: forms, required_forms: ['base', 'Detail'], assembly_evidence: evidence };
const run = (p: Record<string, unknown> = payload, documents = docs) => prepare(
  { scope: SCOPE, caseRecord: { status: 'ACTIVE' }, evidence: documents } as unknown as Parameters<typeof prepare>[0], p);
const data = (p: Record<string, unknown> = payload, documents = docs) => JSON.parse(JSON.stringify(run(p, documents).structured_data));
const withEvidence = (patch: Record<string, unknown>) => ({ ...payload, assembly_evidence: { ...evidence, ...patch } });

test('A29 never treats reported booleans and selected mapping documents as sufficient assembly evidence', () => {
  const { assembly_evidence: _omitted, ...legacy } = payload;
  assert.equal(run(legacy).status, 'EVIDENCE_REQUIRED');
  assert.equal(data(legacy).assembly_readiness, 'BLOCKED');
  assert.equal(data(legacy).checks.reported_evidence_links_complete, false);
  assert.ok(data(legacy).assembly_evidence.issues.includes('CASE_APPROVAL_EVIDENCE_REQUIRED'));
});
test('A29 binds matching reported approvals, required manifest and mapping dependencies to pins without authorizing use', () => {
  const r = run(), d = data();
  assert.equal(r.status, 'ADVISORY');
  assert.equal(d.assembly_readiness, 'REPORTED_LINKS_MATCH');
  assert.equal(d.authoritative_approvals_verified, false);
  assert.equal(d.return_use, 'BLOCKED');
  assert.equal(d.return_written, false);
  assert.equal(d.filing_authorized, false);
  assert.deepEqual(d.assembly_evidence.issues, []);
  assert.equal(d.assembly_evidence.evidence_pins.length, 5);
  assert.deepEqual(d.checklist.map((x: { form_id: string }) => x.form_id), ['DETAIL', 'BASE']);
  assert.ok(d.checklist.every((x: { mapping_evidence_chain_complete: boolean }) => x.mapping_evidence_chain_complete));
  assert.deepEqual(d.assembly_evidence.case_approval.required_forms, ['BASE', 'DETAIL']);
  assert.equal(d.assembly_evidence.mappings[0].report.evidence_pin.document_version, 4);
});
test('A29 catches mismatched calculation snapshot, case approval and exception counts', () => {
  for (const [patch, code] of [
    [{ calculation: { ...evidence.calculation, snapshot_ref: 'snapshot-old' } }, 'CALCULATION_SNAPSHOT_MISMATCH'],
    [{ case_approval: { ...evidence.case_approval, calculation_approval_ref: 'other-approval' } }, 'CASE_APPROVAL_CONTEXT_MISMATCH'],
    [{ case_approval: { ...evidence.case_approval, open_blocking_exceptions: 1 } }, 'BLOCKING_EXCEPTION_EVIDENCE_MISMATCH'],
    [{ facts: { ...evidence.facts, complete: false } }, 'FACT_SNAPSHOT_INCOMPLETE'],
    [{ calculation: { ...evidence.calculation, approved: false } }, 'CALCULATION_APPROVAL_NOT_REPORTED'],
  ] as const) {
    assert.equal(run(withEvidence(patch)).status, 'EVIDENCE_REQUIRED');
    assert.ok(data(withEvidence(patch)).assembly_evidence.issues.includes(code), code);
  }
});
test('A29 detects hidden required forms and a missing caller manifest, even when selected mappings agree', () => {
  const p = withEvidence({ case_approval: { ...evidence.case_approval, required_forms: ['Base', 'Detail', 'Missing'] } });
  assert.equal(run(p).status, 'EVIDENCE_REQUIRED');
  assert.deepEqual(data(p).missing_forms, ['MISSING']);
  assert.ok(data(p).assembly_evidence.issues.includes('REQUIRED_FORM_MANIFEST_MISMATCH'));
  const { required_forms: _omitted, ...noManifest } = payload;
  assert.equal(run(noManifest).status, 'EVIDENCE_REQUIRED');
});
test('A29 reports mapping identity, dependency and context gaps and propagates incomplete evidence chain', () => {
  const p = withEvidence({ mappings: [evidence.mappings[0], { ...evidence.mappings[1], calculation_ref: 'old-calc', depends_on: ['Other'] }] });
  assert.equal(run(p).status, 'EVIDENCE_REQUIRED');
  assert.deepEqual(data(p).assembly_evidence.mappings[1].gaps, ['MAPPING_CONTEXT_MISMATCH', 'MAPPING_DEPENDENCIES_MISMATCH']);
  assert.deepEqual(data(p).checklist.map((x: { mapping_evidence_chain_complete: boolean }) => x.mapping_evidence_chain_complete), [false, false]);
  assert.equal(data(withEvidence({ mappings: [evidence.mappings[0]] })).assembly_evidence.mappings[1].linked, false);
  assert.ok(data(withEvidence({ mappings: [{ ...evidence.mappings[0], source_id: DOC_5 }, evidence.mappings[1]] })).assembly_evidence.mappings[0].gaps.includes('MAPPING_SOURCE_MISMATCH'));
});
test('A29 refuses reused prerequisite bytes or record identities and cannot use the facts source as a mapping', () => {
  for (const changed of [docs.map((d, i) => i === 1 ? { ...d, source_hash: docs[0].source_hash } : d),
    docs.map((d, i) => i === 1 ? { ...d, document_record_id: docs[0].document_record_id } : d)]) {
    assert.equal(run(payload, changed).status, 'EVIDENCE_REQUIRED');
    assert.ok(data(payload, changed).assembly_evidence.issues.includes('PREREQUISITE_EVIDENCE_NOT_DISTINCT'));
  }
  const p = withEvidence({ mappings: [{ ...evidence.mappings[0], source_id: DOC_1 }, evidence.mappings[1]] });
  assert.ok(data(p).assembly_evidence.mappings[0].gaps.includes('MAPPING_SOURCE_REUSES_PREREQUISITE'));
});
test('A29 rejects cross-year, unselected, foreign tenant, wrong case, quarantined and malformed pins', () => {
  assert.throws(() => run(withEvidence({ tax_year: 2026 })), /RETURN_ASSEMBLY_YEAR_MISMATCH/);
  assert.throws(() => run(payload, docs.slice(0, 4)), /RETURN_MAPPING_OUT_OF_SCOPE/);
  for (const patch of [{ tenant_id: 'foreign' }, { tax_year: 2026 }, { tax_case_id: 'other' },
    { quarantine_status: 'QUARANTINED' }, { document_status: 'DRAFT' }, { document_version: 0 }, { source_hash: 'bad' }])
    assert.throws(() => run(payload, docs.map((d, i) => i === 0 ? { ...d, ...patch } : d) as AuthorizedDocumentEvidence[]), /RETURN_ASSEMBLY_SOURCE_NOT_AUTHORIZED/);
  assert.throws(() => run(withEvidence({ facts: { ...evidence.facts, source_id: 'foreign' } })), /RETURN_ASSEMBLY_SOURCE_NOT_AUTHORIZED/);
});
test('A29 refuses malformed reports, duplicate mapping identity, unselected forms and ambiguous scalar values', () => {
  for (const patch of [{ facts: null }, { calculation: { ...evidence.calculation, approved: 'true' } },
    { case_approval: { ...evidence.case_approval, open_blocking_exceptions: -1 } },
    { mappings: [evidence.mappings[0], evidence.mappings[0]] },
    { mappings: [evidence.mappings[0], { ...evidence.mappings[1], mapping_ref: 'map-base' }] },
    { mappings: [{ ...evidence.mappings[0], form_id: 'Unselected' }] },
    { mappings: Array(1) }, { unknown: 'x' }]) assert.throws(() => run(withEvidence(patch)), /RETURN_INVALID_ASSEMBLY_EVIDENCE/);
});
test('A29 generic staff metadata input exactly matches the dispatcher contract', () => {
  assert.deepEqual(AGENT_INPUT_FIELDS.A29, getWorkforceAgentSpec('A29').authorized_inputs.filter(k => k !== 'scope'));
  assert.ok(AGENT_INPUT_FIELDS.A29?.includes('assembly_evidence'));
});
function harness() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A29'));
  const load = h.env.loadEvidence.bind(h.env);
  h.env.loadEvidence = async (tenant, scope, ids) => [
    ...await load(tenant, scope, ids), ...docs.slice(2).filter(d => tenant === d.tenant_id && ids.includes(d.source_id)),
  ];
  return h;
}
const review = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' = 'ACKNOWLEDGE') => ({
  request_id: 'a29-review', scope: a.scope, advisory_id: a.advisory_id,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision, rationale: 'Independent review of the synthetic return assembly checklist only.',
});
test('A29 dispatcher stores evidence and advisory, safely replays, and permits independent non-authoritative acknowledgement', async () => {
  const h = harness();
  const input = h.input({ payload, evidence_source_ids: docs.map(d => d.source_id), idempotency_key: 'assembly-replay' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  const a = await h.dispatcher.executeAgent('executor', input);
  assert.equal(a.status, 'ADVISORY');
  assert.equal(a.authoritative_mutation, false);
  assert.equal(a.external_submission_allowed, false);
  const d = JSON.parse(JSON.stringify(a.structured_data));
  for (const pin of d.assembly_evidence.evidence_pins)
    assert.deepEqual(pin, a.evidence_pins.find(p => p.source_id === pin.source_id));
  assert.equal((await h.dispatcher.executeAgent('executor', input)).advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
  assert.equal(await h.store.getAdvisory('foreign', a.advisory_id), null);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(a)), /SELF_REVIEW_DENIED/);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(a, 'APPROVE_PROPOSAL')), /DECISION_NOT_PERMITTED/);
  const accepted = await h.dispatcher.recordHumanDecision('reviewer', review(a));
  assert.deepEqual(accepted.bound_evidence_versions, a.evidence_pins);
  assert.equal(accepted.authoritative_mutation, false);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(a)), /CONCURRENT_DECISION_CONFLICT/);
});
test('A29 rejects changed source pin at human review and failed job replay requires a corrected key', async () => {
  const h = harness();
  const ids = docs.map(d => d.source_id);
  const bad = h.input({ payload: withEvidence({ facts: { ...evidence.facts, source_id: 'not-selected' } }), evidence_source_ids: ids, idempotency_key: 'assembly-bad' });
  await assert.rejects(h.dispatcher.executeAgent('executor', bad), /RETURN_ASSEMBLY_SOURCE_NOT_AUTHORIZED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', bad), /PREVIOUS_ATTEMPT_FAILED/);
  const a = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: ids, idempotency_key: 'assembly-fixed' }));
  h.reviseEvidence(DOC_2);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(a)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
});
