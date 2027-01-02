import { taskProposal } from './taskProposal';
import { assertCaseScopeMatch, assertKillSwitchClear, assertActiveActor, assertRoleAllowed, sha256Json, a10ReviewConflict } from './authority';
import { validA10Principal } from '../../../shared/a10ReviewHistory';
import { WorkforceError, type WorkforceActor, type WorkforceCaseRecord, type WorkforceEnvironment, type WorkforceAdvisoryOutput, type WorkforceAgentSpec } from './contracts';
import type { AICaseScope } from '../../../ai/types';

type StageEvent = { event_id: string; action: 'CREATED' | 'ADVANCED' | 'RETURNED'; from_stage: number | null; to_stage: number };
type AssignedMember = { uid: string; case_role: 'preparer' | 'reviewer'; role: string };
export type TaskFacts = { event: StageEvent | null; members: AssignedMember[]; duplicate_count: number };
export type TaskSelection = { title: string; kind: string | null };
type Request = { task_title: string; due_date: string | null; assignee_role?: string; task_kind?: string; workflow_event_id?: string };
const eventId = /^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$/i;
const stage = (v: unknown): v is number => Number.isInteger(v) && Number(v) >= 1 && Number(v) <= 18;
const stale = () => new WorkforceError('STALE_EVIDENCE_CONFLICT', 409, { reason: 'TASK_EVIDENCE_CHANGED' });
const badSource = () => new WorkforceError('TASK_EVIDENCE_SOURCE_INVALID', 503);

function binding(record: WorkforceCaseRecord) {
  const { case_record_id, engagement_id, active_stage, preparer_uid, reviewer_uid, client_uid } = record;
  if (![case_record_id, engagement_id, preparer_uid, reviewer_uid, client_uid].every(validA10Principal) ||
      !stage(active_stage) || [preparer_uid, reviewer_uid].some(uid => a10ReviewConflict(uid, client_uid)) ||
      a10ReviewConflict(preparer_uid, reviewer_uid))
    throw new WorkforceError('TASK_SCOPE_DENIED', 403);
  return { case_record_id, engagement_id, active_stage, preparer_uid, reviewer_uid, client_uid };
}
const taskScope = (record: WorkforceCaseRecord) => ({ tenantId: record.tenant_id, clientId: record.client_id,
  taxCaseId: record.tax_case_id, taxYear: record.tax_year, workflowStage: record.active_stage });

function normalize(p: Readonly<Record<string, unknown>>, record: WorkforceCaseRecord): Request {
  let proposal: ReturnType<typeof taskProposal>;
  try { proposal = taskProposal(p, taskScope(record), true); }
  catch (error) {
    throw new WorkforceError(error instanceof Error && error.message === 'TASK_TITLE_REQUIRED' ? 'TASK_TITLE_REQUIRED' : 'TASK_INVALID_INPUT', 400);
  }
  return { task_title: proposal.title, due_date: proposal.dueDate,
    ...(p.assignee_role !== undefined ? { assignee_role: proposal.assigneeRole } : {}),
    ...(typeof p.task_kind === 'string' ? { task_kind: p.task_kind } : {}),
    ...(proposal.provenance.workflow_event_id !== null ? { workflow_event_id: proposal.provenance.workflow_event_id } : {}) };
}
function validFacts(f: TaskFacts, record: WorkforceCaseRecord) {
  if (!f || !Array.isArray(f.members) || f.members.length > 2 || !Number.isSafeInteger(f.duplicate_count) || f.duplicate_count < 0)
    throw badSource();
  if (f.event !== null) {
    const e = f.event;
    if (!e || typeof e.event_id !== 'string' || !eventId.test(e.event_id) || !stage(e.to_stage) ||
        !(e.action === 'CREATED' && e.from_stage === null && e.to_stage === 1 ||
          e.action === 'ADVANCED' && stage(e.from_stage) && e.to_stage === e.from_stage + 1 ||
          e.action === 'RETURNED' && stage(e.from_stage) && e.to_stage < e.from_stage))
      throw badSource();
  }
  const roles = new Set<string>();
  for (const m of f.members) {
    if (!m || !validA10Principal(m.uid) || typeof m.role !== 'string' ||
        (m.case_role !== 'preparer' && m.case_role !== 'reviewer') ||
        m.uid !== (m.case_role === 'preparer' ? record.preparer_uid : record.reviewer_uid) || roles.has(m.case_role))
      throw badSource();
    roles.add(m.case_role);
  }
}
function assignment(m: AssignedMember, role: string) {
  if (role === 'preparer' || role === 'accountant') return m.case_role === 'preparer' && m.role === 'accountant';
  if (role === 'reviewer') return m.case_role === 'reviewer' && ['reviewer', 'senior_reviewer'].includes(m.role);
  if (role === 'senior_reviewer') return m.case_role === 'reviewer' && m.role === role;
  // Canonical practice assignment supports accountant preparers and reviewer/senior reviewers.
  // CPA/EA, operations and managers are not made case-assignees by this advisory.
  return false;
}

