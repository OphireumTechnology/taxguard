import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA24Depreciation } from '../server/ai/workforce/batches/batch3TaxPreparation';

const run = (fields: Record<string, unknown>) => runA24Depreciation(
  { scope: { tax_year: 2024 }, evidence: [{ source_id: 'asset' }] } as unknown as Parameters<typeof runA24Depreciation>[0],
  { cost_basis_cents: 1000000, recovery_period_years: 5, convention: 'HY',
    placed_in_service_date: '2024-02-29', asset_source_id: 'asset', ...fields },
);
test('A24 compares first-year options without applying an election', () => {
  const result = run({});
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structured_data.election_applied, false);
  assert.deepEqual(result.structured_data.first_year_options, [
    { method: 'SL_HY', first_year_cents: 100000, basis_divisor: 10 },
    { method: 'DB_200_HY', first_year_cents: 200000, basis_divisor: 5 },
  ]);
});
test('A24 avoids double rounding a seven-year asset', () => {
  const data = run({ recovery_period_years: 7, cost_basis_cents: 144 }).structured_data;
  assert.equal(JSON.parse(JSON.stringify(data.first_year_options))[0].first_year_cents, 10);
});
test('A24 withholds comparisons outside supported scope', () => {
  for (const fields of [{ convention: 'MQ' }, { placed_in_service_date: '2023-01-01' },
    { recovery_period_years: 10 }, { asset_source_id: undefined }, { placed_in_service_date: undefined }]) {
    assert.deepEqual(run(fields).structured_data.first_year_options, []);
  }
  assert.throws(() => run({ asset_source_id: 'other' }), /INVALID_SOURCE/);
  assert.throws(() => run({ placed_in_service_date: '2024-02-30' }), /INVALID_DATE/);
});

test('A24 withholds full-use options for mixed use and conserves basis', () => {
  const data = run({ business_use_bps: 5000, cost_basis_cents: 101 }).structured_data;
  assert.equal(data.business_basis_cents, 51);
  assert.equal(data.nonbusiness_basis_cents, 50);
  assert.equal(data.annual_straight_line_cents, 10);
  assert.deepEqual(data.first_year_options, []);
  assert.deepEqual(data.review_gaps, ['VERIFY_MIXED_USE_TREATMENT']);
  assert.equal(run({}).structured_data.business_use_assumed, true);
  assert.deepEqual(run({ business_use_bps: 0 }).structured_data.review_gaps, ['NO_BUSINESS_USE']);
});
test('A24 validates basis points and preserves precision at the safe integer limit', () => {
  for (const value of [null, -1, 10001, 1.5, '5000'])
    assert.throws(() => run({ business_use_bps: value }), /INVALID_BUSINESS_USE/);
  const data = run({ business_use_bps: 9999, cost_basis_cents: Number.MAX_SAFE_INTEGER }).structured_data;
  assert.equal(data.business_basis_cents, 9006298534815517);
  assert.deepEqual(run({ asset_source_id: undefined }).findings[0].evidence_source_ids, []);
});
