import { it, expect } from 'vitest';
import { matchesA10Completion, type ClientA10JobRecord } from '../services/aiWorkforceService';

const job: ClientA10JobRecord = {
  agent_id: 'A10', workflow_stage: 3, tenant_id: 'tenant', client_id: 'client',
  tax_case_id: 'case', tax_year: 2026, status: 'QUEUED', created_at: '2026-12-15T08:00:00Z',
  job_id: 'job', advisory_id: null, error_code: null, idempotency_key: 'key'
};
const done = { ...job, status: 'COMPLETED', advisory_id: 'result', created_at: '2026-12-15T16:00:00+08:00' };

it('accepts completion and concurrent replay while preserving the original advisory', () => {
  expect(matchesA10Completion(job, done, false)).toBe(true);
  expect(matchesA10Completion(job, done, true)).toBe(true);
  expect(matchesA10Completion(done, done, true)).toBe(true);
  expect(matchesA10Completion(done, done, false)).toBe(false);
  expect(matchesA10Completion(done, { ...done, advisory_id: 'other' }, true)).toBe(false);
});

it('rejects inconsistent completion records', () => {
  for (const patch of [{ job_id: 'other' }, { tenant_id: 'other' }, { client_id: 'other' },
    { tax_case_id: 'other' }, { tax_year: 2025 }, { idempotency_key: 'other' },
    { created_at: 'invalid' }, { created_at: '2026-12-15T08:00:01Z' }, { status: 'FAILED' },
    { error_code: 'failure' }, { advisory_id: '' }]) {
    expect(matchesA10Completion(job, { ...done, ...patch }, false)).toBe(false);
  }
});
