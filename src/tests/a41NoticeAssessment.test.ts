import { test } from 'vitest';
import assert from 'node:assert/strict';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';
import { runA41TaxNotice as review } from '../server/ai/workforce/batches/batch4ReviewRelease';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2025 };
const actor = { uid: 'staff', tenant_id: 't', status: 'active', role: 'ea' };
const doc = { ...scope, source_id: 'notice', document_version: 2, document_status: 'RELEASED', quarantine_status: 'CLEAN' };
const payload = { notice_code: 'CP 3219-A', notice_date: '2026-01-01', printed_due_date: '2026-05-31', notice_source_id: 'notice' };
function run(extra = {}, changes = {}) {
  return review({ scope, actor, caseRecord: scope, evidence: [{ ...doc, ...changes }] } as unknown as Parameters<typeof review>[0],
    { ...payload, ...extra }).structured_data;
}
test('preserves supplied petition dates without asserting a statutory window', () => {
  assert.equal(run().printed_interval_days, 150);
  assert.equal(run().deadline_kind, 'TAX_COURT_PETITION');
  assert.equal(run().deadline_confirmed, false);
  assert.equal(run({ notice_code: 'CP2000B' }).deadline_kind, 'NOTICE_REPLY');
});
test('no fallback date for missing evidence, unknown rules or missing dates', () => {
  for (const patch of [{ notice_source_id: undefined }, { notice_code: 'CP9999' }, { printed_due_date: undefined }])
    assert.equal(run(patch).proposed_due_date, null);
});
test('rejects impossible dates, reversed intervals and unrelated evidence', () => {
  assert.throws(() => run({ notice_date: '2026-02-29' }));
  assert.throws(() => run({ printed_due_date: '2025-12-31' }));
  assert.throws(() => run({}, { tenant_id: 'other' }));
  assert.throws(() => run({}, { quarantine_status: 'PENDING' }));
});
test('dispatcher cannot invent notices or confirm a deadline', () => {
  const dispatch = (data: object) => dispatchSpecializedAgent({ agentId: 'A41', payload: data } as unknown as Parameters<typeof dispatchSpecializedAgent>[0]);
  assert.throws(() => dispatch({}));
  assert.equal(dispatch(payload).structuredResult.responseDeadlineIso, null);
  assert.equal(dispatch(payload).structuredResult.responseSent, false);
});

test('stale notice metadata suppresses the proposed date and interval until refreshed', () => {
  const stale = run({ notice_document_version: 1 });
  assert.equal(stale.next_action, 'REFRESH_NOTICE_METADATA');
  assert.equal(stale.proposed_due_date, null);
  assert.equal(stale.printed_interval_days, null);
  assert.equal(run({ notice_document_version: 2 }).next_action, 'CPA_EA_REVIEW');
  assert.equal(run({ notice_code: 'CP9999' }).next_action, 'CLASSIFY_NOTICE');
  assert.equal(run({ printed_due_date: undefined }).next_action, 'VERIFY_PRINTED_DATE');
  assert.equal(run({ notice_source_id: undefined }).next_action, 'OBTAIN_NOTICE');
  assert.throws(() => run({ notice_document_version: 0 }), { code: 'TAX_NOTICE_INVALID_INPUT' });
});
test('rejects revoked staff and ambiguous notices before proposing a deadline', () => {
  const invoke = (changes: object) => review({ scope, actor, caseRecord: scope, evidence: [doc], ...changes } as unknown as Parameters<typeof review>[0], payload);
  assert.throws(() => invoke({ actor: { ...actor, session_revoked: true } }), { code: 'NOTICE_SCOPE_DENIED' });
  for (const patch of [{ source_id: 'NOTICE' }, { tenant_id: 'other' }])
    assert.throws(() => invoke({ evidence: [doc, { ...doc, ...patch }] }), { code: 'NOTICE_SOURCE_UNAVAILABLE' });
});
