import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { test } from 'vitest';
import assert from 'node:assert/strict';
import { DeadlineEvidenceReview,canAcknowledgeDeadlines } from '../components/workspace/DeadlineEvidenceReview';
import type { ClientWorkforceAdvisory } from '../services/aiWorkforceService';

const fixture=(row: unknown)=>({agent_id:'A46',permitted_decisions:['ESCALATE','ACKNOWLEDGE'],structured_data:{recorded_acknowledgement_allowed:true,recorded_deadline_snapshot:{
  source:'taxguard_deadlines',as_of_utc_date:'2027-01-02',rows:[row]}}}) as unknown as ClientWorkforceAdvisory;
test('A46 shows the recorded source date, obligation and review-only caveat',()=>{
  const a=fixture({deadline_id:'deadline-1',category:'estimated_payment',authority_type:'INTERNAL',
    due_at:'2027-01-02T18:00:00.000Z',recorded_status:'PENDING',days_remaining:0,state:'DUE_TODAY'});
  assert.equal(canAcknowledgeDeadlines(a),true);
  const html=renderToStaticMarkup(<DeadlineEvidenceReview advisory={a}/>);
  assert.match(html,/deadline-1/);assert.match(html,/DUE TODAY/);assert.match(html,/calendar preview is unverified/);
});
test('malformed or absent recorded data hides acknowledgement',()=>{
  const a=fixture({deadline_id:'bad'});
  assert.equal(canAcknowledgeDeadlines(a),false);
  assert.match(renderToStaticMarkup(<DeadlineEvidenceReview advisory={a}/>),/No recorded case deadlines available/);
});
