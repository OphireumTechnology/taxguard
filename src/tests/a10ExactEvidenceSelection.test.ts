import { expect, it } from 'vitest';
import { detectStaleEvidence } from '../server/ai/workforce/authority';

const scope = { tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const a = { source_id: 'a', document_record_id: 'doc-a', document_version: 1, source_hash: 'a'.repeat(64) };
const b = { ...a, source_id: 'b', document_record_id: 'doc-b' };
const live = { ...scope, ...a, document_status: 'VERIFIED', quarantine_status: 'CLEAN' } as const;
const other = { ...live, ...b };

it('accepts reordered selected rows', () => {
  expect(detectStaleEvidence([a, b], [other, live], scope).stale).toBe(false);
});
it('rejects additional rows from the same case', () => {
  expect(detectStaleEvidence([a], [live, other], scope).reason).toBe('EVIDENCE_UNEXPECTED_SOURCE');
});
it('does not expose extra tenant identifiers in the reason', () => {
  expect(detectStaleEvidence([a], [live, { ...other, tenant_id: 'foreign' }], scope).reason).toBe('EVIDENCE_UNEXPECTED_SOURCE');
});
it('cannot satisfy repeated pins with one row', () => {
  expect(detectStaleEvidence([a, a], [live, other], scope).stale).toBe(true);
});
it('retains missing source diagnostics', () => {
  expect(detectStaleEvidence([a], [], scope).reason).toBe('EVIDENCE_MISSING:a');
});
it('rejects duplicate live rows', () => {
  expect(detectStaleEvidence([a], [live, live], scope).reason).toBe('EVIDENCE_SOURCE_AMBIGUOUS');
});
