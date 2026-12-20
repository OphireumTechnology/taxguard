import { WorkforceError, type WorkforceEnvironment } from './contracts';
import { assertActiveActor, assertCaseScopeMatch, assertKillSwitchClear, assertRoleAllowed,
  assertTenantScope, buildEvidencePins, validateEvidenceSelection, validateScope,
  verifyAuthorizedEvidence } from './authority';
import { dispatchSpecializedAgent } from './dispatcher';

type EvidenceReader = Pick<WorkforceEnvironment, 'verifyActor' | 'loadCase' |
  'isStaffAssigned' | 'getKillSwitches' | 'loadEvidence'>;

// Read-only draft. Caller metadata cannot establish clearance or case assignment.
export async function dispatchA11EvidenceDraft(env: EvidenceReader, token: string,
  request: { scope: unknown; evidence_source_ids: unknown; case_facts: unknown }) {
  const actor = await env.verifyActor(token);
  assertActiveActor(actor);
  const scope = validateScope(request.scope);
  assertTenantScope(actor, scope);
  assertRoleAllowed(actor, ['accountant', 'bookkeeper', 'reviewer', 'senior_reviewer', 'cpa', 'ea']);
  const record = await env.loadCase(actor.tenant_id, scope);
  assertCaseScopeMatch(record, scope, [2, 3, 4, 5, 6]);
  if (await env.isStaffAssigned(actor, record) !== true) {
    throw new WorkforceError('WORKFORCE_CASE_NOT_ASSIGNED', 403);
  }
  assertKillSwitchClear(await env.getKillSwitches(actor.tenant_id), 'A11', record.active_stage, ['loadEvidence']);
  const selection = request.evidence_source_ids;
  validateEvidenceSelection(selection);
  const ids = Object.freeze([...selection]);
  const facts = structuredClone(request.case_facts);
  const rows = await env.loadEvidence(actor.tenant_id, scope, ids);
  const evidence = verifyAuthorizedEvidence(ids, rows, scope);
  const draft = dispatchSpecializedAgent({
    agentId: 'A11', tenantId: actor.tenant_id, actorUid: actor.uid, actorRole: actor.role,
    clientId: scope.client_id, taxCaseId: scope.tax_case_id, taxYear: scope.tax_year,
    workflowStage: record.active_stage,
    payload: { evidence_source_ids: ids, case_facts: facts, evidence_versions: evidence.map((row, i) => ({ ...row, source_id: ids[i] })) },
  });
  return { draft, snapshot: buildEvidencePins(evidence) };
}
