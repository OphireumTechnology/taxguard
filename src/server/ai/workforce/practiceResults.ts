import { assertActiveActor, assertRoleAllowed, sameWorkforcePrincipal } from './authority';
import { WorkforceError, type WorkforceAdvisoryOutput, type WorkforceEnvironment, type WorkforceHumanDecisionRecord, type WorkforceStore } from './contracts';
import { ALL_WORKFORCE_AGENT_SPECS } from './WorkforceDispatcher';

export interface PracticeAgentResult { advisory: WorkforceAdvisoryOutput; decisions: readonly WorkforceHumanDecisionRecord[]; own: boolean }

/**
 * The last results of the agents that examine the practice and no case, so that a second person can judge them. Shown
 * to those who may run the same agent. Who may decide is checked again when the decision is recorded.
 */
export async function listPracticeAgentResults(env: WorkforceEnvironment, store: WorkforceStore, token: string): Promise<readonly PracticeAgentResult[]> {
  const actor = await env.verifyActor(token);
  assertActiveActor(actor);
  const practice = ALL_WORKFORCE_AGENT_SPECS.filter(spec => !spec.requires_case_scope && spec.agent_id !== 'A39');
  assertRoleAllowed(actor, [...new Set(practice.flatMap(spec => spec.allowed_roles))]);
  const readable = practice.filter(spec => spec.allowed_roles.includes(actor.role)).map(spec => spec.agent_id);
  if (!store.listAgentAdvisories) throw new WorkforceError('AI_WORKFORCE_UNAVAILABLE', 503);
  const results: PracticeAgentResult[] = [];
  for (const advisory of await store.listAgentAdvisories(actor.tenant_id, readable, 20)) {
    results.push({ advisory, decisions: await store.listAdvisoryDecisions(actor.tenant_id, advisory.advisory_id), own: sameWorkforcePrincipal(advisory.requested_by, actor.uid) });
  }
  return results;
}
