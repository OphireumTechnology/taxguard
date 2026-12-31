import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA59ProviderIntegration as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const ctx: any = { actor: { uid: 'staff', status: 'active', tenant_id: 't', role: 'admin' }, scope: { tenant_id: 't' }, evidence: [] };
const dispatch = (payload: object, actorRole = 'admin') =>
  dispatchSpecializedAgent({ agentId: 'A59', tenantId: 't', actorRole, payload } as any);
const row = { name: 'Resend', operational: true };

test('operational probes and active status map', () => {
  assert.equal(review(ctx, { providers: [row] }).status, 'ADVISORY');
  assert.equal(dispatch({ provider_statuses: { Resend: 'active' } }).riskLevel, 'LOW');
});
test('configuration alone cannot prove availability', () => {
  assert.equal(dispatch({ provider_statuses: { Resend: 'configured' } }).riskLevel, 'MATERIAL');
});
test('missing, malformed, contradictory and excessive telemetry requires review', () => {
  for (const providers of [[], [null], [row, row], [row, { ...row, name: 'resend' }],
    [{ ...row, approved: false }], [{ ...row, configured: false }], Array(101).fill(row)]) {
    assert.equal(review(ctx, { providers }).status, 'REVIEW_REQUIRED');
    assert.equal(dispatch({ providers }).riskLevel, 'MATERIAL');
  }
});
test('redact unknown labels', () => {
  const p = { providers: [{ name: 'private_label', operational: false }] };
  assert.ok(!JSON.stringify([review(ctx, p), dispatch(p)]).includes('private_label'));
});
test('deny cross-tenant and client calls', () => {
  assert.throws(() => review({ ...ctx, scope: { tenant_id: 'other' } }, {}));
  assert.throws(() => dispatch({}, 'client'), /PROVIDER_SCOPE_DENIED/);
});

test('missing required probes prevent a healthy subset from clearing review', () => {
  const p = { providers: [row], required_providers: ['resend', 'private_label'] };
  const result = dispatch(p);
  assert.equal(result.riskLevel, 'MATERIAL');
  assert.equal(review(ctx, p).status, 'REVIEW_REQUIRED');
  assert.doesNotMatch(JSON.stringify(result), /private_label/);
  for (const data of [result.structuredResult, review(ctx, p).structured_data]) {
    assert.equal(data.missing_required, 1);
    assert.deepEqual(data.remediation, [{ provider: 'Required integration #2', action: 'OBTAIN_VALID_PROBE' }]);
  }
});

test('prioritize approval before configuration or connectivity', () => {
  const p = { providers: [{ ...row, approved: false, configured: false }] };
  assert.deepEqual(dispatch(p).structuredResult.remediation, [{ provider: 'Resend', action: 'VERIFY_APPROVAL' }]);
  assert.equal(dispatch({ required_providers: ['Resend'], provider_statuses: { resend: 'active' } }).riskLevel, 'LOW');
});

test('deny foreign probes, ambiguous inventories and invalid reviewers', () => {
  for (const p of [{ providers: [{ ...row, tenant_id: 'other' }] }, { required_providers: ['SMS', 'sms'] }]) {
    assert.throws(() => dispatch(p));
    assert.throws(() => review(ctx, p));
  }
  for (const patch of [{ uid: '' }, { session_revoked: true }])
    assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } }, {}), /PROVIDER_SCOPE_DENIED/);
});
