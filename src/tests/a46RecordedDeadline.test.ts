import { test } from 'vitest';
import assert from 'node:assert/strict';
import { WorkforceDispatcher, getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import { createPerAgentHarness, SCOPE } from './helpers/workforcePerAgentHarness';
import type { RecordedDeadlineFact, RecordedDeadlineSnapshot, WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';

function fixture() {
  const h = createPerAgentHarness(getWorkforceAgentSpec('A46'));
  let now = '2027-01-02T12:00:00.000Z';
  const row = (id: string, due: string, status = 'PENDING'): RecordedDeadlineFact => ({
    ...SCOPE, deadline_id: id, due_at: due + 'T18:00:00.000Z', category: 'estimated_payment',
    authority_type: 'INTERNAL', status, revision: '2027-01-01T00:00:00.000000Z',
  });
  const rows = [row('today', '2027-01-02'), row('past','2027-01-01'), row('near','2027-01-16'),
    row('later','2027-01-17'),row('met','2027-01-01','MET'),row('waived','2027-01-01','WAIVED')];
  h.env.loadDeadlineFacts = async record => {
    assert.equal(record.tax_case_id,SCOPE.tax_case_id);
    assert.equal(record.tenant_id,SCOPE.tenant_id);
    assert.equal(record.client_id,SCOPE.client_id);
    assert.equal(record.tax_year,SCOPE.tax_year);
    return structuredClone(rows);
  };
  const d = new WorkforceDispatcher(h.env, h.store, () => now);
  const input = h.input({idempotency_key:'deadline-evidence-key-1', payload:{as_of_date:'2026-01-01'}});
  const judge = (a: WorkforceAdvisoryOutput, token = 'reviewer', decision: 'ACKNOWLEDGE' | 'ESCALATE' = 'ACKNOWLEDGE') =>
    d.recordHumanDecision(token,{scope:SCOPE,request_id:'deadline-review',advisory_id:a.advisory_id,decision,
      rationale:'Independent synthetic deadline evidence review.',expected_evidence_fingerprint:a.evidence_fingerprint});
  return { h,d,rows,input,judge,setNow:(v:string)=>{now=v;} };
}
const snapshot = (a:WorkforceAdvisoryOutput) => a.structured_data.recorded_deadline_snapshot as RecordedDeadlineSnapshot;

test('A46 classifies exact recorded dates independently of caller calendar, retaining closed records and durable review',async()=>{
  const {h,d,input,judge}=fixture();
  const a=await d.executeAgent('executor',input);
  assert.equal(snapshot(a).as_of_utc_date,'2027-01-02');
  assert.equal(a.structured_data.as_of_date,'2026-01-01');
  assert.equal(a.structured_data.calendar_verified,false);
  assert.deepEqual(Object.fromEntries(snapshot(a).rows.map(r=>[r.deadline_id,r.state])),
    {past:'OVERDUE',met:'MET',waived:'WAIVED',today:'DUE_TODAY',near:'DUE_SOON',later:'UPCOMING'});
  assert.equal(a.structured_data.recorded_alert_count,3);
  assert.equal(a.authoritative_mutation,false);
  assert.equal(a.external_submission_allowed,false);
  assert.equal((await d.executeAgent('executor',input)).advisory_id,a.advisory_id);
  assert.equal(h.store.advisories.size,1);
  await assert.rejects(judge(a,'executor'),{code:'WORKFORCE_MAKER_CHECKER_SELF_REVIEW_DENIED'});
  assert.equal((await judge(a)).decision,'ACKNOWLEDGE');
  assert.equal(h.store.decisions.size,1);
});
test('missing or empty evidence offers only escalation, not acknowledgement',async()=>{
  for(const mode of ['absent','empty','unavailable']){
    const {h,d,input,judge,rows}=fixture();
    if(mode==='absent')delete h.env.loadDeadlineFacts;
    if(mode==='empty')rows.length=0;
    if(mode==='unavailable')h.env.loadDeadlineFacts=async()=>null;
    const a=await d.executeAgent('executor',input);
    assert.deepEqual(a.permitted_decisions,['ESCALATE']);
    await assert.rejects(judge(a),{code:'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED'});
    assert.equal((await judge(a,'reviewer','ESCALATE')).decision,'ESCALATE');
  }
});
test('changed record or UTC date invalidates retry and acknowledgement; escalation remains a review record',async()=>{
  for(const change of ['status','date','revision','day']){
    const {h,d,input,judge,rows,setNow}=fixture();
    const a=await d.executeAgent('executor',input);
    if(change==='status') rows[0]={...rows[0],status:'MET'};
    if(change==='date') rows[0]={...rows[0],due_at:'2027-01-03T00:00:00.000Z'};
    if(change==='revision') rows[0]={...rows[0],revision:'2027-01-01T00:00:00.000001Z'};
    if(change==='day')setNow('2027-01-03T00:00:00.000Z');
    await assert.rejects(d.executeAgent('executor',input),{code:'STALE_EVIDENCE_CONFLICT'});
    await assert.rejects(judge(a),{code:'STALE_EVIDENCE_CONFLICT'});
    assert.equal(h.store.decisions.size,0);
    assert.equal((await judge(a,'reviewer','ESCALATE')).decision,'ESCALATE');
  }
});
test('invalid rows fail closed and unauthorized callers never load records',async()=>{
  for(const bad of [{tenant_id:'foreign'},{client_id:'foreign'},{tax_case_id:'foreign'}, {tax_year:2024},
      {status:'UNKNOWN'},{due_at:'2027-02-30T00:00:00.000Z'},{deadline_id:'past'},{revision:'invalid'}]){
    const {h,d,input,rows}=fixture();rows[0]={...rows[0],...bad};
    await assert.rejects(d.executeAgent('executor',input),{code:'DEADLINE_RECORDED_EVIDENCE_INVALID'});
    assert.equal(h.store.advisories.size,0);
  }
  const {h,d,input}=fixture();let calls=0;h.env.loadDeadlineFacts=async()=>{calls++;return [];};
  for(const who of ['unassigned','other_tenant','suspended'])await assert.rejects(d.executeAgent(who,input));
  assert.equal(calls,0);
});
test('record changed between read and persistence fails claimed job with no advisory',async()=>{
  const {h,d,input,rows}=fixture();let reads=0;
  h.env.loadDeadlineFacts=async()=>reads++===0?structuredClone(rows):[];
  await assert.rejects(d.executeAgent('executor',input),{code:'STALE_EVIDENCE_CONFLICT'});
  assert.equal(h.store.advisories.size,0);
  assert.equal([...h.store.jobs.values()][0].status,'FAILED');
});
test('legacy advisory or removed assignment cannot acknowledge recorded deadline evidence',async()=>{
  const {h,d,input,judge}=fixture();const a=await d.executeAgent('executor',input);
  const old={...a,structured_data:{...a.structured_data,recorded_deadline_snapshot:null}};
  h.store.advisories.set(a.advisory_id,old);
  await assert.rejects(judge(old),{code:'STALE_EVIDENCE_CONFLICT'});
  h.store.advisories.set(a.advisory_id,a);
  const original=h.env.isStaffAssigned;
  h.env.isStaffAssigned=async(actor,record)=>actor.uid==='synthetic_reviewer'?false:original(actor,record);
  await assert.rejects(judge(a),{code:'WORKFORCE_STAFF_ASSIGNMENT_REQUIRED'});
  assert.equal(h.store.decisions.size,0);
});
