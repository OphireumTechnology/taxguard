import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA29ReturnPreparation as prepare } from '../server/ai/workforce/batches/batch3TaxPreparation';

const base = { form_id: 'Base', mapping_source_id: 'b', depends_on: ['Detail'] };
const detail = { form_id: 'Detail', mapping_source_id: 'd' };
function run(extra: Record<string, unknown> = {}, status = 'ACTIVE') {
  return prepare({ caseRecord: { status }, evidence: ['b', 'd', 'unused'].map(source_id => ({ source_id })) } as unknown as Parameters<typeof prepare>[0], {
    verified_facts_complete: true, approved_calculation_run: true, form_mapping_complete: true,
    open_blocking_exceptions: 0, selected_forms: [base, detail], ...extra,
  });
}
test('orders dependent forms and limits citations to mapping evidence', () => {
  const result = run();
  assert.equal(result.status, 'EVIDENCE_REQUIRED');
  assert.equal(result.structured_data.assembly_readiness, 'BLOCKED');
  assert.deepEqual(result.findings[0]?.evidence_source_ids, ['b', 'd']);
  assert.deepEqual((result.structured_data.checklist as { form_id: string }[]).map(row => row.form_id), ['DETAIL', 'BASE']);
  assert.equal(result.structured_data.filing_authorized, false);
});
test('propagates missing dependencies through the checklist', () => {
  const result = run({ selected_forms: [base, { ...detail, depends_on: ['Absent'] }] });
  assert.deepEqual(result.structured_data.missing_forms, ['ABSENT']);
  assert.equal(result.status, 'EVIDENCE_REQUIRED');
  assert.deepEqual((result.structured_data.checklist as { blocked_by: string[] }[])[1]?.blocked_by, ['DETAIL']);
});
test('blocks incomplete inputs and unavailable cases', () => {
  for (const extra of [{ selected_forms: [] }, { selected_forms: [{ form_id: 'Base' }] },
    { open_blocking_exceptions: undefined }, { open_blocking_exceptions: 1 }, { approved_calculation_run: false }])
    assert.equal(run(extra).status, 'EVIDENCE_REQUIRED');
  for (const status of ['ON_HOLD', 'CLOSED', 'FILED']) assert.equal(run({}, status).status, 'EVIDENCE_REQUIRED');
});
test('rejects cycles, duplicates, unrelated sources and malformed flags or counts', () => {
  for (const selected_forms of [[base, { ...detail, depends_on: ['Base'] }], [base, { form_id: 'base' }],
    [{ ...detail, mapping_source_id: 'foreign' }]]) assert.throws(() => run({ selected_forms }));
  assert.throws(() => run({ verified_facts_complete: 'true' }));
  for (const value of [-1, '0', null, 0.2]) assert.throws(() => run({ open_blocking_exceptions: value }));
});

test('A29 blocks omitted standalone requirements even with complete selected mappings', () => {
  const result = run({ required_forms: ['BASE', 'Schedule  A', 'schedule a'] });
  assert.equal(result.status, 'EVIDENCE_REQUIRED');
  assert.deepEqual(result.structured_data.omitted_required_forms, ['SCHEDULE A']);
  assert.deepEqual(result.structured_data.missing_forms, ['SCHEDULE A']);
  assert.equal(run({ required_forms: ['base'] }).status, 'EVIDENCE_REQUIRED');
  for (const required_forms of [[], 'Base', [null], Array(101).fill('A')])
    assert.throws(() => run({ required_forms }), /RETURN_INVALID/);
});
test('A29 traces shared missing and unmapped dependencies back to their roots', () => {
  const result = run({ selected_forms: [
    { ...base, depends_on: ['Detail', 'Other'] },
    { form_id: 'Detail', depends_on: ['Absent'] },
    { form_id: 'Other', mapping_source_id: 'd', depends_on: ['Absent'] },
  ] });
  const list = JSON.parse(JSON.stringify(result.structured_data.checklist));
  assert.deepEqual(list[2].root_blockers, ['ABSENT', 'DETAIL']);
  assert.deepEqual(result.structured_data.unmapped_forms, ['DETAIL']);
  assert.equal(result.structured_data.required_forms_checked, false);
});
