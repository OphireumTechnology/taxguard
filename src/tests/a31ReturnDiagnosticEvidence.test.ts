import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA31ReturnDiagnostics as diagnose } from '../server/ai/workforce/batches/batch3TaxPreparation';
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
function ref(i: number) {
  const { source_id, document_version, source_hash } = docs[i]!;
  return { source_id, document_version, source_hash };
}
const facts = { filing_status: 'SINGLE', taxable_income_cents: 100000, total_tax_cents: 1000,
  has_w2_withholding: true, w2_count: 1, w2_wages_cents: 150000, reported_w2_withholding_cents: 10000,
  has_schedule_c_income: true, schedule_c_attached: true, spouse_present: false,
  schedule_c_count: 1, schedule_c_net_cents: -2000 };
const report = { snapshot_ref: 'draft-2025-v1', tax_year: 2025, return_form: 'FORM_1040',
  snapshot: { ...ref(0), facts },
  rule_profile: { ...ref(1), profile_version: 'A31_BASELINE_V1' },
  w2_workpapers: [{ ...ref(2), snapshot_ref: 'draft-2025-v1', wages_cents: 150000, withholding_cents: 10000 }],
  schedule_c_workpapers: [{ ...ref(3), snapshot_ref: 'draft-2025-v1', gross_income_cents: 8000,
    total_expenses_cents: 10000, reported_net_cents: -2000 }],
};
const { schedule_c_count: _count, schedule_c_net_cents: _net, ...legacyFacts } = facts;
const payload = { ...legacyFacts, snapshot_source_id: DOC_1,
  w2_workpapers: [{ source_id: DOC_3, wages_cents: 150000, withholding_cents: 10000 }], diagnostic_evidence: report };
const run = (p: Record<string, unknown> = payload, evidence = docs, year = 2025) => diagnose(
  { scope: { ...SCOPE, tax_year: year }, evidence } as unknown as Parameters<typeof diagnose>[0], p);
const data = (p: Record<string, unknown> = payload, evidence = docs, year = 2025) =>
  JSON.parse(JSON.stringify(run(p, evidence, year).structured_data));
