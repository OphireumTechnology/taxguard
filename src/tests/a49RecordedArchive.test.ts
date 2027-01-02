import {test} from 'vitest';
import assert from 'node:assert/strict';
import {getWorkforceAgentSpec} from '../server/ai/workforce/WorkforceDispatcher';
import type {RecordedArchiveSnapshot} from '../server/ai/workforce/a49RecordedArchive';
import type {WorkforceCaseRecord,WorkforceAdvisoryOutput} from '../server/ai/workforce/contracts';
import {createPerAgentHarness,SCOPE,DOC_2} from './helpers/workforcePerAgentHarness';

const snapshot=(c:WorkforceCaseRecord):RecordedArchiveSnapshot=>({
  ...SCOPE,case_record_id:c.case_record_id,engagement_id:c.engagement_id,active_stage:c.active_stage,case_status:c.status,
  seal:{seal_id:'seal-49',seal_no:1,recorded_sha256:'a'.repeat(64),recomputed_sha256:'a'.repeat(64),item_count:3,actual_item_count:3},
  canonical_check_matches:true,live_sha256:'a'.repeat(64),case_facts_sha256:'c'.repeat(64),live_item_count:3,invalid_live_items:0,open_points:0,
  current_workpapers:1,unapproved_workpapers:0,stale_workpapers:0,current_returns:1,approved_returns:1,
});
const h49=()=>createPerAgentHarness(getWorkforceAgentSpec('A49'));
const claims={signed_engagement_letter:true,final_return_copy:true,signed_form_8879:true,workpaper_index_complete:true,
  audit_trail_sealed:true,workpapers_bundle:true,audit_log_export:true,retention_category:'RETURN'};
