import {afterAll,beforeAll,expect,test} from 'vitest';
import {pgRpc,startDatabase,type TestDatabase} from './harness';
import {PracticeStore} from '../server/taxguard/practice/practiceStore';
import {CaseStore} from '../server/taxguard/practice/caseStore';
import {PgGovernanceDatabase} from '../server/ai/governance/SqlGovernanceStore';
import {PgWorkforceEnvironment} from '../server/ai/workforce/productionWorkforceEnvironment';
import {SqlWorkforceStore} from '../server/ai/workforce/sqlWorkforceStore';
import {WorkforceDispatcher} from '../server/ai/workforce/WorkforceDispatcher';
import {listAuthorizedCaseDocuments} from '../server/ai/workforce/caseDocuments';
import type {AICaseScope} from '../ai/types';
const T='archive49Tenant',C='archive49Client',Y=2025;
let db:TestDatabase,scope:AICaseScope,env:PgWorkforceEnvironment,d:WorkforceDispatcher,eng:string;
const doc=async(id:string,hash:string)=>db.pool.query(`INSERT INTO taxguard_documents(document_id,tenant_id,client_id,engagement_id,tax_year,case_id,
 version,hash,mime_type,file_name,status,quarantine_status,created_by)
 VALUES ($1,$2,$3,$4,$5,$6,1,$7,'application/pdf',$8,'VERIFIED','CLEAN','archive-client')`,
 [id,T,C,eng,Y,scope.tax_case_id,hash.repeat(64),`${id}.pdf`]);
