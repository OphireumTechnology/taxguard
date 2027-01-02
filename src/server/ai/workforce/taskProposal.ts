import { createHash } from 'node:crypto';

const reviewTasks = new Map<string, { stages: number[]; roles: string[] }>([
  ['REVIEW_CHECKLIST', { stages: [6, 10], roles: ['reviewer', 'senior_reviewer', 'cpa', 'ea'] }],
  ['FINAL_QC', { stages: [10], roles: ['cpa', 'ea'] }],
  ['NOTICE_REVIEW', { stages: [13, 14], roles: ['cpa', 'ea'] }],
]);

export function taskProposal(p: Readonly<Record<string, unknown>>, scope: {
  tenantId: string; clientId: string; taxCaseId: string; taxYear: number; workflowStage: number;
}, allowMissingEvent = false) {
  const { tenantId, clientId, taxCaseId, taxYear, workflowStage } = scope;
  if (![tenantId, clientId, taxCaseId].every(id => typeof id === 'string' && id.trim()) ||
      !Number.isInteger(taxYear) || taxYear < 1900 || taxYear > 9999 ||
      !Number.isInteger(workflowStage) || workflowStage < 1 || workflowStage > 18)
    throw new Error('TASK_INVALID_SCOPE');
  const raw = p.task_title;
  if (typeof raw !== 'string' || raw.length > 180 || /[\p{C}\p{Zl}\p{Zp}]/u.test(raw))
    throw new Error('TASK_TITLE_REQUIRED');
  const title = raw.trim().replace(/\s+/g, ' ');
  if (title.length < 3) throw new Error('TASK_TITLE_REQUIRED');
  const dueDate = p.due_date ?? null;
  if (dueDate !== null && (typeof dueDate !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
      !Number.isFinite(Date.parse(dueDate)) || new Date(dueDate).toISOString().slice(0, 10) !== dueDate))
    throw new Error('TASK_INVALID_DATE');
  const kind = p.task_kind;
  const rule = typeof kind === 'string' ? reviewTasks.get(kind) : undefined;
  if (kind !== undefined && (!rule || !rule.stages.includes(workflowStage) || (!p.workflow_event_id && !allowMissingEvent)))
    throw new Error('TASK_INVALID_RULE');
  const assigneeRole = p.assignee_role === undefined ? (rule ? rule.roles[0] : 'accountant') : p.assignee_role;
  if (typeof assigneeRole !== 'string' || (rule && !rule.roles.includes(assigneeRole)) ||
      !['operations', 'practice_manager', 'accountant', 'preparer', 'reviewer', 'senior_reviewer', 'cpa', 'ea'].includes(assigneeRole))
    throw new Error('TASK_INVALID_ROLE');
  const event = p.workflow_event_id === undefined ? null : p.workflow_event_id;
  if (event !== null && (typeof event !== 'string' || !/^[\w.:-]{1,128}$/.test(event)))
    throw new Error('TASK_INVALID_EVENT');
  // Reassignment and rescheduling revise the same proposal. Event references are advisory.
  const identity = [tenantId, clientId, taxCaseId, taxYear, workflowStage, event, rule ? { task_kind: kind } : title.toLowerCase()];
  const key = 'A45:' + createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  return { title, assigneeRole, dueDate: dueDate as string | null, key, provenance: {
    workflow_stage: workflowStage, workflow_event_id: event as string | null, event_verified: false,
    ...(rule ? { task_kind: kind as string, requires_stage_confirmation: true } : {}),
    assignment_source: p.assignee_role !== undefined ? 'REQUEST' : rule ? 'CATALOG' : 'DEFAULT',
  } };
}