export async function prepareTaskEvidence(env: WorkforceEnvironment, record: WorkforceCaseRecord, raw: Readonly<Record<string, unknown>>, now: number) {
  if (!Number.isFinite(now)) throw badSource();
  const scopeBinding = binding(record), request = normalize(raw, record);
  const facts = env.loadTaskFacts ? await env.loadTaskFacts(record, { title: request.task_title, kind: request.task_kind ?? null }) : null;
  if (facts !== null) validFacts(facts, record);
  const current = facts?.event?.to_stage === record.active_stage ? facts.event : null;
  const chosen = request.workflow_event_id ?? current?.event_id;
  const verified = Boolean(current && chosen?.toLowerCase() === current.event_id.toLowerCase());
  const proposal = taskProposal({ ...request, ...(chosen !== undefined ? { workflow_event_id: verified ? current!.event_id : chosen } : {}) }, taskScope(record), true);
  const candidates = facts?.members.filter(m => assignment(m, proposal.assigneeRole)) ?? [];
  const selected = candidates.length === 1 ? { uid: candidates[0].uid, case_role: candidates[0].case_role, role: candidates[0].role } : null;
  const duplicateCount = facts?.duplicate_count ?? null;
  const blockers = [
    ...(facts === null ? ['RECORDED_TASK_FACTS_UNAVAILABLE'] : []),
    ...(!verified ? ['CURRENT_STAGE_EVENT_NOT_VERIFIED'] : []),
    ...(!selected ? ['ELIGIBLE_ASSIGNEE_NOT_RECORDED'] : []),
    ...(duplicateCount === null ? ['DUPLICATE_SCREEN_UNAVAILABLE'] : duplicateCount > 0 ? ['ACTIVE_TASK_ALREADY_EXISTS'] : []),
    ...(proposal.dueDate !== null && proposal.dueDate < new Date(now).toISOString().slice(0, 10) ? ['DUE_DATE_IN_PAST'] : []),
  ];
  return {
    task_evidence_version: 1,
    case_binding: scopeBinding, normalized_request: request,
    task_title: proposal.title, assignee_role: proposal.assigneeRole, due_date: proposal.dueDate,
    deduplication_key: proposal.key, provenance: { ...proposal.provenance,
      workflow_event_id: verified ? current!.event_id : proposal.provenance.workflow_event_id, event_verified: verified },
    recorded_stage_event: current, proposed_assignee: selected, active_duplicate_count: duplicateCount,
    recorded_source: facts === null ? 'UNAVAILABLE' : 'CASE_EVENTS_AND_PRACTICE_TASKS',
    approval_blockers: blockers, approval_scope: 'TASK_DRAFT_ONLY', task_persisted_authoritatively: false,
  };
}
export type TaskEvidence = Awaited<ReturnType<typeof prepareTaskEvidence>>;
export const taskFingerprint = (scope: AICaseScope, pins: WorkforceAdvisoryOutput['evidence_pins'], data: unknown, requestedBy: string) =>
  sha256Json({ scope, agent_id: 'A45', pins, requested_by: requestedBy, task: data });

export async function recheckTaskAdvisory(env: WorkforceEnvironment, record: WorkforceCaseRecord, advisory: WorkforceAdvisoryOutput, now: number, approving: boolean) {
  const d = advisory.structured_data;
  if (d.task_evidence_version !== 1 || !d.normalized_request || typeof d.normalized_request !== 'object' || Array.isArray(d.normalized_request) ||
      taskFingerprint(advisory.scope, advisory.evidence_pins, d, advisory.requested_by) !== advisory.evidence_fingerprint)
    throw stale();
  const fresh = await prepareTaskEvidence(env, record, d.normalized_request, now);
  if (sha256Json(fresh) !== sha256Json(d)) throw stale();
  if (approving && fresh.approval_blockers.length) throw new WorkforceError('TASK_APPROVAL_BLOCKED', 409);
}

export async function currentTaskCase(env: WorkforceEnvironment, token: string, actor: WorkforceActor, spec: WorkforceAgentSpec, scope: AICaseScope, expectedStage: number, initial?: WorkforceCaseRecord, reviewerOf?: string) {
  const current = await env.loadCase(actor.tenant_id, scope);
  assertCaseScopeMatch(current, scope, spec.workflow_stages);
  if (current.active_stage !== expectedStage || initial && sha256Json(binding(current)) !== sha256Json(binding(initial))) throw stale();
  assertKillSwitchClear(await env.getKillSwitches(actor.tenant_id), spec.agent_id, current.active_stage, spec.authorized_tools);
  const fresh = await env.verifyActor(token);
  assertActiveActor(fresh);
  if (fresh.uid !== actor.uid || fresh.tenant_id !== actor.tenant_id || fresh.role !== actor.role) throw new WorkforceError('WORKFORCE_AUTHORITY_CHANGED', 403);
  assertRoleAllowed(fresh, spec.allowed_roles);
  if (!await env.isStaffAssigned(fresh, current)) throw new WorkforceError('WORKFORCE_STAFF_ASSIGNMENT_REQUIRED', 403);
  if (reviewerOf !== undefined && (fresh.uid !== current.reviewer_uid ||
      [current.client_uid, current.preparer_uid, reviewerOf].some(uid => !validA10Principal(uid) || a10ReviewConflict(fresh.uid, uid))))
    throw new WorkforceError('WORKFORCE_REVIEWER_ROLE_DENIED', 403);
  return current;
}