const decision=(a:WorkforceAdvisoryOutput,kind:'ACKNOWLEDGE'|'RETURN_FOR_CORRECTION'='ACKNOWLEDGE')=>({
  scope:SCOPE,advisory_id:a.advisory_id,request_id:'archive-decision-49',decision:kind,rationale:'Independent case file metadata review.',
  expected_evidence_fingerprint:a.evidence_fingerprint,
});
test('independent reviewer can acknowledge exact recorded seal metadata only, not caller checklist or archive',async()=>{
  const h=h49();const actors:string[]=[];h.env.loadArchiveFacts=async (c,actor)=>{actors.push(actor.uid);return snapshot(c);};
  const request=h.input({payload:claims,evidence_source_ids:[DOC_2],idempotency_key:'archive-49-run-1'});
  const a=await h.dispatcher.executeAgent('executor',request);
  assert.equal(a.structured_data.recorded_acknowledgement_allowed,true);
  assert.equal(a.structured_data.acknowledgement_scope,'RECORDED_CASE_FILE_ONLY');
  for(const f of ['case_archived','archive_authorized','archive_policy_verified','retention_period_assigned','checklist_claims_verified'])
    assert.equal(a.structured_data[f],false);
  assert.ok(a.permitted_decisions.includes('ACKNOWLEDGE'));
  assert.equal((await h.dispatcher.executeAgent('executor',request)).advisory_id,a.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor',decision(a)));
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer',decision(a))).authoritative_mutation,false);
  assert.ok(actors.includes(a.requested_by));
  assert.ok(actors.some(uid=>uid!==a.requested_by));
});
test('missing, changed, forged or incomplete recorded sources can only be returned for correction',async()=>{
  const h=h49();
  const a=await h.dispatcher.executeAgent('executor',h.input({payload:claims}));
  assert.equal(a.structured_data.recorded_acknowledgement_allowed,false);
  assert.ok(!a.permitted_decisions.includes('ACKNOWLEDGE'));
  h.store.advisories.set(a.advisory_id,{...a,permitted_decisions:['ACKNOWLEDGE','RETURN_FOR_CORRECTION']});
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer',decision(a)),{code:'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED'});
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer',decision(a,'RETURN_FOR_CORRECTION'))).decision,'RETURN_FOR_CORRECTION');
  h.env.loadArchiveFacts=async c=>({...snapshot(c),seal:{...snapshot(c).seal!,recomputed_sha256:'f'.repeat(64)},
    live_sha256:'b'.repeat(64),live_item_count:4,invalid_live_items:1,open_points:1,
    unapproved_workpapers:1,stale_workpapers:1,approved_returns:0});
  const b=await h.dispatcher.executeAgent('executor',h.input({payload:claims}));
  for(const blocker of ['CASE_FILE_SEAL_INTEGRITY_MISMATCH','CASE_FILE_CONTENTS_CHANGED','CASE_FILE_INVALID_ITEM',
    'CASE_OPEN_POINTS','WORKPAPER_REVIEW_INCOMPLETE','WORKPAPER_EVIDENCE_STALE','RETURN_REVIEW_INCOMPLETE'])
    assert.ok((b.structured_data.recorded_archive_blockers as string[]).includes(blocker),blocker);
  assert.ok(!b.permitted_decisions.includes('ACKNOWLEDGE'));
});
test('cross tenant and assignment denied before read; malformed foreign projection fails closed',async()=>{
  const h=h49();let reads=0;h.env.loadArchiveFacts=async c=>{reads++;return {...snapshot(c),client_id:'foreign'};};
  for(const actor of ['other_tenant','unassigned']) await assert.rejects(h.dispatcher.executeAgent(actor,h.input({payload:claims})));
  assert.equal(reads,0);
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload:claims})),{code:'ARCHIVE_RECORDED_EVIDENCE_INVALID'});
  h.env.loadArchiveFacts=async c=>({...snapshot(c),approved_returns:2});
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload:claims})),{code:'ARCHIVE_RECORDED_EVIDENCE_INVALID'});
  assert.equal(h.store.advisories.size,0);
});
test('same item count does not mask replacement; retry and acknowledgement must use current facts',async()=>{
  const h=h49();let rev='c';h.env.loadArchiveFacts=async c=>({...snapshot(c),case_facts_sha256:rev.repeat(64)});
  const request=h.input({payload:claims,idempotency_key:'archive-facts-49'});
  const a=await h.dispatcher.executeAgent('executor',request);rev='d';
  await assert.rejects(h.dispatcher.executeAgent('executor',request),{code:'STALE_EVIDENCE_CONFLICT'});
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer',decision(a)),{code:'STALE_EVIDENCE_CONFLICT'});
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer',decision(a,'RETURN_FOR_CORRECTION'))).decision,'RETURN_FOR_CORRECTION');
  assert.equal(h.store.advisories.size,1);
});
test('mid-execution seal or document change cannot persist a completed result',async()=>{
  const h=h49();let n=0;h.env.loadArchiveFacts=async c=>({...snapshot(c),live_sha256:(++n===1?'a':'d').repeat(64)});
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload:claims,idempotency_key:'archive-race-49'})),{code:'STALE_EVIDENCE_CONFLICT'});
  assert.equal(h.store.advisories.size,0);assert.equal([...h.store.jobs.values()][0].status,'FAILED');
  assert.equal([...h.store.jobs.values()][0].error_code,'STALE_EVIDENCE_CONFLICT');
  const second=h49();second.env.loadArchiveFacts=async c=>snapshot(c);
  const load=second.env.loadEvidence.bind(second.env);let read=0;
  second.env.loadEvidence=async (...args)=>{const items=await load(...args);return ++read===1?items:items.map(item=>({...item,document_status:'RELEASED'}));};
  await assert.rejects(second.dispatcher.executeAgent('executor',second.input({payload:claims,evidence_source_ids:[DOC_2]})),{code:'STALE_EVIDENCE_CONFLICT'});
  assert.equal(second.store.advisories.size,0);
});

test('canonical checker disagreement cannot acknowledge even when local hashes and counts agree',async()=>{
  const h=h49();h.env.loadArchiveFacts=async c=>({...snapshot(c),canonical_check_matches:false});
  const a=await h.dispatcher.executeAgent('executor',h.input({payload:claims}));
  assert.deepEqual(a.structured_data.recorded_archive_blockers,['CASE_FILE_CANONICAL_CHECK_FAILED']);
  assert.ok(!a.permitted_decisions.includes('ACKNOWLEDGE'));
  h.env.loadArchiveFacts=async c=>({...snapshot(c),canonical_check_matches:undefined as unknown as boolean});
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload:claims})),{code:'ARCHIVE_RECORDED_EVIDENCE_INVALID'});
});
