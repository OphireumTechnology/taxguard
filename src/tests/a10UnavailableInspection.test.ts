import { expect, it } from 'vitest';
import { unavailableA10Inspection } from '../server/ai/workforce/a10DuplicateWorkflow';

const scope = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2025, internal: 'private' };
const result = unavailableA10Inspection('aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa', scope);
it('keeps only case scope fields', () => {
  expect('internal' in result.advisory.scope).toBe(false);
  expect(result.advisory.scope.tax_case_id).toBe('case');
});
it('withholds unverified findings and evidence', () => {
  expect(result.advisory.findings.length).toBe(0);
  expect(result.advisory.evidence_pins.length).toBe(0);
  expect(Object.keys(result.advisory.structured_data).length).toBe(0);
});
it('disables review and hides decision history', () => {
  expect(result.live_decision_available).toBe(false);
  expect(result.advisory.permitted_decisions.length).toBe(0);
  expect(result.decisions.length).toBe(0);
  expect(result.live_decision_block_reason).toBe('WORKFORCE_ADVISORY_EVIDENCE_BINDING_MISMATCH');
});
