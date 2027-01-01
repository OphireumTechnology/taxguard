import { test } from 'vitest';
import assert from 'node:assert/strict';
import { createPerAgentHarness, DOC_1, DOC_2 } from './helpers/workforcePerAgentHarness';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import type { Json } from '../ai/types';
import { a14JournalApprovalBlockers, runA14JournalEntry } from '../server/ai/workforce/batches/batch2Accounting';

const run = (lines: unknown[]) => runA14JournalEntry(
  { scope: {}, evidence: [{ source_id: 'doc', document_version: 1, document_record_id: 'r', source_hash: 'h' }] } as unknown as Parameters<typeof runA14JournalEntry>[0],
  { lines, posting_authorized: true },
);
const debit = { account_code: '101', debit_cents: 1, credit_cents: 0 };
const credit = { account_code: '202', debit_cents: 0, credit_cents: 1 };
test('A14 rejects rounded totals even when both sides appear equal', () => {
  const max = Number.MAX_SAFE_INTEGER;
  assert.throws(() => run([{ ...debit, debit_cents: max }, debit, debit,
    { ...credit, credit_cents: max }, credit]), /ACCOUNTING_INVALID_CENT_AMOUNTS/);
});
test('A14 rejects references outside authorized evidence', () => {
  for (const source_id of ['other', null, ['doc'], 1, ' ']) {
    assert.throws(() => run([{ ...debit, source_id }, credit]), /INVALID_EVIDENCE|INVALID_LINE/);
  }
});
test('A14 identifies unsupported lines and never grants posting authority', () => {
  const result = run([{ ...debit, source_id: 'doc' }, credit]);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.unsupported_line_numbers, [2]);
  assert.deepEqual(result.structured_data.lines, [
    { ...debit, memo: '', source_id: 'doc', document_version: 1, document_record_id: 'r', source_hash: 'h' },
    { ...credit, memo: '' },
  ]);
  assert.equal(result.structured_data.posting_allowed, false);
  assert.equal(result.structured_data.posted_to_ledger, false);
});

test('A14 flags fully supported offsetting entries even across several accounts', () => {
  const result = run([debit, credit, { ...credit, account_code: '101' }, { ...debit, account_code: '202' }]
    .map(line => ({ ...line, source_id: 'doc' })));
  assert.equal(result.findings[0]?.code, 'JOURNAL_NO_NET_CHANGE');
  assert.equal(result.structured_data.no_net_change, true);
  assert.equal(result.structured_data.posting_allowed, false);
});

test('A14 aggregates signed account effects and cites only referenced sources', () => {
  const result = run([debit, debit, { ...credit, credit_cents: 2 }]);
  assert.deepEqual(result.structured_data.account_effects, [
    { account_code: '101', net_debit_cents: 2 }, { account_code: '202', net_debit_cents: -2 },
  ]);
  assert.deepEqual(result.findings[0]?.evidence_source_ids, []);
});

const supported = [debit, credit].map(l => ({ ...l, source_id: DOC_1 }));
const offsetting = [
  ...supported, { ...credit, account_code: '101', source_id: DOC_1 },
  { ...debit, account_code: '202', source_id: DOC_1 },
];
const review = (a: WorkforceAdvisoryOutput, decision: 'APPROVE_PROPOSAL' | 'RETURN_FOR_CORRECTION' | 'REJECT_PROPOSAL' = 'APPROVE_PROPOSAL') => ({
  request_id: 'a14-review', advisory_id: a.advisory_id, scope: a.scope,
  expected_evidence_fingerprint: a.evidence_fingerprint, decision,
  rationale: 'Independent synthetic accountant review of the journal proposal.',
});

test('A14 explicitly reports both missing evidence and offsetting account effects', () => {
  const result = run([debit, { ...credit, account_code: '101' }]);
  assert.deepEqual(result.structured_data.approval_blockers, [
    'JOURNAL_LINE_SUPPORT_REQUIRED', 'JOURNAL_NO_NET_CHANGE',
  ]);
  assert.deepEqual(result.findings.map(f => f.code), [
    'JOURNAL_LINE_SUPPORT_REQUIRED', 'JOURNAL_NO_NET_CHANGE',
  ]);
  assert.equal(result.structured_data.account_catalog_verified, false);
  assert.equal(result.structured_data.posting_allowed, false);
});

test('A14 refuses a stored line that names another record, version or checksum than its evidence', () => {
  const pin = { source_id: 'doc', document_record_id: 'r', document_version: 1, source_hash: 'h' };
  const data = run([{ ...debit, source_id: 'doc' }, { ...credit, source_id: 'doc' }]).structured_data;
  assert.deepEqual(a14JournalApprovalBlockers(data, [pin]), []);
  for (const changed of [{ document_record_id: 'other' }, { document_record_id: undefined }, { document_version: 2 }, { source_hash: 'x' }]) {
    const lines = (data.lines as Record<string, unknown>[]).map((line, n) => (n ? line : { ...line, ...changed }));
    assert.deepEqual(a14JournalApprovalBlockers({ ...data, lines }, [pin]), ['JOURNAL_INVALID_STORED_PROPOSAL'], JSON.stringify(changed));
  }
});

