import { test } from 'vitest';
import assert from 'node:assert/strict';
import { runA50Renewal as review } from '../server/ai/workforce/batches/batch5PracticeOperations';
import { dispatchSpecializedAgent } from '../server/ai/workforce/dispatcher';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const prior = { ...scope, engagement_id: 'eng', status: 'FILED' };
const ctx = { scope, caseRecord: prior, actor: { uid: 'staff', tenant_id: 'firm', status: 'active', role: 'ea' } };
const service = { code: 'PREP', tenant_id: 'firm', tax_year: 2026, active: true };
const payload = { prior_service_codes: ['prep'], service_catalog: [service], carryover_items: ['Loss', ' loss '] };
const dispatch = (input: unknown, actorRole = 'ea') => dispatchSpecializedAgent({
  agentId: 'A50', tenantId: 'firm', clientId: 'client', taxCaseId: 'case', taxYear: 2025, actorRole, payload: input,
} as any);

test('match next-year services and deduplicate carryovers without creating an engagement', () => {
  const result = review(ctx as any, payload);
  assert.equal(result.status, 'REVIEW_REQUIRED');
  assert.deepEqual(result.structured_data.proposed_services, ['PREP']);
  assert.deepEqual(result.structured_data.carryover_items, ['Loss']);
  assert.equal(result.structured_data.renewal_engagement_created, false);
});
test('stable proposal identity does not grant eligibility', () => {
  const data = dispatch({ ...payload, status: 'FILED' }).structuredResult;
  assert.equal(data.proposal_key, review(ctx as any, payload).structured_data.proposal_key);
  assert.deepEqual(data.proposed_services, []);
  assert.deepEqual(data.blockers, ['VERIFY_PRIOR_ENGAGEMENT']);
});
test('hold cases and retired services block proposals', () => {
  const result = review({ ...ctx, caseRecord: { ...prior, status: 'ON_HOLD' } } as any,
    { ...payload, service_catalog: [{ ...service, active: false }] });
  assert.deepEqual(result.structured_data.blockers, ['REVIEW_CASE_STATUS', 'RESOLVE_UNAVAILABLE_SERVICES']);
  assert.deepEqual(result.structured_data.proposed_services, []);
});
test('deny foreign, stale, duplicate or malformed catalog entries', () => {
  for (const rows of [[service, service], [{ ...service, tenant_id: 'other' }], [{ ...service, tax_year: 2025 }], [{ ...service, active: 'false' }]])
    assert.throws(() => dispatch({ ...payload, service_catalog: rows }));
});
test('deny client actor and mismatched case', () => {
  assert.throws(() => dispatch(payload, 'client'));
  assert.throws(() => review({ ...ctx, caseRecord: { ...prior, client_id: 'other' } } as any, payload));
});

test('deny revoked and unidentified staff before drafting', () => {
  for (const patch of [{ session_revoked: true }, { uid: '' }, { uid: undefined }])
    assert.throws(() => review({ ...ctx, actor: { ...ctx.actor, ...patch } } as any, payload), /RENEWAL_SCOPE_DENIED/);
});

test('ambiguous engagement identifiers require verification', () => {
  for (const engagement_id of [' eng', 'eng\u200b', 42]) {
    const result = review({ ...ctx, caseRecord: { ...prior, engagement_id } } as any, payload);
    assert.deepEqual(result.structured_data.blockers, ['VERIFY_PRIOR_ENGAGEMENT']);
    assert.deepEqual(result.structured_data.proposed_services, []);
  }
});

test('distinguish inactive services from missing catalog records without partial renewal', () => {
  const input = { prior_service_codes: ['prep', 'audit', 'books'],
    service_catalog: [service, { ...service, code: 'AUDIT', active: false }] };
  for (const data of [dispatch(input).structuredResult, review(ctx as any, input).structured_data]) {
    assert.deepEqual(data.inactive_services, ['AUDIT']);
    assert.deepEqual(data.unlisted_services, ['BOOKS']);
    assert.deepEqual(data.proposed_services, []);
  }
});
