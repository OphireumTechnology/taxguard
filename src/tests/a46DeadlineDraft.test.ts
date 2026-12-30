import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA46Deadline as review } from '../server/ai/workforce/batches/batch5PracticeOperations';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const ctx = { scope, caseRecord: scope, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'ea' }, evidence: [] };
const calendar = { tax_year: 2025, entity_type: '1065', jurisdiction: 'US', source_id: 'cal-1',
  filing_date: '2026-03-16', payment_date: '2026-03-01', extension_date: '2026-09-15' };
const payload = { entity_type: '1065', as_of_date: '2026-03-02', calendar };
const dispatch = (input: unknown) => dispatchSpecializedAgent({ agentId: 'A46', taxYear: 2025, payload: input } as any);

test('payment stays overdue and filing remains visible at fourteen days', () => {
  const result = review(ctx as any, payload);
  const data = dispatch(payload).structuredResult;
  assert.deepEqual(data.alerts, result.structured_data.alerts);
  assert.deepEqual((data.alerts as any[]).map(a => a.state), ['OVERDUE', 'DUE_SOON']);
  assert.equal(data.extension_applied, false);
  assert.equal(data.calendar_verified, false);
  assert.equal(result.status, 'REVIEW_REQUIRED');
});
test('aliases agree and today is distinct from overdue', () => {
  for (const entity_type of ['S_CORP', '1120S', 'PARTNERSHIP', '1065']) {
    const data = dispatch({ entity_type, as_of_date: '2026-03-15' }).structuredResult;
    assert.equal(data.estimated, true);
    assert.equal((data.alerts as any[])[0].state, 'DUE_TODAY');
  }
});
test('reject invalid dates, mismatched year and reversed extension', () => {
  for (const patch of [{ payment_date: '2026-02-29' }, { tax_year: 2024 }, { extension_date: '2026-01-01' }])
    assert.throws(() => dispatch({ ...payload, calendar: { ...calendar, ...patch } }));
  assert.throws(() => dispatch({ ...payload, as_of_date: 'invalid' }));
});
test('reject mismatched tenant and inactive staff', () => {
  assert.throws(() => review({ ...ctx, caseRecord: { ...scope, tenant_id: 'other' } } as any, payload));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, payload));
});

test('filed cases retain payment exposure without escalating a recorded filing', () => {
  const filed = { ...ctx, caseRecord: { ...scope, status: 'FILED' } };
  const data = review(filed as any, payload).structured_data;
  assert.deepEqual((data.alerts as any[]).map(a => a.state), ['OVERDUE', 'FILED']);
  assert.equal(data.escalation_triggered, true);
  assert.equal(review(filed as any, { ...payload, calendar: { ...calendar, payment_date: '2026-05-01' } })
    .structured_data.escalation_triggered, false);
});
test('versioned calendars require unique scoped evidence and active staff', () => {
  const row = { ...scope, source_id: calendar.source_id, document_status: 'VERIFIED', quarantine_status: 'CLEAN', document_version: 2 };
  const input = { ...payload, calendar_document_version: 2 };
  const result = review({ ...ctx, evidence: [row] } as any, input);
  assert.deepEqual(result.findings[0]?.evidence_source_ids, ['cal-1']);
  assert.equal(result.structured_data.calendar_verified, false);
  for (const evidence of [[], [row, row], [{ ...row, tenant_id: 'foreign' }], [{ ...row, document_version: 1 }]])
    assert.throws(() => review({ ...ctx, evidence } as any, input), { code: 'DEADLINE_SOURCE_UNAVAILABLE' });
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, session_revoked: true } } as any, payload));
});
