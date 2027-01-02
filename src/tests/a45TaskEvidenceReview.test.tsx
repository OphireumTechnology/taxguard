import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { TaskEvidenceReview, canApproveTask } from '../components/workspace/TaskEvidenceReview';
import type { ClientWorkforceAdvisory } from '../services/aiWorkforceService';
const event = '11111111-1111-4111-8111-111111111111';
const fixture = (patch: Record<string, unknown> = {}) => ({
  agent_id: 'A45', workflow_stage: 1, human_review_required: true, authoritative_mutation: false, external_submission_allowed: false,
  permitted_decisions: ['REJECT_PROPOSAL','APPROVE_PROPOSAL'],
  structured_data: { task_evidence_version: 1, approval_scope: 'TASK_DRAFT_ONLY', task_persisted_authoritatively: false,
    task_title: 'Review records', assignee_role: 'accountant', due_date: null, recorded_source: 'CASE_EVENTS_AND_PRACTICE_TASKS',
    provenance: { event_verified: true, workflow_event_id: event }, recorded_stage_event: { event_id: event, action:'CREATED', to_stage:1 },
    proposed_assignee:{uid:'assigned-user',case_role:'preparer',role:'accountant'}, active_duplicate_count:0,approval_blockers:[],...patch }
}) as unknown as ClientWorkforceAdvisory;
test('A45 card displays provenance and makes draft-only boundary explicit', () => {
  const a = fixture();
  assert.equal(canApproveTask(a),true);
  const html = renderToStaticMarkup(<TaskEvidenceReview advisory={a}/>);
  for (const text of ['Review records','Unscheduled','assigned-user',event,'Approval confirms the draft only']) assert.ok(html.includes(text),text);
});
test('A45 approval control refuses missing or inconsistent facts and server rejection', () => {
  for (const patch of [{task_evidence_version:0},{active_duplicate_count:1},{recorded_stage_event:null},{proposed_assignee:null},
    {provenance:{event_verified:false,workflow_event_id:event}},{approval_blockers:['ACTIVE_TASK_ALREADY_EXISTS']}]) assert.equal(canApproveTask(fixture(patch)),false);
  assert.equal(canApproveTask({...fixture(),permitted_decisions:['REJECT_PROPOSAL']}),false);
  assert.match(renderToStaticMarkup(<TaskEvidenceReview advisory={fixture({active_duplicate_count:1,approval_blockers:['ACTIVE_TASK_ALREADY_EXISTS']})}/>),/matching active task already exists/);
});
