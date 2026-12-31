import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA53Privacy as review } from '../server/ai/workforce/batches/batch6AdminGovernance';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const ctx = { scope: { tenant_id: 'firm' }, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'compliance' } };
const policy = { tenant_id: 'firm', version: 'v1', rules: [{ classification: 'restricted',
  max_retention_days: 30, allow_export: false, allow_disclosure: false }] };
const row = { tenant_id: 'firm', policy_version: 'v1', classification: 'restricted' };
const sample = (events: unknown[]) => ({ handling_policy: policy, privacy_events: events });
const dispatch = (payload: unknown, actorRole = 'compliance') => dispatchSpecializedAgent({
  agentId: 'A53', tenantId: 'firm', actorRole, payload,
} as any);

test('flag retention, encryption and disclosure exceptions consistently', () => {
  const input = sample([{ ...row, action: 'RETENTION', retained_days: 31 },
    { ...row, action: 'EXPORT', authorized: false, encrypted: false },
    { ...row, action: 'DISCLOSURE', authorized: true }]);
  const data = dispatch(input).structuredResult;
  assert.deepEqual(data.referrals, review(ctx as any, input).structured_data.referrals);
  assert.deepEqual((data.referrals as any[]).map(r => r.codes), [['RETENTION_EXCEEDED'],
    ['AUTHORIZATION_MISSING', 'UNENCRYPTED_EXPORT', 'EXPORT_RESTRICTED'], ['DISCLOSURE_RESTRICTED']]);
});
test('never echo caller fields or unrelated evidence identifiers', () => {
  const input = { unmasked_pii_field_names: ['private_marker'] };
  const result = review({ ...ctx, evidence: [{ source_id: 'private_doc' }] } as any, input);
  assert.doesNotMatch(JSON.stringify([result, dispatch(input)]), /private_/);
});
test('reject absent evidence, unexpected raw fields and malformed counts', () => {
  for (const input of [{}, { unencrypted_export_attempts: -1 }, { unencrypted_export_attempts: '0' },
    sample([{ ...row, action: 'RETENTION', retained_days: 30, raw: 'private' }])])
    assert.throws(() => dispatch(input));
});
test('reject unauthorized staff, mismatched tenant and stale policy', () => {
  const event = { ...row, action: 'RETENTION', retained_days: 30 };
  assert.throws(() => dispatch(sample([event]), 'client'));
  assert.throws(() => dispatch(sample([{ ...event, tenant_id: 'other' }])));
  assert.throws(() => dispatch(sample([{ ...event, policy_version: 'old' }])));
  assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, status: 'inactive' } } as any, sample([event])));
  assert.equal(dispatch(sample([event])).structuredResult.flagged_samples, 0);
});
test('unknown classifications require review with bounded references', () => {
  const event = { ...row, action: 'RETENTION', retained_days: 1, classification: 'other' };
  const data = dispatch(sample(Array(60).fill(event))).structuredResult;
  assert.equal(data.flagged_samples, 60);
  assert.equal((data.referrals as any[]).length, 50);
  assert.equal(data.truncated, true);
});

test('required disclosure encryption distinguishes missing evidence from confirmed exceptions', () => {
  const event = { ...row, action: 'DISCLOSURE', authorized: true };
  const input = { privacy_events: [event, { ...event, encrypted: false }, { ...event, encrypted: true }],
    handling_policy: { ...policy, rules: [{ ...policy.rules[0], allow_disclosure: true, require_disclosure_encryption: true }] } };
  for (const data of [dispatch(input).structuredResult, review(ctx as any, input).structured_data]) {
    assert.deepEqual(data.referrals, [
      { sample_index: 0, codes: ['DISCLOSURE_ENCRYPTION_UNVERIFIED'] },
      { sample_index: 1, codes: ['UNENCRYPTED_DISCLOSURE'] },
    ]);
    assert.equal(data.unencrypted_export_attempts, 0);
  }
  assert.throws(() => dispatch({ ...input, privacy_events: [{ ...event, encrypted: 'true' }] }));
});

test('only flag underreporting when sampled exports exceed an explicit total', () => {
  const input = sample([{ ...row, action: 'EXPORT', authorized: true, encrypted: false }]);
  for (const total of [undefined, 0, 1, 2])
    assert.equal(dispatch({ ...input, unencrypted_export_attempts: total }).structuredResult.export_count_underreported,
      total === 0);
});

test('deny revoked and unidentified privacy reviewers', () => {
  for (const patch of [{ uid: '' }, { session_revoked: true }])
    assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } } as any, { unencrypted_export_attempts: 0 }),
      /PRIVACY_SCOPE_DENIED/);
});
