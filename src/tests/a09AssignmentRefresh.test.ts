import { test } from 'vitest';
import assert from 'node:assert/strict';
import { recheckCollectionAssignment } from '../server/ai/workforce/collectionAssignment';

const actor = { uid: 'r', tenant_id: 't', role: 'reviewer', status: 'active', credential_verified: true } as const;
const prior = { tenant_id: 't', client_id: 'c', tax_case_id: 'case', tax_year: 2026, active_stage: 3,
  engagement_id: 'eng', case_record_id: 'record', status: 'ACTIVE', preparer_uid: 'p',
  client_uid: 'client', reviewer_uid: 'r' } as const;
function check(actorPatch = {}, casePatch = {}, assigned = true) {
  return recheckCollectionAssignment({
    loadCase: async () => ({ ...prior, ...casePatch }),
    isStaffAssigned: async () => assigned,
  }, actor, { ...actor, ...actorPatch }, prior);
}
test('accepts unchanged assigned reviewer and rejects revocation', async () => {
  await check();
  await assert.rejects(check({}, {}, false), /WORKFORCE_AUTHORITY_CHANGED/);
});
test('denies changed reviewer privileges or session', async () => {
  for (const patch of [{ role: 'bookkeeper' }, { uid: 'other' }, { tenant_id: 'other' },
    { credential_verified: false }, { session_revoked: true }, { status: 'inactive' }]) {
    await assert.rejects(check(patch));
  }
});
test('denies case reassignment, replacement and stage drift', async () => {
  for (const key of ['case_record_id','client_id','tenant_id','tax_case_id','engagement_id',
    'reviewer_uid','preparer_uid','client_uid','active_stage','tax_year','status']) {
    await assert.rejects(check({}, { [key]: 'changed' }));
  }
});
