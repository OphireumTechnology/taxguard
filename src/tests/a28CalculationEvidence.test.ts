import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { AGENT_INPUT_FIELDS } from '../ai/agentInputFields';
import { createPerAgentHarness, DOC_1, DOC_2, SCOPE } from './helpers/workforcePerAgentHarness';
import type { AuthorizedDocumentEvidence } from '../server/ai/workforce/contracts';

const DOC_3 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const DOC_4 = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const spec = getWorkforceAgentSpec('A28');
function create(patch: Partial<AuthorizedDocumentEvidence> = {}) {
  const h = createPerAgentHarness(spec);
  const load = h.env.loadEvidence;
  const extra: AuthorizedDocumentEvidence = { ...SCOPE, source_id: DOC_3,
    document_record_id: 'cccccccc-3333-4ccc-8ccc-cccccccccccc', document_version: 2,
    source_hash: '4'.repeat(64), document_status: 'VERIFIED', quarantine_status: 'CLEAN', ...patch };
  h.env.loadEvidence = async (tenant, scope, ids) => [
    ...await load(tenant, scope, ids),
    ...(extra.tenant_id === tenant && ids.includes(extra.source_id) ? [extra] : []),
  ];
  return h;
}
const output = { snapshot_source_id: DOC_1, engine_version: 'engine-v1', rule_set_id: 'rule-v1',
  snapshot_ref: 'input-v5', tax_year: 2025, computed_total_tax_cents: 100, total_payments_and_credits_cents: 120,
  balance_due_cents: 0, refund_cents: 20 };
function payload() {
  return {
    snapshot_source_id: DOC_1, engine_version: 'engine-v1', rule_set_id: 'rule-v1',
    computed_total_tax_cents: 100, total_payments_and_credits_cents: 120,
    reported_balance_due_cents: 0, reported_refund_cents: 20,
    tax_components_cents: [70, 30], payment_components_cents: [100, 20],
    comparison_output: { ...output, source_id: DOC_3, calculation_ref: 'calc-replay-v1' },
    calculation_evidence: {
      tax_year: 2025, snapshot_ref: 'input-v5',
      primary_output: { ...output, source_id: DOC_2, calculation_ref: 'calc-primary-v1' },
      tax_component_evidence: [
        { component_index: 0, component_id: 'tax-base', source_id: DOC_1, amount_cents: 70 },
        { component_index: 1, component_id: 'tax-other', source_id: DOC_2, amount_cents: 30 },
      ],
      payment_component_evidence: [
        { component_index: 0, component_id: 'withholding', source_id: DOC_1, amount_cents: 100 },
        { component_index: 1, component_id: 'credit', source_id: DOC_1, amount_cents: 20 },
      ],
    },
  };
}
type Harness = ReturnType<typeof create>;
const execute = (h: Harness, p: Record<string, unknown> = payload()) =>
  h.dispatcher.executeAgent('executor', h.input({ evidence_source_ids: [DOC_1, DOC_2, DOC_3], payload: p }));
type Advisory = Awaited<ReturnType<typeof execute>>;
const decision = (a: Advisory) => ({ request_id: 'a28-independent-review', scope: SCOPE,
  advisory_id: a.advisory_id, expected_evidence_fingerprint: a.evidence_fingerprint,
  decision: 'ACKNOWLEDGE' as const, rationale: 'Acknowledgment of reported comparison, not approval.' });

