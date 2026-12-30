import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA55AccessControl as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const ctx = { scope: { tenant_id: 'firm' }, actor: { uid: 'admin1', tenant_id: 'firm', status: 'active', role: 'admin' } };
const rule = { tenant_id: 'firm', role: 'staff', allowed_grants: ['read'] };
const row = { tenant_id: 'firm', role: 'staff', staff_ref: 'private_id', grants: ['read', 'private_write'],
  active: true, mfa_enrolled: true, credential_expired: false, active_case_count: 1 };
const input = { staff_inventory: [row], role_policy: [rule] };
const dispatch = (payload: unknown, actorRole = 'admin') => dispatchSpecializedAgent({
  agentId: 'A55', tenantId: 'firm', actorRole, payload,
} as any);

test('excess grants escalate without exposing staff or grant names', () => {
  const result = dispatch(input);
  assert.equal(result.riskLevel, 'CRITICAL');
  assert.equal(result.structuredResult.drift, 1);
  assert.deepEqual(result.structuredResult.referrals, review(ctx as any, input).structured_data.referrals);
  assert.doesNotMatch(JSON.stringify(result), /private_/);
  assert.equal(result.structuredResult.permissionsMutated, false);
});
test('inactive assignments and unknown roles survive conflicting counts', () => {
  const data = dispatch({ ...input, orphaned_assignments: 0,
    staff_inventory: [{ ...row, active: false, role: 'other' }] }).structuredResult;
  assert.equal(data.orphaned, 1);
  assert.equal(data.count_mismatch, true);
  assert.equal(data.drift, 1);
});
test('valid inventory still requires approval and reports MFA gaps', () => {
  const staff = { ...row, grants: ['read'] };
  const result = dispatch({ ...input, staff_inventory: [staff] });
  assert.equal(result.structuredResult.drift, 0);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.equal(dispatch({ ...input, staff_inventory: [{ ...staff, mfa_enrolled: false }] }).riskLevel, 'CRITICAL');
});
test('reject duplicate subjects, malformed counts and conflicting aliases', () => {
  for (const data of [{}, { expired_credentials: -1 }, { expired_credentials: 1, expired_staff_credentials: 0 },
    { ...input, staff_inventory: [row, row] }, { ...input, role_policy: [rule, rule] }])
    assert.throws(() => dispatch(data));
});
test('deny foreign inventory, foreign policy and unauthorized staff', () => {
  assert.throws(() => dispatch({ ...input, staff_inventory: [{ ...row, tenant_id: 'other' }] }));
  assert.throws(() => dispatch({ ...input, role_policy: [{ ...rule, tenant_id: 'other' }] }));
  assert.throws(() => dispatch(input, 'client'));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, input));
});

test('refer incompatible grants even when each is allowed separately', () => {
  const policy = { ...rule, allowed_grants: row.grants, incompatible_grant_pairs: [row.grants] };
  const payload = { ...input, role_policy: [policy] };
  const result = dispatch(payload);
  assert.equal(result.riskLevel, 'CRITICAL');
  assert.doesNotMatch(JSON.stringify(result), /private_/);
  for (const data of [result.structuredResult, review(ctx as any, payload).structured_data]) {
    assert.equal(data.drift, 1);
    assert.deepEqual(data.referrals, [{ index: 0, reasons: ['INCOMPATIBLE_GRANTS'], excess_grants: 0 }]);
    assert.equal(data.permissions_mutated, false);
  }
  assert.equal(dispatch({ ...payload, staff_inventory: [{ ...row, grants: ['read'] }] }).structuredResult.drift, 0);
});

test('reject invalid, out-of-policy and reversed duplicate conflict pairs', () => {
  for (const incompatible_grant_pairs of [null, [['read']], [['read', 'read']], [['read', 'other']],
    [row.grants, [...row.grants].reverse()]])
    assert.throws(() => dispatch({ ...input, role_policy: [{ ...rule, allowed_grants: row.grants, incompatible_grant_pairs }] }));
});

test('deny revoked and unidentified administrators', () => {
  for (const patch of [{ uid: '' }, { session_revoked: true }])
    assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } } as any, input), /ACCESS_SCOPE_DENIED/);
});