beforeAll(async()=>{
  db=await startDatabase();
  await db.pool.query("INSERT INTO taxguard_tenants(id,name) VALUES ($1,'Archive practice'),('foreignArchive49','Foreign practice')",[T]);
  await db.pool.query("INSERT INTO taxguard_clients(tenant_id,client_id,owner_uid,name,status) VALUES ($1,$2,'archive-client','Synthetic client','active')",[T,C]);
  await db.pool.query(`INSERT INTO taxguard_members(tenant_id,uid,role,status,client_id) VALUES
    ($1,'archive-mgr','practice_manager','active',NULL),($1,'archive-prep','accountant','active',NULL),
    ($1,'archive-review','reviewer','active',NULL),($1,'archive-out','accountant','active',NULL),
    ($1,'archive-client','client','active',$2),('foreignArchive49','foreign','accountant','active',NULL)`,[T,C]);
  const rpc=pgRpc(db.pool),practice=new PracticeStore(rpc);
  eng=(await practice.createEngagement(T,C,'archive-mgr','archive49-engagement',{title:'Synthetic archive case',type:'tax_preparation',taxYears:[Y]})).engagementId;
  await practice.setEngagementStatus(T,C,'archive-mgr',eng,'active',1);
  for(const [role,userId] of [['preparer','archive-prep'],['reviewer','archive-review']])
    await practice.assign(T,C,'archive-mgr','archive49-assign-'+role,{engagementId:eng,taxYear:Y,role,userId,reason:'Initial assignment'});
  const c=await new CaseStore(rpc).create(T,C,'archive-mgr','archive49-case',{engagementId:eng,taxYear:Y,returnFamily:'1040'});
  scope={tenant_id:T,client_id:C,tax_case_id:c.caseId,tax_year:Y};
  await db.pool.query('UPDATE taxguard_cases SET active_stage=16 WHERE tenant_id=$1 AND case_id=$2',[T,c.caseId]);
  await doc('archive49-document','a');
  const database=new PgGovernanceDatabase(db.pool);
  env=new PgWorkforceEnvironment(database,async token=>({tenant_id:token==='foreign'?'foreignArchive49':T,uid:token}));
  d=new WorkforceDispatcher(env,new SqlWorkforceStore(database));
},240_000);
afterAll(async()=>{await db?.stop();});
test('actual seal digest, new additions and open review metadata are scoped, durable and never archive the case',async()=>{
  const choices=await listAuthorizedCaseDocuments(env,'archive-prep',scope);
  const input=(key:string)=>({request_id:key,idempotency_key:key,agent_id:'A49' as const,scope,workflow_stage:16,
    evidence_source_ids:[choices[0].source_id],payload:{audit_trail_sealed:true,retention_category:'RETURN'}});
  await expect(d.executeAgent('archive-out',input('archive49-denied'))).rejects.toMatchObject({code:'WORKFORCE_STAFF_ASSIGNMENT_REQUIRED'});
  await expect(d.executeAgent('foreign',input('archive49-foreign'))).rejects.toMatchObject({code:'WORKFORCE_CROSS_TENANT_DENIED'});
  const missing=await d.executeAgent('archive-prep',input('archive49-missing'));
  expect(missing.structured_data.recorded_archive_blockers).toContain('CASE_FILE_SEAL_MISSING');
  // Use the existing human-only file seal, not a caller-supplied checksum.
  const sealed=(await db.pool.query("SELECT public.taxguard_case_file_seal($1,$2,'archive-review') AS result",[T,scope.tax_case_id])).rows[0].result;
  const checked=await d.executeAgent('archive-prep',input('archive49-recorded'));
  expect(checked.structured_data.recorded_archive_snapshot).toMatchObject({tenant_id:T,client_id:C,tax_case_id:scope.tax_case_id,tax_year:Y,
    seal:{seal_id:sealed.sealId,recorded_sha256:sealed.sha256,recomputed_sha256:sealed.sha256,item_count:1,actual_item_count:1},
    canonical_check_matches:true,live_sha256:sealed.sha256,live_item_count:1,current_workpapers:0,current_returns:0,open_points:0});
  expect(checked.structured_data.recorded_archive_blockers).toEqual(['WORKPAPER_REVIEW_INCOMPLETE','RETURN_REVIEW_INCOMPLETE']);
  expect(checked.permitted_decisions).not.toContain('ACKNOWLEDGE');
  const review={request_id:'archive49-decision',scope,advisory_id:checked.advisory_id,expected_evidence_fingerprint:checked.evidence_fingerprint,
    rationale:'Independent synthetic case review.',decision:'RETURN_FOR_CORRECTION' as const};
  expect((await d.recordHumanDecision('archive-review',review)).authoritative_mutation).toBe(false);
  const audit=await db.pool.query("SELECT action FROM taxguard_audit_log WHERE tenant_id=$1 AND metadata->>'advisoryId'=$2 ORDER BY action",[T,checked.advisory_id]);
  expect(audit.rows.map(r=>r.action)).toEqual(['AI_WORKFORCE_ADVISORY_RECORDED','AI_WORKFORCE_DECISION_RECORDED']);
  // A draft paper and an open point are not necessarily in the sealed file; the independent facts digest still changes.
  await db.pool.query("SELECT public.taxguard_case_workpaper_create($1,'archive-prep',$2,$3::jsonb)",[T,scope.tax_case_id,JSON.stringify({
    title:'Synthetic review',purpose:'Check the synthetic return inputs.',workDone:'Compared the synthetic document evidence.',
    conclusion:'Needs independent review.',sources:['document:archive49-document']})]);
  const draft=await d.executeAgent('archive-prep',input('archive49-draft'));
  expect(draft.structured_data.recorded_archive_snapshot).toMatchObject({current_workpapers:1,unapproved_workpapers:1,live_sha256:sealed.sha256});
  await db.pool.query("SELECT public.taxguard_case_exception_open($1,$2,'archive-prep',$3::uuid,$4::jsonb)",
    [T,scope.tax_case_id,'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaa49',JSON.stringify({kind:'OTHER',summary:'Synthetic unresolved archive point'})]);
  await doc('archive49-added','b');
  await expect(d.executeAgent('archive-prep',input('archive49-recorded'))).rejects.toMatchObject({code:'STALE_EVIDENCE_CONFLICT'});
  const changed=await d.executeAgent('archive-prep',input('archive49-added-run'));
  expect(changed.structured_data.recorded_archive_blockers).toContain('CASE_FILE_CONTENTS_CHANGED');
  expect(changed.structured_data.recorded_archive_blockers).toContain('CASE_OPEN_POINTS');
  expect(changed.structured_data.recorded_archive_snapshot).toMatchObject({canonical_check_matches:false,open_points:1,current_workpapers:1,unapproved_workpapers:1,live_item_count:2});
  expect(changed.structured_data.case_archived).toBe(false);
  expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_case_file_seals WHERE tenant_id=$1 AND case_id=$2',[T,scope.tax_case_id])).rows[0].n).toBe(1);
});
