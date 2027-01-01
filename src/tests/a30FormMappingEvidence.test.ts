import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA30FormMapping as mapFacts } from '../server/ai/workforce/batches/batch3TaxPreparation';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { AuthorizedDocumentEvidence, WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { AGENT_INPUT_FIELDS } from '../ai/agentInputFields';
import { createPerAgentHarness, DOC_1, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';

const DOC_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DOC_4 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const DOC_5 = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const docs: AuthorizedDocumentEvidence[] = [DOC_1, DOC_2, DOC_3, DOC_4, DOC_5].map((source_id, i) => ({
  ...SCOPE, source_id, document_record_id: source_id.replace(/-4/, '-5'),
  document_version: i + 1, source_hash: ['a1', 'b2', 'c3', 'd4', 'e5'][i]!.repeat(32),
  document_status: 'VERIFIED', quarantine_status: 'CLEAN',
}));
const report = {
  form_id: 'FORM_1040', tax_year: 2025, snapshot_ref: 'facts-2025-v2',
  schema: { source_id: DOC_3, version: 'FORM_1040:2025:v1' },
  rule_approval: { source_id: DOC_4, approval_ref: 'approval-2025-v1', schema_source_id: DOC_3,
    schema_version: 'FORM_1040:2025:v1', snapshot_ref: 'facts-2025-v2', approved: true },
  lines: [
    { fact_key: 'agi_cents', form_line: 'Line 11a', mapping_ref: 'mapping-agi', snapshot_ref: 'facts-2025-v2',
      source_id: DOC_1, document_version: 1, source_hash: docs[0]!.source_hash, value_cents: 1000 },
    { fact_key: 'deduction_cents', form_line: 'Line 12e', mapping_ref: 'mapping-deduction', snapshot_ref: 'facts-2025-v2',
      source_id: DOC_2, document_version: 2, source_hash: docs[1]!.source_hash, value_cents: 0 },
  ],
  previous_snapshot: { source_id: DOC_5, snapshot_ref: 'draft-2025-v1', schema_version: 'FORM_1040:2025:v1',
    values: { deduction_cents: 100 } },
};
const payload = { form_id: 'FORM_1040', fact_values: { agi_cents: 1000, deduction_cents: 0 },
  previous_values: { deduction_cents: 100 }, fact_source_ids: { agi_cents: DOC_1, deduction_cents: DOC_2 },
  fact_source_versions: { agi_cents: 1, deduction_cents: 2 }, mapping_evidence: report };
const withReport = (p: Record<string, unknown>) => ({ ...payload, mapping_evidence: { ...report, ...p } });
const run = (p: Record<string, unknown> = payload, evidence = docs, year = 2025) => mapFacts(
  { scope: { ...SCOPE, tax_year: year }, evidence } as unknown as Parameters<typeof mapFacts>[0], p);
const data = (p: Record<string, unknown> = payload, evidence = docs) => JSON.parse(JSON.stringify(run(p, evidence).structured_data));
const legacy = () => { const { mapping_evidence: _omitted, ...p } = payload; return p; };

test('A30 still stages legacy mapped lines but they cannot imply evidence-complete readiness', () => {
  const r = run(legacy());
  assert.equal(r.status, 'REVIEW_REQUIRED');
  assert.equal(data(legacy()).mapping_evidence.status, 'REPORTED_EVIDENCE_REQUIRED');
  assert.equal(data(legacy()).mapped_lines.length, 2);
});
test('A30 binds staged line values, current and prior snapshot, schema and reported approval to distinct pins', () => {
  const r = run(), d = data();
  assert.equal(r.status, 'ADVISORY');
  assert.equal(d.mapping_evidence.status, 'REPORTED_LINKS_MATCH');
  assert.deepEqual(d.mapping_evidence.issues, []);
  assert.equal(d.mapping_evidence.schema_approval_verified, false);
  assert.equal(d.return_mutated, false);
  assert.equal(d.return_use, 'BLOCKED');
  assert.equal(d.mapping_evidence.evidence_pins.length, 5);
  assert.deepEqual(d.mapped_lines.map((l: { change: string }) => l.change), ['ADD', 'UPDATE']);
  assert.equal(d.mapping_evidence.line_checks[1].previous_value, 100);
  assert.deepEqual(d.mapping_evidence.line_checks[1].gaps, []);
  assert.deepEqual(new Set(r.findings[0]!.evidence_source_ids), new Set(docs.map(p => p.source_id)));
});
test('A30 reports schema and approval version, snapshot and source disagreements', () => {
  for (const [patch, issue] of [
    [{ schema: { ...report.schema, version: 'FORM_1040:2024:v1' } }, 'SCHEMA_VERSION_UNSUPPORTED_OR_CHANGED'],
    [{ rule_approval: { ...report.rule_approval, approved: false } }, 'MAPPING_APPROVAL_NOT_REPORTED'],
    [{ rule_approval: { ...report.rule_approval, schema_source_id: DOC_2 } }, 'MAPPING_APPROVAL_CONTEXT_MISMATCH'],
    [{ rule_approval: { ...report.rule_approval, snapshot_ref: 'older-facts' } }, 'MAPPING_APPROVAL_CONTEXT_MISMATCH'],
    [{ rule_approval: { ...report.rule_approval, source_id: DOC_3 } }, 'SCHEMA_APPROVAL_SOURCE_REUSED'],
  ] as const) {
    assert.equal(run(withReport(patch)).status, 'REVIEW_REQUIRED');
    assert.ok(data(withReport(patch)).mapping_evidence.issues.includes(issue), issue);
  }
});
test('A30 refuses omitted prior evidence and reports prior value or context disagreement, including zero', () => {
  for (const previous_snapshot of [undefined, { ...report.previous_snapshot, values: {} },
    { ...report.previous_snapshot, values: { deduction_cents: 0 } }]) {
    const p = withReport({ previous_snapshot });
    assert.equal(run(p).status, 'REVIEW_REQUIRED');
    assert.ok(data(p).mapping_evidence.line_checks[1].gaps.includes('PREVIOUS_VALUE_UNVERIFIED'));
  }
  const p = withReport({ previous_snapshot: { ...report.previous_snapshot, snapshot_ref: report.snapshot_ref } });
  assert.ok(data(p).mapping_evidence.issues.includes('PREVIOUS_SNAPSHOT_CONTEXT_MISMATCH'));
  const unchanged = { ...payload, previous_values: { deduction_cents: 0 },
    mapping_evidence: { ...report, previous_snapshot: { ...report.previous_snapshot, values: { deduction_cents: 0 } } } };
  assert.equal(data(unchanged).mapped_lines[1].change, 'UNCHANGED');
  assert.equal(run(unchanged).status, 'ADVISORY');
});
test('A30 catches line value, target, snapshot and source-pin mismatches without dropping independent preview', () => {
  for (const patch of [{ value_cents: 999 }, { form_line: 'Line 99' }, { snapshot_ref: 'old-facts' },
    { source_id: DOC_2 }, { document_version: 2 }, { source_hash: docs[1]!.source_hash }]) {
    const p = withReport({ lines: [{ ...report.lines[0], ...patch }, report.lines[1]] });
    assert.equal(run(p).status, 'REVIEW_REQUIRED');
    assert.equal(data(p).mapped_lines.length, 2);
    assert.ok(data(p).mapping_evidence.line_checks[0].gaps.length);
    assert.deepEqual(data(p).mapping_evidence.line_checks[1].gaps, []);
  }
  assert.ok(data(withReport({ lines: [report.lines[1]] })).mapping_evidence.line_checks[0].gaps.includes('LINE_MAPPING_REPORT_REQUIRED'));
});
test('A30 handles stale expected fact versions and rejects reuse of prerequisite record or bytes', () => {
  const p = { ...payload, fact_source_versions: { agi_cents: 3, deduction_cents: 2 } };
  assert.deepEqual(data(p).unmapped_keys, ['agi_cents']);
  assert.ok(data(p).mapping_evidence.issues.includes('MAPPING_REPORT_HAS_UNSTAGED_LINES'));
  for (const patch of [{ source_hash: docs[2]!.source_hash }, { document_record_id: docs[2]!.document_record_id }]) {
    const changed = docs.map((d, i) => i === 3 ? { ...d, ...patch } : d);
    assert.equal(run(payload, changed).status, 'REVIEW_REQUIRED');
    assert.ok(data(payload, changed).mapping_evidence.issues.includes('SCHEMA_APPROVAL_SOURCE_REUSED'));
  }
});
test('A30 rejects report sources that are unavailable, foreign, unverified, quarantined or malformed', () => {
  for (const patch of [{ tenant_id: 'foreign' }, { client_id: 'foreign' }, { tax_case_id: 'other' },
    { tax_year: 2024 }, { document_status: 'RELEASED' }, { quarantine_status: 'PENDING' },
    { document_version: 0 }, { source_hash: 'bad' }]) {
    const changed = docs.map((d, i) => i === 2 ? { ...d, ...patch } : d) as AuthorizedDocumentEvidence[];
    assert.throws(() => run(payload, changed), /MAPPING_EVIDENCE_SOURCE_UNAVAILABLE/);
  }
  assert.throws(() => run(withReport({ schema: { ...report.schema, source_id: 'missing' } })), /MAPPING_EVIDENCE_SOURCE_UNAVAILABLE/);
  assert.throws(() => run(withReport({ tax_year: 2024 })), /MAPPING_EVIDENCE_SCOPE_MISMATCH/);
  assert.throws(() => run(withReport({ form_id: 'FORM_1120' })), /MAPPING_EVIDENCE_SCOPE_MISMATCH/);
});
test('A30 rejects malformed report, ambiguity and non-integer facts without introducing new schemas', () => {
  for (const patch of [{ schema: null }, { lines: [report.lines[0], report.lines[0]] },
    { lines: [report.lines[0], { ...report.lines[1], form_line: 'Line 11a' }] },
    { lines: [report.lines[0], { ...report.lines[1], mapping_ref: 'mapping-agi' }] },
    { lines: Array(1) }, { lines: [{ ...report.lines[0], value_cents: 0.5 }] },
    { rule_approval: { ...report.rule_approval, approved: 'true' } }, { unknown: true }])
    assert.throws(() => run(withReport(patch)), /MAPPING_INVALID_EVIDENCE/);
  assert.throws(() => run({ ...payload, mapping_evidence: null }), /MAPPING_INVALID_EVIDENCE/);
  const future = docs.map(d => ({ ...d, tax_year: 2026 }));
  const result = run(withReport({ tax_year: 2026 }), future, 2026);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.mapped_lines, []);
});
test('A30 staff input fields match the dispatcher spec', () => {
  assert.deepEqual(AGENT_INPUT_FIELDS.A30, getWorkforceAgentSpec('A30').authorized_inputs.filter(k => k !== 'scope'));
  assert.ok(AGENT_INPUT_FIELDS.A30?.includes('mapping_evidence'));
});
function harness() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A30'));
  let current = docs;
  h.env.loadEvidence = async (tenant, _scope, ids) => current.filter(d => d.tenant_id === tenant && ids.includes(d.source_id));
  return { ...h, changePin: () => { current = current.map((d, i) => i === 3 ? { ...d, document_version: d.document_version + 1, source_hash: 'af'.repeat(32) } : d); },
    downgrade: () => { current = current.map((d, i) => i === 3 ? { ...d, document_status: 'RELEASED' as const } : d); } };
}
const decide = (a: WorkforceAdvisoryOutput, decision: 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' = 'APPROVE_PROPOSAL') => ({
  request_id: 'a30-review', scope: a.scope, advisory_id: a.advisory_id, expected_evidence_fingerprint: a.evidence_fingerprint,
  decision, rationale: 'Independent review of the synthetic staged mapping proposal only.',
});
const ids = docs.map(d => d.source_id);
test('A30 dispatcher binds durable proposal evidence, replays safely and allows only independent non-authoritative approval', async () => {
  const h = harness(), input = h.input({ payload, evidence_source_ids: ids, idempotency_key: 'mapping-replay' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  const a = await h.dispatcher.executeAgent('executor', input);
  assert.equal(a.status, 'ADVISORY');
  assert.ok(a.permitted_decisions.includes('APPROVE_PROPOSAL'));
  assert.equal(a.authoritative_mutation, false); assert.equal(a.external_submission_allowed, false);
  const d = JSON.parse(JSON.stringify(a.structured_data));
  for (const p of d.mapping_evidence.evidence_pins)
    assert.deepEqual(p, a.evidence_pins.find(pin => pin.source_id === p.source_id));
  assert.equal((await h.dispatcher.executeAgent('executor', input)).advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
  assert.equal(await h.store.getAdvisory('foreign', a.advisory_id), null);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decide(a)), /SELF_REVIEW_DENIED/);
  const decision = await h.dispatcher.recordHumanDecision('reviewer', decide(a));
  assert.deepEqual(decision.bound_evidence_versions, a.evidence_pins);
  assert.equal(decision.authoritative_mutation, false);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decide(a)), /CONCURRENT_DECISION_CONFLICT/);
});
test('A30 refuses legacy, incomplete and tampered stored approvals even if the advisory previously listed APPROVE', async () => {
  for (const p of [legacy(), withReport({ lines: [] })]) {
    const h = harness(), a = await h.dispatcher.executeAgent('executor', h.input({ payload: p, evidence_source_ids: ids }));
    assert.ok(!a.permitted_decisions.includes('APPROVE_PROPOSAL'));
    h.store.advisories.set(a.advisory_id, { ...a, permitted_decisions: ['APPROVE_PROPOSAL', 'RETURN_FOR_CORRECTION'] });
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decide(a)), /ADVISORY_DECISION_NOT_PERMITTED/);
    assert.equal((await h.dispatcher.recordHumanDecision('reviewer', decide(a, 'RETURN_FOR_CORRECTION'))).authoritative_mutation, false);
  }
  const h = harness(), a = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: ids }));
  const rows = JSON.parse(JSON.stringify(a.structured_data.mapped_lines));
  rows[0].value += 1;
  h.store.advisories.set(a.advisory_id, { ...a, structured_data: { ...a.structured_data, mapped_lines: rows } });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decide(a)), /ADVISORY_DECISION_NOT_PERMITTED/);
  assert.equal(h.store.decisions.size, 0);
});
test('A30 changed evidence refuses human review; failed job retries require a new corrected key', async () => {
  const h = harness(), bad = h.input({ payload: withReport({ schema: { ...report.schema, source_id: 'not-selected' } }),
    evidence_source_ids: ids, idempotency_key: 'mapping-failed' });
  await assert.rejects(h.dispatcher.executeAgent('executor', bad), /MAPPING_EVIDENCE_SOURCE_UNAVAILABLE/);
  await assert.rejects(h.dispatcher.executeAgent('executor', bad), /PREVIOUS_ATTEMPT_FAILED/);
  const a = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: ids, idempotency_key: 'mapping-corrected' }));
  h.changePin();
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decide(a)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
});

test('A30 refuses a VERIFIED-to-RELEASED downgrade, changed stage, or substituted stored pin fingerprint', async () => {
  for (const mode of ['downgrade', 'stage', 'fingerprint']) {
    const h = harness(), a = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: ids }));
    if (mode === 'downgrade') h.downgrade();
    else if (mode === 'stage') {
      const load = h.env.loadCase.bind(h.env);
      h.env.loadCase = async (tenant, scope) => {
        const c = await load(tenant, scope); return c ? { ...c, active_stage: 11 } : null;
      };
    } else h.store.advisories.set(a.advisory_id, { ...a, evidence_fingerprint: '0'.repeat(64) });
    const request = mode === 'fingerprint' ? { ...decide(a), expected_evidence_fingerprint: '0'.repeat(64) } : decide(a);
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', request), /STALE_EVIDENCE_CONFLICT|AUTHORITY_CHANGED/);
    assert.equal(h.store.decisions.size, 0);
  }
});