test('A28 records complete evidence-linked comparison and exact source versions without claiming engine replay', async () => {
  const h = create();
  const a = await execute(h);
  assert.equal(a.status, 'ADVISORY');
  assert.equal(a.structured_data.verification_status, 'REPORTED_EVIDENCE_MATCH');
  assert.equal(a.structured_data.evidence_linked_comparison_match, true);
  assert.equal(a.structured_data.components_and_balances_match, true);
  assert.deepEqual(a.structured_data.missing_evidence, []);
  assert.deepEqual(a.structured_data.discrepancies, []);
  assert.deepEqual(a.structured_data.linked_evidence_pins, a.evidence_pins);
  assert.deepEqual(a.findings[0].evidence_source_ids, [DOC_1, DOC_2, DOC_3]);
  assert.match(a.summary, /Reported tax 100, payments\/credits 120, expected due 0, expected refund 20 cents/);
  assert.equal(a.structured_data.engine_replayed, false);
  assert.equal(a.structured_data.snapshot_approval_verified, false);
  assert.equal(a.structured_data.rule_set_approved, false);
  assert.equal(a.structured_data.filing_authorized, false);
  assert.equal(a.structured_data.return_use, 'BLOCKED');
  assert.equal(a.authoritative_mutation, false);
  assert.equal(a.external_submission_allowed, false);
  assert.deepEqual(a.permitted_decisions, ['ACKNOWLEDGE', 'RETURN_FOR_CORRECTION', 'ESCALATE']);
  assert.deepEqual(h.store.advisories.get(a.advisory_id), a);
  assert.deepEqual(spec.authorized_inputs.filter(k => k !== 'scope'), AGENT_INPUT_FIELDS.A28);
  assert.ok(AGENT_INPUT_FIELDS.A28?.includes('calculation_evidence'));
});
test('A28 legacy arithmetic match is not evidence-linked and remains review required', async () => {
  const { calculation_evidence: _links, comparison_output: _comparison, ...legacy } = payload();
  const a = await execute(create(), legacy);
  assert.equal(a.structured_data.components_and_balances_match, true);
  assert.equal(a.structured_data.evidence_linked_comparison_match, false);
  assert.equal(a.structured_data.verification_status, 'ARITHMETIC_ONLY');
  assert.equal(a.status, 'REVIEW_REQUIRED');
  assert.ok((a.structured_data.missing_evidence as string[]).includes('primary_output'));
  assert.ok((a.structured_data.missing_evidence as string[]).includes('comparison_output'));
});
test('A28 detects offsetting component-level evidence mismatches despite equal totals', async () => {
  const p = payload();
  p.calculation_evidence.tax_component_evidence[0].amount_cents = 71;
  p.calculation_evidence.tax_component_evidence[1].amount_cents = 29;
  const a = await execute(create(), p);
  assert.equal(a.findings[0].severity, 'CRITICAL');
  assert.equal(a.structured_data.tax_component_sum_cents, 100);
  assert.deepEqual(a.structured_data.discrepancies, [
    'tax_component_evidence[0].amount_cents', 'tax_component_evidence[1].amount_cents',
  ]);
  assert.equal(a.structured_data.evidence_linked_comparison_match, false);
});
test('A28 flags primary and compared tax/payment shifts even when net refund is identical', async () => {
  const p = payload();
  p.calculation_evidence.primary_output.computed_total_tax_cents = 101;
  p.calculation_evidence.primary_output.total_payments_and_credits_cents = 121;
  p.comparison_output.computed_total_tax_cents = 99;
  p.comparison_output.total_payments_and_credits_cents = 119;
  const a = await execute(create(), p);
  assert.deepEqual(a.structured_data.discrepancies, [
    'primary_output.computed_total_tax_cents', 'primary_output.total_payments_and_credits_cents',
    'comparison_output.computed_total_tax_cents', 'comparison_output.total_payments_and_credits_cents',
  ]);
  assert.equal(a.structured_data.verification_status, 'MISMATCH');
});
test('A28 missing zero evidence, missing comparison and unversioned comparison cannot pass', async () => {
  const p = payload();
  p.payment_components_cents = [120, 0];
  p.calculation_evidence.payment_component_evidence = [{ component_index: 0, component_id: 'withholding', source_id: DOC_1, amount_cents: 120 }];
  const incomplete = await execute(create(), p);
  assert.deepEqual(incomplete.structured_data.missing_evidence, ['payment_component_evidence']);
  assert.equal(incomplete.status, 'REVIEW_REQUIRED');
  p.calculation_evidence.payment_component_evidence.push({ component_index: 1, component_id: 'credit', source_id: DOC_1, amount_cents: 0 });
  assert.equal((await execute(create(), p)).structured_data.evidence_linked_comparison_match, true);
  const { comparison_output: _compare, ...noCompare } = p;
  assert.ok(((await execute(create(), noCompare)).structured_data.missing_evidence as string[]).includes('comparison_output'));
  const { calculation_ref: _ref, ...unversioned } = p.comparison_output;
  assert.ok(((await execute(create(), { ...p, comparison_output: unversioned })).structured_data.missing_evidence as string[]).includes('comparison_output.calculation_ref'));
});
test('A28 rejects wrong year, conflicting snapshot, rule, or run references', async () => {
  for (const [mutate, code] of [
    [(p: ReturnType<typeof payload>) => { p.calculation_evidence.tax_year = 2024; }, 'CALC_EVIDENCE_YEAR_MISMATCH'],
    [(p: ReturnType<typeof payload>) => { p.calculation_evidence.primary_output.tax_year = 2024; }, 'CALC_EVIDENCE_YEAR_MISMATCH'],
    [(p: ReturnType<typeof payload>) => { p.comparison_output.tax_year = 2024; }, 'CALC_EVIDENCE_YEAR_MISMATCH'],
    [(p: ReturnType<typeof payload>) => { p.comparison_output.snapshot_ref = 'input-v4'; }, 'CALC_COMPARISON_CONTEXT_MISMATCH'],
    [(p: ReturnType<typeof payload>) => { p.calculation_evidence.primary_output.rule_set_id = 'rule-v2'; }, 'CALC_COMPARISON_CONTEXT_MISMATCH'],
    [(p: ReturnType<typeof payload>) => { p.comparison_output.calculation_ref = 'CALC-PRIMARY-V1'; }, 'CALC_DUPLICATE_CALCULATION_REFERENCE'],
  ] as const) {
    const p = payload(); mutate(p);
    const h = create();
    await assert.rejects(execute(h, p), { code, status: 400 });
    assert.equal(h.store.advisories.size, 0);
  }
});
test('A28 rejects same-source output or identical-byte reports and component source outside selection', async () => {
  const p = payload();
  p.comparison_output.source_id = DOC_2;
  await assert.rejects(execute(create(), p), { code: 'CALC_EVIDENCE_NOT_DISTINCT' });
  await assert.rejects(execute(create({ source_hash: '2'.repeat(64) })), { code: 'CALC_EVIDENCE_NOT_DISTINCT' });
  const invalid = payload();
  invalid.calculation_evidence.tax_component_evidence[0].source_id = DOC_4;
  await assert.rejects(execute(create(), invalid), { code: 'CALC_COMPONENT_OUT_OF_SCOPE', status: 403 });
  invalid.calculation_evidence.tax_component_evidence[0].source_id = DOC_1;
  invalid.calculation_evidence.primary_output.source_id = DOC_4;
  await assert.rejects(execute(create(), invalid), { code: 'CALC_PRIMARY_OUT_OF_SCOPE', status: 403 });
});
test('A28 rejects out-of-range or duplicate indices/ids and invalid amounts', async () => {
  for (const mutate of [
    (p: ReturnType<typeof payload>) => { p.calculation_evidence.tax_component_evidence[1].component_index = 0; },
    (p: ReturnType<typeof payload>) => { p.calculation_evidence.tax_component_evidence[1].component_index = 2; },
    (p: ReturnType<typeof payload>) => { p.calculation_evidence.payment_component_evidence[0].component_id = 'TAX-BASE'; },
    (p: ReturnType<typeof payload>) => { p.calculation_evidence.tax_component_evidence[1].amount_cents = 0.5; },
  ]) {
    const p = payload(); mutate(p);
    await assert.rejects(execute(create(), p), /CALC_/);
  }
});
test('A28 preserves tenant and role gates, no proposed approval, and audit acknowledgement', async () => {
  const h = create();
  const input = h.input({ evidence_source_ids: [DOC_1, DOC_2, DOC_3], payload: payload() });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), { status: 403 });
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), { status: 403 });
  const a = await execute(h);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', decision(a)), { status: 403 });
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', { ...decision(a), decision: 'APPROVE_PROPOSAL' }), { status: 400 });
  const d = await h.dispatcher.recordHumanDecision('reviewer', decision(a));
  assert.equal(d.decision, 'ACKNOWLEDGE');
  assert.equal(d.authoritative_mutation, false);
  assert.deepEqual(d.bound_evidence_versions, a.evidence_pins);
  assert.equal(h.store.decisions.size, 1);
});
test('A28 changed evidence invalidates review and repeated idempotency key does not duplicate advisory', async () => {
  const h = create();
  const input = h.input({ idempotency_key: 'a28-valid-comparison', evidence_source_ids: [DOC_1, DOC_2, DOC_3], payload: payload() });
  const a = await h.dispatcher.executeAgent('executor', input);
  assert.equal((await h.dispatcher.executeAgent('executor', input)).advisory_id, a.advisory_id);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', decision(a)), { status: 409 });
  await assert.rejects(h.dispatcher.executeAgent('executor', input), { status: 409 });
  assert.equal(h.store.advisories.size, 1);
});
test('A28 failed claim is audited, corrected execution requires fresh key', async () => {
  const h = create();
  const p = payload();
  p.comparison_output.tax_year = 2024;
  const invalid = h.input({ idempotency_key: 'a28-invalid-attempt', evidence_source_ids: [DOC_1, DOC_2, DOC_3], payload: p });
  await assert.rejects(h.dispatcher.executeAgent('executor', invalid), { code: 'CALC_EVIDENCE_YEAR_MISMATCH' });
  assert.equal([...h.store.jobs.values()][0]?.status, 'FAILED');
  await assert.rejects(h.dispatcher.executeAgent('executor', invalid), { code: 'WORKFORCE_PREVIOUS_ATTEMPT_FAILED' });
  const corrected = h.input({ idempotency_key: 'a28-corrected-attempt', evidence_source_ids: [DOC_1, DOC_2, DOC_3], payload: payload() });
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).structured_data.verification_status, 'REPORTED_EVIDENCE_MATCH');
  assert.equal(h.store.advisories.size, 1);
});

test('A28 refuses wrong-case or quarantined documents and never accepts caller-supplied approval flags', async () => {
  for (const [patch, code] of [
    [{ client_id: 'another-client' }, 'WORKFORCE_EVIDENCE_SCOPE_MISMATCH'],
    [{ tax_year: 2024 }, 'WORKFORCE_EVIDENCE_SCOPE_MISMATCH'],
    [{ quarantine_status: 'QUARANTINED' }, 'WORKFORCE_EVIDENCE_QUARANTINED'],
  ] as const) {
    const h = create(patch);
    await assert.rejects(execute(h), { code, status: 403 });
    assert.equal(h.store.advisories.size, 0);
  }
  const p = payload();
  const supplied = await execute(create(), { ...p, engine_replayed: true, filing_authorized: true });
  assert.equal(supplied.structured_data.engine_replayed, false);
  assert.equal(supplied.structured_data.filing_authorized, false);
  await assert.rejects(execute(create(), { ...p, calculation_evidence: {
    ...p.calculation_evidence, primary_output: { ...p.calculation_evidence.primary_output, snapshot_approved: true },
  } }), { code: 'CALC_INVALID_PRIMARY_OUTPUT' });
});