test('A14 dispatcher keeps incomplete or zero-effect drafts correctable, never approvable', async () => {
  for (const lines of [[debit, credit], offsetting]) {
    const h = createPerAgentHarness(getWorkforceAgentSpec('A14'));
    const adv = await h.dispatcher.executeAgent('executor', h.input({
      payload: { lines }, evidence_source_ids: [DOC_1],
    }));
    assert.equal(adv.human_review_required, true);
    assert.deepEqual(adv.permitted_decisions, ['REJECT_PROPOSAL', 'RETURN_FOR_CORRECTION']);
    assert.deepEqual(await h.store.getAdvisory(adv.scope.tenant_id, adv.advisory_id), adv);
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /ADVISORY_DECISION_NOT_PERMITTED/);
    assert.equal(h.store.decisions.size, 0);
    const decision = await h.dispatcher.recordHumanDecision('reviewer', review(adv, 'RETURN_FOR_CORRECTION'));
    assert.equal(decision.authoritative_mutation, false);
    assert.equal(h.store.decisions.size, 1);
  }
});

test('A14 rechecks old permissive advisories and refuses selected-but-uncited evidence', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A14'));
  const adv = await h.dispatcher.executeAgent('executor', h.input({
    payload: { lines: [supported[0], credit] }, evidence_source_ids: [DOC_1, DOC_2],
  }));
  const legacy = { ...adv, permitted_decisions: getWorkforceAgentSpec('A14').permitted_decisions,
    structured_data: { ...adv.structured_data, approval_blockers: [] } };
  h.store.advisories.set(adv.advisory_id, legacy);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(legacy)), /JOURNAL_ENTRY_APPROVAL_BLOCKED/);
  assert.equal(h.store.decisions.size, 0);
  const rejected = await h.dispatcher.recordHumanDecision('reviewer', review(legacy, 'REJECT_PROPOSAL'));
  assert.equal(rejected.authoritative_mutation, false);
});

test('A14 refuses approval of malformed persisted journal totals or evidence independently of its flags', async () => {
  const badData: ReadonlyArray<Record<string, Json>> = [
    { total_debits_cents: 2 },
    { unsupported_line_numbers: [1] },
    { no_net_change: true },
    { account_effects: [{ account_code: '101', net_debit_cents: 99 }] },
    { lines: [supported[0], { ...supported[1], credit_cents: 2 }] },
    { lines: [supported[0], { ...supported[1], source_id: DOC_2 }] },
    { posted_to_ledger: true },
    { account_catalog_verified: true },
  ];
  for (const patch of badData) {
    const h = createPerAgentHarness(getWorkforceAgentSpec('A14'));
    const adv = await h.dispatcher.executeAgent('executor', h.input({
      payload: { lines: supported }, evidence_source_ids: [DOC_1],
    }));
    const tampered = { ...adv, structured_data: { ...adv.structured_data, ...patch, approval_blockers: [] } };
    h.store.advisories.set(adv.advisory_id, tampered);
    await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(tampered)), /JOURNAL_ENTRY_APPROVAL_BLOCKED/);
    assert.equal(h.store.decisions.size, 0);
  }
});

test('A14 only accepts an independently reviewed current-pin proposal; approval is non-posting', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A14'));
  const input = h.input({ payload: { lines: supported }, evidence_source_ids: [DOC_1],
    idempotency_key: 'a14-journal-provenance' });
  await assert.rejects(h.dispatcher.executeAgent('other_tenant', input), /CROSS_TENANT_DENIED/);
  await assert.rejects(h.dispatcher.executeAgent('unassigned', input), /STAFF_ASSIGNMENT_REQUIRED/);
  const adv = await h.dispatcher.executeAgent('executor', input);
  assert.deepEqual(adv.structured_data.approval_blockers, []);
  assert.equal(adv.structured_data.account_catalog_verified, false);
  assert.ok(adv.permitted_decisions.includes('APPROVE_PROPOSAL'));
  assert.equal((await h.dispatcher.executeAgent('executor', input)).advisory_id, adv.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor', review(adv)), /SELF_REVIEW_DENIED/);
  h.reviseEvidence(DOC_1);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(adv)), /STALE_EVIDENCE_CONFLICT/);
  assert.equal(h.store.decisions.size, 0);
  const fresh = await h.dispatcher.executeAgent('executor', { ...input, idempotency_key: 'a14-journal-refreshed' });
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(fresh));
  assert.equal(decision.authoritative_mutation, false);
  assert.deepEqual(decision.bound_evidence_versions, fresh.evidence_pins);
  assert.equal(fresh.structured_data.posted_to_ledger, false);
  assert.equal(fresh.structured_data.posting_allowed, false);
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer', review(fresh)), /CONCURRENT_DECISION_CONFLICT/);
});

test('A14 standard per-agent harness has valid line references and preserves request fingerprint binding', async () => {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A14'));
  const input = h.input({ idempotency_key: 'a14-default-fixture' });
  const adv = await h.dispatcher.executeAgent('executor', input);
  assert.deepEqual(adv.evidence_pins.map(pin => pin.source_id).sort(), [DOC_1, DOC_2].sort());
  assert.deepEqual(adv.structured_data.approval_blockers, []);
  await assert.rejects(h.dispatcher.executeAgent('executor', { ...input, evidence_source_ids: [DOC_1] }),
    /IDEMPOTENCY_KEY_REUSED/);
  const decision = await h.dispatcher.recordHumanDecision('reviewer', review(adv));
  assert.equal(decision.authoritative_mutation, false);
});
