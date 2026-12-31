import { assertActiveActor, assertCaseScopeMatch, assertTenantScope } from './authority';
import { A09_STAGES } from '../../../shared/a09Review';
import { WorkforceError, type WorkforceActor, type WorkforceCaseRecord, type WorkforceEnvironment } from './contracts';

export async function recheckCollectionAssignment(
  env: Pick<WorkforceEnvironment, 'loadCase' | 'isStaffAssigned'>,
  original: WorkforceActor,
  current: WorkforceActor,
  prior: WorkforceCaseRecord | null,
): Promise<void> {
  assertActiveActor(current);
  if (!prior || current.uid !== original.uid || current.tenant_id !== original.tenant_id ||
      current.role !== original.role || current.credential_verified !== original.credential_verified) {
    throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
  }
  assertTenantScope(current, prior);
  const live = await env.loadCase(current.tenant_id, prior);
  assertCaseScopeMatch(live, prior, A09_STAGES);
  // Another stage is another check, even when both belong to A09.
  if (live.active_stage !== prior.active_stage) throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
  if (live.case_record_id !== prior.case_record_id || live.engagement_id !== prior.engagement_id ||
      live.preparer_uid !== prior.preparer_uid || live.reviewer_uid !== prior.reviewer_uid ||
      live.client_uid !== prior.client_uid || live.client_uid === current.uid ||
      !(await env.isStaffAssigned(current, live))) {
    throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
  }
}
