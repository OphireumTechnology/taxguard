import { test } from 'vitest';
import assert from 'node:assert/strict';
import { a10SubmissionError, matchesA10Completion, type ClientA10JobRecord } from '../services/aiWorkforceService';

const queued: ClientA10JobRecord = {
  job_id: 'job', agent_id: 'A10', workflow_stage: 3, tenant_id: 'tenant', client_id: 'client',
  tax_case_id: 'case', tax_year: 2026, status: 'QUEUED', advisory_id: null, error_code: null,
  idempotency_key: 'attempt', created_at: '2026-12-23T00:00:00Z',
};
const done = { ...queued, status: 'COMPLETED', advisory_id: 'advisory' };

test('A10 accepts normal processing and a confirmed replay', () => {
  assert.equal(a10SubmissionError(queued, true), null);
  assert.ok(matchesA10Completion(queued, done, false));
  assert.ok(matchesA10Completion(done, done, true));
  assert.equal(matchesA10Completion(done, done, false), false);
});
test('matching malformed scopes cannot establish completion', () => {
  for (const change of [{ tenant_id: '' }, { client_id: ' ' }, { tax_case_id: 'case\u200b' },
    { tax_year: 2026.5 }, { tax_year: 0 }, { job_id: ' job' }, { idempotency_key: 'key\n' }]) {
    const submitted = { ...queued, ...change };
    assert.equal(matchesA10Completion(submitted, { ...done, ...change }, false), false);
    assert.equal(a10SubmissionError(submitted, true), 'A10_PROCESSING_UNCONFIRMED');
  }
});
test('reject malformed advisory IDs during completion and replay', () => {
  const bad = { ...done, advisory_id: 'advisory\u200b' };
  assert.equal(matchesA10Completion(queued, bad, false), false);
  assert.equal(a10SubmissionError(bad, false), 'A10_PROCESSING_UNCONFIRMED');
});
test('reject submission from another agent or stage', () => {
  for (const change of [{ agent_id: 'A11' }, { workflow_stage: 4 }])
    assert.equal(a10SubmissionError({ ...queued, ...change } as ClientA10JobRecord, true), 'A10_PROCESSING_UNCONFIRMED');
});
