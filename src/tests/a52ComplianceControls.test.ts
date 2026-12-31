import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA52Compliance as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const ctx = { scope, caseRecord: scope, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'compliance' } };
const row = { ...scope, policy_version: 'v2', decision_id: 'd1', maker_uid: 'a', checker_uid: 'a',
  completed_gates: ['intake'], disclosure: true };
const input = { policy_version: 'v2', required_gates: ['intake', 'review'], control_decisions: [row] };
const dispatch = (payload: unknown, actorRole = 'compliance') => dispatchSpecializedAgent({
  agentId: 'A52', tenantId: 'firm', clientId: 'client', taxCaseId: 'case', taxYear: 2025, actorRole, payload,
} as any);

test('both handlers refer self-review, skipped gates and disclosures', () => {
  const result = review(ctx as any, input);
  const data = dispatch(input).structuredResult;
  assert.equal(data.violations, 3);
  assert.deepEqual(data.remediation, result.structured_data.remediation);
  assert.equal(data.corrections_applied, false);
  assert.equal(JSON.stringify(data).includes('maker_uid'), false);
});
test('count conflicts escalate even when supplied decisions pass', () => {
  const result = dispatch({ ...input, skipped_stage_gates: 1, control_decisions: [
    { ...row, checker_uid: 'b', completed_gates: input.required_gates, disclosure_reviewed: true }] });
  assert.equal(result.structuredResult.count_mismatch, true);
  assert.equal(result.riskLevel, 'CRITICAL');
});
test('partial counts cannot certify compliance', () => {
  const result = dispatch({ skipped_stage_gates: 0 });
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(result.structuredResult.policy_verified, false);
  for (const payload of [{}, { skipped_stage_gates: -1 }, { maker_checker_violations: '0' }])
    assert.throws(() => dispatch(payload));
});
test('reject duplicate decisions, mixed policy versions and invalid flags', () => {
  for (const rows of [[row, row], [{ ...row, policy_version: 'v1' }], [{ ...row, disclosure: 'false' }]])
    assert.throws(() => dispatch({ ...input, control_decisions: rows }));
});
test('reject foreign cases, inactive actors and unauthorized roles', () => {
  assert.throws(() => dispatch({ ...input, control_decisions: [{ ...row, tenant_id: 'other' }] }));
  assert.throws(() => dispatch(input, 'client'));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, input));
  assert.throws(() => review({ ...ctx, caseRecord: { ...scope, tax_year: 2024 } } as any, input));
});

test('case variants cannot establish independent review', () => {
  const payload = { ...input, control_decisions: [{ ...row, maker_uid: 'Staff.A', checker_uid: 'staff.a',
    completed_gates: input.required_gates, disclosure_reviewed: true }] };
  assert.equal(dispatch(payload).riskLevel, 'CRITICAL');
  for (const data of [dispatch(payload).structuredResult, review(ctx as any, payload).structured_data]) {
    assert.equal(data.maker_checker_violations, 1);
    assert.deepEqual(data.remediation, [{ decision_id: 'd1', action: 'OBTAIN_INDEPENDENT_REVIEW', missing_gates: [] }]);
  }
});

test('deny revoked and unidentified staff for counts and case evidence', () => {
  for (const patch of [{ uid: '' }, { session_revoked: true }])
    for (const payload of [input, { skipped_stage_gates: 0 }])
      assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } } as any, payload),
        /COMPLIANCE_SCOPE_DENIED/);
});