const withReport = (patch: Record<string, unknown>) => ({ ...payload, diagnostic_evidence: { ...report, ...patch } });
const withFacts = (patch: Record<string, unknown>) => withReport({ snapshot: { ...report.snapshot, facts: { ...facts, ...patch } } });
test('A31 requires versioned evidence for baseline diagnostic readiness', () => {
  const { diagnostic_evidence: _omitted, ...legacy } = payload;
  assert.equal(run(legacy).status, 'REVIEW_REQUIRED');
  assert.ok(data(legacy).blocking_codes.includes('DIAG_VERSIONED_REPORT_REQUIRED'));
  assert.equal(data(legacy).reported_links_match, false);
});
test('A31 reconciles pinned W2 and Schedule C loss, and never grants clearance', () => {
  const result = run(), d = data();
  assert.equal(result.status, 'ADVISORY');
  assert.equal(d.reported_links_match, true);
  assert.deepEqual(d.blocking_codes, []);
  assert.equal(d.diagnostic_evidence.w2_wages_sum_cents, 150000);
  assert.equal(d.diagnostic_evidence.w2_withholding_sum_cents, 10000);
  assert.equal(d.diagnostic_evidence.schedule_c_net_sum_cents, -2000);
  assert.equal(d.diagnostic_evidence.schedule_c_workpapers[0].calculated_net_cents, -2000);
  assert.equal(d.diagnostic_evidence.rule_profile.document_record_id, docs[1]!.document_record_id);
  assert.equal(d.official_diagnostics_cleared, false);
  assert.equal(d.diagnostic_profile_verified, false);
  assert.equal(d.source_contents_verified, false);
  assert.equal(d.filing_authorized, false);
  assert.deepEqual(new Set(result.findings[0]!.evidence_source_ids), new Set(docs.slice(0,4).map(x => x.source_id)));
});
test('A31 blocks changed snapshot facts even if legacy arithmetic passes', () => {
  const p = withFacts({ taxable_income_cents: 100001, has_schedule_c_income: false });
  assert.equal(run(p).status, 'REVIEW_REQUIRED');
  assert.ok(data(p).blocking_codes.includes('DIAG_REPORT_SNAPSHOT_MISMATCH'));
  assert.deepEqual(data(p).diagnostic_evidence.mismatched_snapshot_fields, ['taxable_income_cents', 'has_schedule_c_income']);
});
test('A31 independently reconciles W2 links, totals, count and snapshot reference', () => {
  const variants = [
    [{ wages_cents: 150001 }, 'DIAG_REPORT_W2_TOTAL_MISMATCH'],
    [{ withholding_cents: 9999 }, 'DIAG_REPORT_W2_TOTAL_MISMATCH'],
    [{ snapshot_ref: 'older' }, 'DIAG_REPORT_WORKPAPER_SNAPSHOT_MISMATCH'],
    [{ ...ref(4) }, 'DIAG_REPORT_W2_LINK_MISMATCH'],
  ] as const;
  for (const [patch, code] of variants) {
    const p = withReport({ w2_workpapers: [{ ...report.w2_workpapers[0], ...patch }] });
    assert.equal(run(p).status, 'REVIEW_REQUIRED');
    assert.ok(data(p).blocking_codes.includes(code), code);
  }
  assert.ok(data(withReport({ w2_workpapers: [] })).blocking_codes.includes('DIAG_REPORT_W2_TOTAL_MISMATCH'));
});
test('A31 independently blocks missing or inconsistent Schedule C workpaper summaries', () => {
  for (const p of [withReport({ schedule_c_workpapers: [] }),
    withReport({ schedule_c_workpapers: [{ ...report.schedule_c_workpapers[0], reported_net_cents: -1999 }] }),
    withReport({ schedule_c_workpapers: [{ ...report.schedule_c_workpapers[0], total_expenses_cents: 9999 }] }),
    withFacts({ schedule_c_count: 2 }), withFacts({ schedule_c_net_cents: 0 })]) {
    assert.equal(run(p).status, 'REVIEW_REQUIRED');
    assert.ok(data(p).blocking_codes.includes('DIAG_REPORT_SCHEDULE_C_MISMATCH'));
  }
});
test('A31 flags positive Schedule C net with a false income indicator and preserves independent warnings', () => {
  const positive = { ...facts, has_schedule_c_income: false, schedule_c_net_cents: 2000 };
  const inconsistent = { ...payload, has_schedule_c_income: false, diagnostic_evidence: { ...report,
    snapshot: { ...report.snapshot, facts: positive },
    schedule_c_workpapers: [{ ...report.schedule_c_workpapers[0], gross_income_cents: 12000, reported_net_cents: 2000 }] } };
  assert.equal(run(inconsistent).status, 'REVIEW_REQUIRED');
  assert.ok(data(inconsistent).blocking_codes.includes('DIAG_REPORT_SCHEDULE_C_MISMATCH'));
  const zeroTax = { ...payload, total_tax_cents: 0, diagnostic_evidence: { ...report,
    snapshot: { ...report.snapshot, facts: { ...facts, total_tax_cents: 0 } } } };
  assert.equal(run(zeroTax).status, 'REVIEW_REQUIRED');
  assert.deepEqual(data(zeroTax).blocking_codes, []);
  assert.deepEqual(data(zeroTax).warning_codes, ['DIAG_ZERO_TAX_ON_POSITIVE_INCOME']);
  assert.equal(data(zeroTax).official_diagnostics_cleared, false);
});
test('A31 accepts explicit zero W2 and schedule amounts but not unknown evidence', () => {
  const zero = { ...facts, has_w2_withholding: false, w2_count: 0, w2_wages_cents: 0,
    reported_w2_withholding_cents: 0, has_schedule_c_income: false, schedule_c_attached: false,
    schedule_c_count: 0, schedule_c_net_cents: 0 };
  const { schedule_c_count: _c, schedule_c_net_cents: _n, ...base } = zero;
  const p = { ...payload, ...base, w2_workpapers: [], diagnostic_evidence: {
    ...report, snapshot: { ...report.snapshot, facts: zero }, w2_workpapers: [], schedule_c_workpapers: [] } };
  assert.equal(run(p).status, 'ADVISORY');
  assert.equal(data(p).diagnostic_evidence.schedule_c_net_sum_cents, 0);
  assert.equal(run({ ...p, w2_workpapers: undefined }).status, 'REVIEW_REQUIRED');
});
test('A31 does not interpret unsupported diagnostic profiles, forms or years as clear', () => {
  for (const p of [withReport({ rule_profile: { ...report.rule_profile, profile_version: 'unknown-v2' } }),
    withReport({ return_form: 'FORM_1120' })]) assert.equal(run(p).status, 'REVIEW_REQUIRED');
  const future = docs.map(d => ({ ...d, tax_year: 2026 }));
  assert.ok(data(withReport({ tax_year: 2026 }), future, 2026).blocking_codes.includes('DIAG_REPORT_UNSUPPORTED_CONTEXT'));
  assert.throws(() => run(withReport({ tax_year: 2024 })), /REPORT_SCOPE_MISMATCH/);
});
test('A31 rejects unavailable, foreign, nonverified, quarantined and ambiguous report pins', () => {
  for (const patch of [{ tenant_id: 'other' }, { client_id: 'other' }, { tax_case_id: 'other' },
    { tax_year: 2024 }, { document_status: 'RELEASED' }, { quarantine_status: 'PENDING' },
    { source_hash: 'bad' }, { document_record_id: '' }]) {
    const changed = docs.map((d, i) => i !== 1 ? d : { ...d, ...patch }) as AuthorizedDocumentEvidence[];
    assert.throws(() => run(payload, changed), /REPORT_SOURCE_UNAVAILABLE/);
  }
  assert.throws(() => run(payload, docs.filter((_, i) => i !== 1)), /REPORT_SOURCE_UNAVAILABLE/);
  assert.throws(() => run(payload, [...docs, { ...docs[1]!, document_version: 99 }]), /REPORT_SOURCE_UNAVAILABLE/);
});
test('A31 rejects stale version/hash and aliased or duplicated evidence', () => {
  for (const patch of [{ document_version: 99 }, { source_hash: 'fa'.repeat(32) }])
    assert.throws(() => run(withReport({ rule_profile: { ...report.rule_profile, ...patch } })), /REPORT_STALE_PIN/);
  assert.throws(() => run(withReport({ rule_profile: { ...ref(0), profile_version: 'A31_BASELINE_V1' } })), /REPORT_REUSED_EVIDENCE/);
  for (const patch of [{ document_record_id: docs[0]!.document_record_id }, { source_hash: docs[0]!.source_hash }]) {
    const updated = docs.map((d, i) => i === 1 ? { ...d, ...patch } : d);
    assert.throws(() => run(withReport({ rule_profile: { ...report.rule_profile, ...('source_hash' in patch ? patch : {}) } }), updated), /REPORT_REUSED_EVIDENCE/);
  }
});
test('A31 rejects malformed, extra-field and overflow reports', () => {
  for (const p of [withReport({ snapshot_ref: '' }), withReport({ rule_profile: { ...report.rule_profile, document_version: 0 } }),
    withReport({ w2_workpapers: Array(1) }), withReport({ w2_workpapers: [{ ...report.w2_workpapers[0], wages_cents: 0.5 }] }),
    withReport({ schedule_c_workpapers: [{ ...report.schedule_c_workpapers[0], total_expenses_cents: -1 }] }),
    withFacts({ schedule_c_net_cents: '0' }), withReport({ unknown: true }),
    { ...payload, diagnostic_evidence: null },
    withReport({ schedule_c_workpapers: [{ ...report.schedule_c_workpapers[0], gross_income_cents: Number.MAX_SAFE_INTEGER },
      { ...report.schedule_c_workpapers[0], ...ref(4), gross_income_cents: Number.MAX_SAFE_INTEGER }] })]) {
    assert.throws(() => run(p), /DIAG_INVALID_VERSIONED_REPORT/);
  }
});
test('A31 staff input fields match the dispatcher contract without offering approval', () => {
  const spec = getWorkforceAgentSpec('A31');
  assert.deepEqual(AGENT_INPUT_FIELDS.A31, spec.authorized_inputs.filter(k => k !== 'scope'));
  assert.ok(AGENT_INPUT_FIELDS.A31?.includes('diagnostic_evidence'));
  assert.ok(!spec.permitted_decisions.includes('APPROVE_PROPOSAL'));
});
function harness() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A31'));
  let current = docs;
  h.env.loadEvidence = async (tenant, _scope, ids) => current.filter(d => d.tenant_id === tenant && ids.includes(d.source_id));
  return { ...h, changePin: () => { current = current.map((d, i) => i === 1 ?
    { ...d, document_version: d.document_version + 1, source_hash: 'af'.repeat(32) } : d); } };
}
const ids = docs.slice(0, 4).map(d => d.source_id);
const decide = (a: WorkforceAdvisoryOutput, decision: 'ACKNOWLEDGE' | 'APPROVE_PROPOSAL' = 'ACKNOWLEDGE') => ({
  request_id: 'a31-review', scope: a.scope, advisory_id: a.advisory_id, expected_evidence_fingerprint: a.evidence_fingerprint,
  decision, rationale: 'Independent review of synthetic diagnostic metadata only.',
});
test('A31 dispatcher persists versioned evidence, denies other tenants and replays the same advisory', async () => {
  const h = harness(), input = h.input({ payload, evidence_source_ids: ids, idempotency_key: 'a31-replay' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  const a = await h.dispatcher.executeAgent('executor', input);
  assert.equal(a.status, 'ADVISORY');
  assert.equal(a.authoritative_mutation, false);
  assert.equal(a.external_submission_allowed, false);
  assert.equal(a.evidence_pins.length, 4);
  assert.equal(a.structured_data.reported_links_match, true);
  const stored = JSON.parse(JSON.stringify(a.structured_data.diagnostic_evidence));
  assert.equal(stored.rule_profile.source_hash, docs[1]!.source_hash);
  assert.equal(stored.schedule_c_workpapers[0].calculated_net_cents, -2000);
  assert.deepEqual(a.structured_data, (await h.store.getAdvisory(SCOPE.tenant_id, a.advisory_id))!.structured_data);
  assert.equal((await h.dispatcher.executeAgent('executor', input)).advisory_id, a.advisory_id);
  assert.equal(h.store.advisories.size, 1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decide(a, 'APPROVE_PROPOSAL')), /DECISION_NOT_PERMITTED/);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decide(a)), /SELF_REVIEW_DENIED/);
  const decision = await h.dispatcher.recordHumanDecision('reviewer', decide(a));
  assert.deepEqual(decision.bound_evidence_versions, a.evidence_pins);
  assert.equal(decision.authoritative_mutation, false);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decide(a)), /CONCURRENT_DECISION_CONFLICT/);
});
test('A31 failed evidence execution is not replayed as success; stale evidence prevents review', async () => {
  const h = harness();
  const bad = h.input({ payload, evidence_source_ids: ids.filter(id => id !== DOC_2), idempotency_key: 'a31-report-bad' });
  await assert.rejects(h.dispatcher.executeAgent('executor', bad), /REPORT_SOURCE_UNAVAILABLE/);
  await assert.rejects(h.dispatcher.executeAgent('executor', bad), /PREVIOUS_ATTEMPT_FAILED/);
  const a = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: ids, idempotency_key: 'a31-report-fixed' }));
  h.changePin();
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decide(a)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
});
