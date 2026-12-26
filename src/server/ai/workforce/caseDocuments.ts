import { workforceStaffRoles } from '../../../shared/workforceStaffRoles';
import { assertActiveActor, assertCaseScopeMatch, assertRoleAllowed, assertTenantScope, validateScope } from './authority';
import { WorkforceError, type CaseDocumentChoice, type WorkforceEnvironment } from './contracts';

/** What an assigned member of staff can choose from, so that nobody has to know the number of a document. */
export async function listAuthorizedCaseDocuments(env: WorkforceEnvironment, token: string, rawScope: unknown): Promise<readonly CaseDocumentChoice[]> {
  const scope = validateScope(rawScope as Parameters<typeof validateScope>[0]);
  const actor = await env.verifyActor(token);
  assertActiveActor(actor);
  assertTenantScope(actor, scope);
  assertRoleAllowed(actor, workforceStaffRoles);
  const caseRecord = await env.loadCase(actor.tenant_id, scope);
  assertCaseScopeMatch(caseRecord, scope);
  if (!await env.isStaffAssigned(actor, caseRecord)) throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
  if (!env.listCaseDocuments) throw new WorkforceError('WORKFORCE_EVIDENCE_UNAVAILABLE', 503);
  return env.listCaseDocuments(caseRecord);
}
