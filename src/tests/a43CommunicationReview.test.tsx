import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { expect, it } from 'vitest';
import { CommunicationEvidenceReview, canApproveCommunication } from '../components/workspace/CommunicationEvidenceReview';
import { runA43ClientCommunication } from '../server/ai/workforce/batches/batch5PracticeOperations';
import type { ClientWorkforceAdvisory } from '../services/aiWorkforceService';

const scope = { tenant_id: 'firm', client_id: 'client', tax_case_id: 'case', tax_year: 2025 };
const record = { ...scope, case_record_id: 'case-row', engagement_id: 'eng', client_uid: 'client-user',
  preparer_uid: 'staff', reviewer_uid: 'reviewer', active_stage: 3, status: 'ACTIVE',
  stageTwoManifest: { manifestId:'requests-case', manifestVersion:1, engagementId:'eng', clientId:'client', taxYear:2025,
    requirements:[{requirementId:'W2:req',engagementId:'eng',taxYear:2025,requirementLevel:'REQUIRED',status:'MISSING'}] } };
const draft = (payload: Record<string,unknown>) => {
  const result = runA43ClientCommunication({ scope, caseRecord: record, actor: {uid:'staff',tenant_id:'firm',status:'active',role:'ea'} } as never, payload);
  return { agent_id:'A43', structured_data:result.structured_data, scope, workflow_stage:3, human_review_required:true,
    authoritative_mutation:false, external_submission_allowed:false } as unknown as ClientWorkforceAdvisory;
};
it('renders recorded request, safe preview and human confirmation checklist', () => {
  const a = draft({topic:'Internal review',requested_items:['Unverified label'], requirement_ids:['W2:req']});
  const html = renderToStaticMarkup(<CommunicationEvidenceReview advisory={a} />);
  expect(canApproveCommunication(a)).toBe(true);
  expect(html).toContain('W2:req');
  expect(html).toContain('Staff-only requested item notes');
  expect(html).toContain('Approval is for the proposal, not sending');
  expect(String(a.structured_data.draft_message)).not.toContain('Unverified label');
});
it('blocks a typed-only reminder and a damaged or obsolete draft', () => {
  const a = draft({topic:'Reminder',requested_items:['W2']});
  expect(canApproveCommunication(a)).toBe(false);
  expect(renderToStaticMarkup(<CommunicationEvidenceReview advisory={a} />)).toContain('Select exact open request IDs');
  const ready = draft({topic:'Update'});
  expect(canApproveCommunication({...ready,structured_data:{...ready.structured_data,draft_message:'Send a payment'}})).toBe(false);
  expect(renderToStaticMarkup(<CommunicationEvidenceReview advisory={{...ready,structured_data:{...ready.structured_data,communication_schema:'legacy'}}} />)).toContain('older or unverifiable draft');
});
