import { it, expect } from 'vitest';
import { a10SubmissionError, matchesA10Completion, type ClientA10JobRecord } from '../services/aiWorkforceService';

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

it('permits claim recovery, requeue and completed replay', () => {
  expect(a10SubmissionError(job, true)).toBe(null);
  // The server puts a job back in the queue with this one code only.
  expect(a10SubmissionError({ ...job, error_code: 'WORKFORCE_EVIDENCE_UNAVAILABLE' }, false)).toBe(null);
  expect(a10SubmissionError({ ...job, error_code: 'TRANSIENT' }, false)).toBe('A10_PROCESSING_UNCONFIRMED');
  expect(a10SubmissionError({ ...job, status: 'PROCESSING' }, false)).toBe(null);
  expect(a10SubmissionError(done, false)).toBe(null);
});

it('stops terminal, stale and contradictory submissions before processing', () => {
  for (const status of ['DENIED', 'FAILED']) {
    expect(a10SubmissionError({ ...job, status }, false)).toBe('A10_JOB_TERMINAL');
  }
  expect(a10SubmissionError({ ...job, status: 'STALE' }, false)).toBe('STALE_EVIDENCE_CONFLICT');
  expect(a10SubmissionError(done, true)).toBe('A10_PROCESSING_UNCONFIRMED');
  for (const patch of [{ status: 'UNKNOWN' }, { status: 'COMPLETED' }, { advisory_id: 'unexpected' },
    { created_at: 'invalid' }, { idempotency_key: '' }]) {
    expect(a10SubmissionError({ ...job, ...patch }, false)).toBe('A10_PROCESSING_UNCONFIRMED');
  }
});
