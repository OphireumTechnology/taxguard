import { expect, it } from 'vitest';
import { a10ReviewOutput } from '../server/ai/workforce/a10DuplicateWorkflow';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';

const row = {
  advisory_id: 'advisory', job_id: 'job', requested_by: 'maker', created_at: '2026-01-01T00:00:00Z',
  scope: { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025, internal: 'private' },
  evidence_pins: ['b', 'a'].map(id => ({ source_id: id, document_record_id: id,
    source_hash: 'a'.repeat(64), document_version: 1, internal: 'private' })),
  evidence_fingerprint: 'b'.repeat(64), required_reviewer_role: 'PENDING_OWNER_APPROVAL',
  permitted_decisions: ['ACKNOWLEDGE'], internal: 'private',
  structured_data: { internal: 'private', submission_request_fingerprint: 'c'.repeat(64) },
} as unknown as WorkforceAdvisoryOutput;
it('reconstructs exact matches without storage columns', () => {
  const output = a10ReviewOutput(row);
  expect(JSON.stringify(output).includes('private')).toBe(false);
  expect(output.structured_data.duplicate_group_count).toBe(1);
  expect(output.findings[0].code).toBe('EXACT_BYTE_DUPLICATE_DETECTED');
  expect(output.structured_data.submission_request_fingerprint).toBe('c'.repeat(64));
  expect(output.permitted_decisions.length).toBe(1);
});
it('does not restore blocked options or invent duplicates', () => {
  const output = a10ReviewOutput({ ...row, evidence_pins: row.evidence_pins.slice(0, 1), permitted_decisions: [] });
  expect(output.permitted_decisions.length).toBe(0);
  expect(output.structured_data.duplicate_group_count).toBe(0);
  expect(output.findings[0].code).toBe('NO_EXACT_BYTE_DUPLICATE');
});
