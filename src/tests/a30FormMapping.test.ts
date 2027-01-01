import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA30FormMapping as mapFacts } from '../server/ai/workforce/batches/batch3TaxPreparation';

function run(extra: Record<string, unknown> = {}, tax_year = 2025, overrides = {}) {
  const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year };
  const evidence = [{ ...scope, source_id: 'doc', document_status: 'VERIFIED', quarantine_status: 'CLEAN',
    document_version: 3, ...overrides }];
  return mapFacts({ scope, evidence } as unknown as Parameters<typeof mapFacts>[0], {
    fact_values: { deduction_cents: 0 }, previous_values: { deduction_cents: 100 },
    fact_source_ids: { deduction_cents: 'doc' }, ...extra,
  });
}

test('stages year-specific changes including zero with evidence version', () => {
  for (const year of [2024, 2025]) {
    const result = run({}, year);
    assert.equal(result.status, 'REVIEW_REQUIRED'); // legacy preview has no linked schema/approval report
    const data = result.structured_data;
    assert.deepEqual(data.mapped_lines, [{ fact_key: 'deduction_cents', form_line: year === 2024 ? 'Line 12' : 'Line 12e',
      value: 0, previous_value: 100, change: 'UPDATE', source_id: 'doc', document_version: 3 }]);
    assert.equal(data.return_mutated, false);
  }
});
test('unsupported schemas never inherit 1040 lines', () => {
  assert.deepEqual(run({ form_id: 'FORM_1120' }).structured_data.mapped_lines, []);
  assert.deepEqual(run({}, 2026).structured_data.mapped_lines, []);
});
test('incomplete and malformed amounts require review', () => {
  for (const extra of [{ fact_values: {} }, { fact_source_ids: {} }, { fact_values: { deduction_cents: '0' } },
    { fact_values: { deduction_cents: 0.5 } }]) assert.equal(run(extra).status, 'REVIEW_REQUIRED');
  assert.throws(() => run({ fact_values: [] }));
});
test('rejects evidence outside scope or unavailable for mapping', () => {
  for (const overrides of [{ tenant_id: 'x' }, { client_id: 'x' }, { tax_case_id: 'x' }, { tax_year: 2024 },
    { quarantine_status: 'PENDING' }, { document_status: 'SUPERSEDED' }, { document_version: 0 }])
    assert.throws(() => run({}, 2025, overrides));
});

test('A30 withholds stale facts while retaining independently pinned lines', () => {
  const result = run({ fact_values: { deduction_cents: 0, agi_cents: 250 },
    fact_source_ids: { deduction_cents: 'doc', agi_cents: 'doc' },
    fact_source_versions: { deduction_cents: 2, agi_cents: 3 } });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.version_conflicts, [{ fact_key: 'deduction_cents',
    source_id: 'doc', reason: 'VERSION_CHANGED', expected_version: 2, available_version: 3 }]);
  assert.deepEqual((result.structured_data.mapped_lines as { fact_key: string }[]).map(x => x.fact_key), ['agi_cents']);
});
test('A30 rejects malformed and orphan versions and withholds missing pins', () => {
  for (const versions of [{ unknown: 3 }, { deduction_cents: 0 }, { deduction_cents: '3' }])
    assert.throws(() => run({ fact_source_versions: versions }), /INVALID_VERSION/);
  assert.deepEqual(run({ fact_source_versions: {} }).structured_data.mapped_lines, []);
});
test('A30 never selects an ambiguous evidence version by array order', () => {
  const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2025 };
  const evidence = [3, 2].map(document_version => ({ ...scope, document_version,
    source_id: 'doc', document_status: 'VERIFIED', quarantine_status: 'CLEAN' }));
  const result = mapFacts({ scope, evidence } as unknown as Parameters<typeof mapFacts>[0],
    { fact_values: { agi_cents: 1 }, fact_source_ids: { agi_cents: 'doc' } });
  assert.deepEqual(result.structured_data.mapped_lines, []);
  assert.equal(result.status, 'REVIEW_REQUIRED');
});
