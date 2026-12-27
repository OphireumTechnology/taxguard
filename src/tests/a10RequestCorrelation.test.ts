import { it, expect } from 'vitest';
import { a10DecisionId } from '../server/ai/workforce/a10DuplicateWorkflow';
import { matchesA10RequestId } from '../services/aiWorkforceService';

it('correlates the saved decision with the original request across reviewers and retries', async () => {
  const receipt = {
    agent_id: 'A10' as const, tenant_id: 'tenant', client_id: 'client', tax_case_id: 'case', tax_year: 2026,
    bound_evidence_fingerprint: 'a'.repeat(64), bound_evidence_versions: [], authoritative_mutation: false, advisory_id: 'case-review', reviewer_uid: 'reviewer-ñ',
    reviewer_role: 'reviewer', decision: 'ESCALATE', rationale: 'Review both uploads',
    recorded_at: '2026-12-16T00:00:00Z', synthetic_staging_gate_used: true,
    decision_id: a10DecisionId('tenant', 'case-review', 'reviewer-ñ', 'request-1')
  };
  expect(await matchesA10RequestId('tenant', 'case-review', 'request-1', receipt)).toBe(true);
  expect(await matchesA10RequestId('tenant', 'case-review', 'request-2', receipt)).toBe(false);
  expect(await matchesA10RequestId('other', 'case-review', 'request-1', receipt)).toBe(false);
  expect(await matchesA10RequestId('tenant', 'other', 'request-1', receipt)).toBe(false);
  expect(await matchesA10RequestId('tenant', 'case-review', 'request-1')).toBe(false);
  const concurrent = { ...receipt, reviewer_uid: 'second',
    decision_id: a10DecisionId('tenant', 'case-review', 'second', 'request-2') };
  expect(await matchesA10RequestId('tenant', 'case-review', 'request-1', concurrent)).toBe(false);
});
