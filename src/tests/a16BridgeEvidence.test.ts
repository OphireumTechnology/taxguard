import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import type { Json } from '../ai/types';
import * as accounting from '../server/ai/workforce/batches/batch2Accounting';
const { a16BridgeApprovalBlockers, runA16BookToTax } = accounting;

const run = (fields: Record<string, unknown>) => runA16BookToTax(
  { evidence: [{ source_id: 'books' }] } as unknown as Parameters<typeof runA16BookToTax>[0],
  { book_net_income_cents: -100, ...fields },
);

test('A16 reconciles signed timing effects and retains per-input evidence', () => {
  const result = run({ business_meals_cents: 5, penalties_cents: 7, book_depreciation_cents: 20,
    tax_depreciation_cents: 50, adjustment_evidence: {
      book_net_income_cents: ['books'], book_depreciation_cents: ['books', 'books'],
    } });
  const data = JSON.parse(JSON.stringify(result.structured_data));
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(data.adjustment_bridge.map((x: { running_income_cents: number }) => x.running_income_cents),
    [-97, -90, -120]);
  assert.deepEqual(data.adjustment_bridge[2].inputs[0].evidence_source_ids, ['books']);
  assert.deepEqual(data.inputs_without_evidence, ['business_meals_cents', 'penalties_cents', 'tax_depreciation_cents']);
  assert.equal(data.advisory_taxable_income_cents, -120);
  assert.equal(data.authoritative_return_updated, false);
});
test('A16 rejects unknown sources, unknown fields and links to absent inputs', () => {
  for (const adjustment_evidence of [{ book_net_income_cents: ['other'] }, { fake: ['books'] },
    { penalties_cents: ['books'] }, null]) {
    assert.throws(() => run({ adjustment_evidence }), /INVALID_EVIDENCE/);
  }
});
test('A16 distinguishes omitted values from invalid cents and rejects unsafe running totals', () => {
  assert.equal(run({}).structured_data.advisory_taxable_income_cents, -100);
  for (const penalties_cents of [null, -1, 0.5, '1']) assert.throws(() => run({ penalties_cents }), /INVALID_ADJUSTMENT/);
  assert.throws(() => run({ book_net_income_cents: Number.MAX_SAFE_INTEGER, penalties_cents: 1,
    tax_depreciation_cents: 1 }), /INVALID_ADJUSTMENT/);
});

test('A16 distinguishes absent, matched and unexplained reported income', () => {
  assert.equal(run({}).structured_data.reported_minus_bridge_cents, null);
  assert.equal(run({ reported_taxable_income_cents: -100 }).structured_data.reported_minus_bridge_cents, 0);
  const result = run({ reported_taxable_income_cents: 0, penalties_cents: 10,
    adjustment_evidence: { reported_taxable_income_cents: ['books'] } });
  assert.equal(result.structured_data.reported_minus_bridge_cents, 90);
  assert.deepEqual(result.findings[0]?.evidence_source_ids, []);
  assert.deepEqual(result.findings[1]?.evidence_source_ids, ['books']);
  assert.equal(result.findings[1]?.severity, 'HIGH');
  assert.equal(result.structured_data.authoritative_return_updated, false);
});

test('A16 rejects invalid comparisons and sparse source references', () => {
  assert.throws(() => run({ reported_taxable_income_cents: '0' }), /INVALID_INCOME/);
  assert.throws(() => run({ reported_taxable_income_cents: Number.MAX_SAFE_INTEGER }), /INVALID_ADJUSTMENT/);
  assert.throws(() => run({ adjustment_evidence: { book_net_income_cents: Array(1) } }), /INVALID_EVIDENCE/);
});

test('A16 reports missing input evidence, unpaired depreciation and unresolved variance independently', () => {
  const result = run({ book_depreciation_cents: 20, reported_taxable_income_cents: 0,
    adjustment_evidence: { book_net_income_cents: ['books'], reported_taxable_income_cents: ['books'] } });
  assert.deepEqual(result.structured_data.approval_blockers, [
    'BOOK_TO_TAX_INPUT_EVIDENCE_REQUIRED', 'BOOK_TO_TAX_UNPAIRED_DEPRECIATION',
    'BOOK_TO_TAX_UNEXPLAINED_DIFFERENCE',
  ]);
  assert.deepEqual(result.findings.map(f => f.code), ['BOOK_TO_TAX_BRIDGE_PROPOSED',
    'BOOK_TO_TAX_UNEXPLAINED_DIFFERENCE', 'BOOK_TO_TAX_INPUT_EVIDENCE_REQUIRED',
    'BOOK_TO_TAX_UNPAIRED_DEPRECIATION']);
  assert.equal(result.structured_data.advisory_taxable_income_cents, -80);
  assert.equal(result.structured_data.authoritative_return_updated, false);
});

