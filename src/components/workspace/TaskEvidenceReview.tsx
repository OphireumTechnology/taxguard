import React from 'react';
import type { ClientWorkforceAdvisory } from '../../services/aiWorkforceService';

const object = (v: unknown): v is Record<string, unknown> => Boolean(v && typeof v === 'object' && !Array.isArray(v));
const labels: Record<string, string> = {
  RECORDED_TASK_FACTS_UNAVAILABLE: 'Recorded task facts unavailable.',
  CURRENT_STAGE_EVENT_NOT_VERIFIED: 'Current stage entry has not been verified.',
  ELIGIBLE_ASSIGNEE_NOT_RECORDED: 'No eligible case-assigned staff member is recorded.',
  DUPLICATE_SCREEN_UNAVAILABLE: 'Active task search unavailable.',
  ACTIVE_TASK_ALREADY_EXISTS: 'A matching active task already exists.',
  DUE_DATE_IN_PAST: 'Proposed due date has passed.',
};
export function taskEvidenceDetails(adv: ClientWorkforceAdvisory) {
  const d = adv.structured_data;
  if (adv.agent_id !== 'A45' || adv.human_review_required !== true || adv.authoritative_mutation !== false ||
      adv.external_submission_allowed !== false || !object(d) || d.task_evidence_version !== 1 ||
      d.approval_scope !== 'TASK_DRAFT_ONLY' || d.task_persisted_authoritatively !== false ||
      typeof d.task_title !== 'string' || !d.task_title.trim() || typeof d.assignee_role !== 'string' ||
      (d.due_date !== null && (typeof d.due_date !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(d.due_date))) ||
      !object(d.provenance) || typeof d.provenance.event_verified !== 'boolean' ||
      !Array.isArray(d.approval_blockers) || d.approval_blockers.some(b => typeof b !== 'string' || !Object.prototype.hasOwnProperty.call(labels,b)) ||
      !(d.active_duplicate_count === null || typeof d.active_duplicate_count === 'number' && Number.isSafeInteger(d.active_duplicate_count) && d.active_duplicate_count >= 0) ||
      !['CASE_EVENTS_AND_PRACTICE_TASKS','UNAVAILABLE'].includes(String(d.recorded_source))) return null;
  const entry = object(d.recorded_stage_event) && typeof d.recorded_stage_event.event_id === 'string' &&
    /^[a-f0-9-]{36}$/i.test(d.recorded_stage_event.event_id) && d.recorded_stage_event.to_stage === adv.workflow_stage &&
    ['CREATED','ADVANCED','RETURNED'].includes(String(d.recorded_stage_event.action)) ? d.recorded_stage_event : null;
  const assignee = object(d.proposed_assignee) && typeof d.proposed_assignee.uid === 'string' && d.proposed_assignee.uid.length > 0 &&
    ['preparer','reviewer'].includes(String(d.proposed_assignee.case_role)) && typeof d.proposed_assignee.role === 'string' ? d.proposed_assignee : null;
  return { title: d.task_title, role: d.assignee_role, due: d.due_date as string | null,
    entry, assignee, duplicateCount: d.active_duplicate_count as number | null, blockers: d.approval_blockers as string[],
    ready: d.recorded_source === 'CASE_EVENTS_AND_PRACTICE_TASKS' && d.provenance.event_verified === true &&
      entry !== null && d.provenance.workflow_event_id === entry.event_id && assignee !== null &&
      d.active_duplicate_count === 0 && d.approval_blockers.length === 0 };
}
export function canApproveTask(adv: ClientWorkforceAdvisory) {
  return taskEvidenceDetails(adv)?.ready === true && adv.permitted_decisions.includes('APPROVE_PROPOSAL');
}
export function TaskEvidenceReview({ advisory }: { advisory: ClientWorkforceAdvisory }) {
  const data = taskEvidenceDetails(advisory);
  if (!data) return <p role="alert">Recorded task evidence is missing or inconsistent. Rerun the Task Agent before approval.</p>;
  return <section aria-label="Recorded task evidence" className="space-y-2 text-sm">
    <dl className="grid gap-2 sm:grid-cols-2">
      <div><dt>Task draft</dt><dd>{data.title}</dd></div>
      <div><dt>Requested role</dt><dd>{data.role}</dd></div>
      <div><dt>Proposed due date</dt><dd>{data.due ?? 'Unscheduled'}</dd></div>
      <div><dt>Recorded assignee</dt><dd>{data.assignee ? String(data.assignee.uid) + ' (' + String(data.assignee.role) + ')' : 'Not verified'}</dd></div>
      <div><dt>Recorded stage entry</dt><dd>{data.entry ? String(data.entry.action) + ': ' + String(data.entry.event_id) : 'Not verified'}</dd></div>
      <div><dt>Matching active tasks</dt><dd>{data.duplicateCount ?? 'Unavailable'}</dd></div>
    </dl>
    {!canApproveTask(advisory) && <div role="status"><p>Draft approval unavailable.</p><ul className="list-disc pl-5">{data.blockers.map(code => <li key={code}>{labels[code]}</li>)}</ul></div>}
    <p>Approval confirms the draft only. A staff member must create the task separately in Practice Operations; no task is created or assigned here.</p>
  </section>;
}