test('A16 treats explicit zero as an input requiring evidence but keeps absent adjustments optional', () => {
  const links = { book_net_income_cents: ['books'] };
  const absent = run({ adjustment_evidence: links });
  assert.deepEqual(absent.structured_data.approval_blockers, []);
  const zero = run({ book_depreciation_cents: 0, tax_depreciation_cents: 0,
    adjustment_evidence: { ...links, book_depreciation_cents: ['books'] } });
  assert.deepEqual(zero.structured_data.approval_blockers, ['BOOK_TO_TAX_INPUT_EVIDENCE_REQUIRED']);
  assert.deepEqual(zero.structured_data.inputs_without_evidence, ['tax_depreciation_cents']);
  const complete = run({ book_depreciation_cents: 0, tax_depreciation_cents: 0,
    adjustment_evidence: { ...links, book_depreciation_cents: ['books'], tax_depreciation_cents: ['books'] } });
  assert.deepEqual(complete.structured_data.approval_blockers, []);
  assert.deepEqual(a16BridgeApprovalBlockers(complete.structured_data, [{ source_id: 'books' }]), []);
});

const supported = {
  book_net_income_cents: -100, business_meals_cents: 0, book_depreciation_cents: 20,
  tax_depreciation_cents: 50, reported_taxable_income_cents: -130,
  adjustment_evidence: { book_net_income_cents: [DOC_1], business_meals_cents: [DOC_1],
    book_depreciation_cents: [DOC_1], tax_depreciation_cents: [DOC_1],
    reported_taxable_income_cents: [DOC_1] },
};
const review = (a: WorkforceAdvisoryOutput, decision: 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' | 'REJECT_PROPOSAL' = 'APPROVE_PROPOSAL') => ({
  request_id: 'a16-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic CPA review of the book-to-tax bridge workpaper.',
});

test('A16 dispatcher permits correction, not approval, for each distinct blocker', async () => {
  const spec = getWorkforceAgentSpec('A16');
  assert.ok(spec.authorized_inputs.includes('reported_taxable_income_cents'));
  const { tax_depreciation_cents: _tax, reported_taxable_income_cents: _reported, adjustment_evidence: refs, ...unpaired } = supported;
  const { tax_depreciation_cents: _taxRef, reported_taxable_income_cents: _reportedRef, ...unpairedRefs } = refs;
  const cases = [
    { payload: { ...supported, adjustment_evidence: {} }, blocker: 'BOOK_TO_TAX_INPUT_EVIDENCE_REQUIRED' },
    { payload: { ...unpaired, adjustment_evidence: unpairedRefs }, blocker: 'BOOK_TO_TAX_UNPAIRED_DEPRECIATION' },
    { payload: { ...supported, reported_taxable_income_cents: -129 }, blocker: 'BOOK_TO_TAX_UNEXPLAINED_DIFFERENCE' },
  ];
  for (const { payload, blocker } of cases) {
    const h = createPerAgentHarness(spec);
    const adv = await h.dispatcher.executeAgent('executor', h.input({ payload, evidence_source_ids: [DOC_1] }));
    assert.deepEqual(adv.structured_data.approval_blockers, [blocker]);
    assert.deepEqual(adv.permitted_decisions, ['REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
    assert.equal(adv.human_review_required, true);
    assert.equal(adv.authoritative_mutation, false);
    assert.deepEqual(await h.store.getAdvisory(adv.scope.tenant_id, adv.advisory_id), adv);
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /ADVISORY_DECISION_NOT_PERMITTED/);
    assert.equal(h.store.decisions.size, 0);
    const legacy = { ...adv, permitted_decisions: spec.permitted_decisions,
      structured_data: { ...adv.structured_data, approval_blockers: [], inputs_without_evidence: [] } };
    h.store.advisories.set(adv.advisory_id, legacy);
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(legacy)), /BOOK_TO_TAX_APPROVAL_BLOCKED/);
    assert.equal(h.store.decisions.size, 0);
    const decision = await h.dispatcher.recordHumanDecision('reviewer', review(legacy, 'RETURN_FOR_CORRECTION'));
    assert.equal(decision.authoritative_mutation, false);
    assert.equal(h.store.decisions.size, 1);
  }
});

test('A16 independently refuses inconsistent or unauthorized persisted output even when flags claim approval', async () => {
  const spec = getWorkforceAgentSpec('A16');
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload: supported, evidence_source_ids: [DOC_1] }));
  const bridge = adv.structured_data.adjustment_bridge as Array<{
    effect_cents: number; inputs: Array<{ evidence_source_ids: string[]; supplied: boolean; amount_cents: number }>;
  }>;
  const invalid: ReadonlyArray<Record<string, Json>> = [
    { advisory_taxable_income_cents: -129 },
    { permanent_meals_addback_cents: 1 },
    { reported_minus_bridge_cents: 1 },
    { authoritative_return_updated: true },
    { book_income_evidence_source_ids: [DOC_2] },
    { adjustment_bridge: [] },
    { adjustment_bridge: bridge.map((row, i) => i === 2 ? { ...row, effect_cents: 0 } : row) },
    { adjustment_bridge: bridge.map((row, i) => i === 0
      ? { ...row, inputs: row.inputs.map(input => ({ ...input, supplied: false, evidence_source_ids: [DOC_1] })) } : row) },
  ];
  for (const patch of invalid) {
    const legacy = { ...adv, permitted_decisions: spec.permitted_decisions,
      structured_data: { ...adv.structured_data, ...patch, approval_blockers: [] } };
    h.store.advisories.set(adv.advisory_id, legacy);
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(legacy)), /BOOK_TO_TAX_APPROVAL_BLOCKED/);
    assert.equal(h.store.decisions.size, 0);
  }
});

test('A16 scoped current evidence permits only independent nonmutating approval', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A16'));
  const input = h.input({ payload: supported, evidence_source_ids: [DOC_1], idempotency_key: 'a16-bridge-proof' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  await assert.rejects(h.dispatcher.executeAgent('executor', { ...input, payload: {
    ...supported, adjustment_evidence: { book_net_income_cents: [DOC_2] },
  } }), /INVALID_EVIDENCE/);
  // The failed attempt has its own key; retry corrected input with a fresh key.
  const corrected = { ...input, idempotency_key: 'a16-bridge-corrected' };
  const adv = await h.dispatcher.executeAgent('executor', corrected);
  assert.deepEqual(adv.structured_data.approval_blockers, []);
  assert.ok(adv.permitted_decisions.includes('APPROVE_PROPOSAL'));
  assert.equal(adv.structured_data.authoritative_return_updated, false);
  assert.equal((await h.dispatcher.executeAgent('executor', corrected)).advisory_id, adv.advisory_id);
  assert.equal(await h.store.getAdvisory('foreign-tenant', adv.advisory_id), null);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const fresh = await h.dispatcher.executeAgent('executor', { ...corrected, idempotency_key: 'a16-bridge-current' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(fresh));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, fresh.evidence_pins);
  assert.equal(h.store.decisions.size, 1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(fresh)), /CONCURRENT_DECISION_CONFLICT/);
});

test('A16 standard harness fixture remains valid with a single evidence selection', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A16'));
  const adv = await h.dispatcher.executeAgent('executor', h.input({ evidence_source_ids: [DOC_1] }));
  assert.deepEqual(adv.structured_data.approval_blockers, []);
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer', review(adv))).authoritative_mutation, false);
});

test('A16 approval binds the canonical reviewer role and original selected evidence pins', async () => {
  const spec = getWorkforceAgentSpec('A16');
  const h = createPerAgentHarness(spec);
  const adv = await h.dispatcher.executeAgent('executor', h.input({ payload: supported, evidence_source_ids: [DOC_1] }));
  const wrongRole = { ...adv, required_reviewer_role: 'REVIEWER' as const };
  h.store.advisories.set(adv.advisory_id, wrongRole);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(wrongRole)), /REVIEWER_ROLE_DENIED/);
  const additional = await h.dispatcher.executeAgent('executor', h.input({ payload: supported, evidence_source_ids: [DOC_1, DOC_2] }));
  const replaced = { ...adv, evidence_pins: additional.evidence_pins };
  h.store.advisories.set(adv.advisory_id, replaced);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(replaced)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  h.store.advisories.set(adv.advisory_id, JSON.parse(JSON.stringify(adv)));
  const approved = await h.dispatcher.recordHumanDecision('reviewer', review(adv));
  assert.equal(approved.authoritative_mutation, false);
});
