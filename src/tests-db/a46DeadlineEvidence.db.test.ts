import { afterAll, beforeAll, expect, test } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { PgGovernanceDatabase } from '../server/ai/governance/SqlGovernanceStore';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';
import type { AICaseScope } from '../ai/types';
import type { WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';

const T='tenantDeadline46', C='clientDeadline46', Y=2025;
let db:TestDatabase, practice:PracticeStore, scope:AICaseScope, d:WorkforceDispatcher, env:PgWorkforceEnvironment;
beforeAll(async()=>{
  db=await startDatabase();
  await db.pool.query("INSERT INTO taxguard_tenants(id,name) VALUES ($1,'Deadline practice'),('otherDeadline46','Other practice')",[T]);
  await db.pool.query("INSERT INTO taxguard_clients(tenant_id,client_id,owner_uid,name,status) VALUES ($1,$2,'deadline-client','Synthetic client','active')",[T,C]);
  await db.pool.query(`INSERT INTO taxguard_members(tenant_id,uid,role,status,client_id) VALUES
    ($1,'deadline-mgr','practice_manager','active',NULL),($1,'deadline-prep','accountant','active',NULL),
    ($1,'deadline-review','senior_reviewer','active',NULL),($1,'deadline-client','client','active',$2)`,[T,C]);
  const rpc=pgRpc(db.pool);practice=new PracticeStore(rpc);
  const eng=(await practice.createEngagement(T,C,'deadline-mgr','deadline-engagement-1',{title:'Synthetic return',type:'tax_preparation',taxYears:[Y]})).engagementId;
  await practice.setEngagementStatus(T,C,'deadline-mgr',eng,'active',1);
  for(const [role,userId] of [['preparer','deadline-prep'],['reviewer','deadline-review']])
    await practice.assign(T,C,'deadline-mgr','deadline-assign-'+role,{engagementId:eng,taxYear:Y,role,userId,reason:'Initial assignment'});
  const c=await new CaseStore(rpc).create(T,C,'deadline-mgr','deadline-case-1',{engagementId:eng,taxYear:Y,returnFamily:'1040'});
  scope={tenant_id:T,client_id:C,tax_case_id:c.caseId,tax_year:Y};
  const database=new PgGovernanceDatabase(db.pool);
  env=new PgWorkforceEnvironment(database,async token=>({tenant_id:T,uid:token}));
  d=new WorkforceDispatcher(env,new SqlWorkforceStore(database),()=> '2027-01-02T12:00:00.000Z');
},240_000);
afterAll(async()=>{await db?.stop();});
const input=(key:string)=>({request_id:key,idempotency_key:key,agent_id:'A46' as const,scope,workflow_stage:1,evidence_source_ids:[],payload:{}});
const judge=(a:WorkforceAdvisoryOutput)=>d.recordHumanDecision('deadline-review',{request_id:'deadline-decision',scope,
  advisory_id:a.advisory_id,decision:'ACKNOWLEDGE',rationale:'Independent synthetic deadline review.',expected_evidence_fingerprint:a.evidence_fingerprint});
test('real PostgreSQL exact-case deadline records, audit, stale evidence and read-only decision',async()=>{
  const empty=await d.executeAgent('deadline-prep',input('deadline-empty-1'));
  expect(empty.permitted_decisions).toEqual(['ESCALATE']);
  const created=await practice.addDeadline(T,C,'deadline-mgr','deadline-created-1',{title:'Synthetic payment follow-up',
    category:'estimated_payment',authorityType:'INTERNAL',dueDate:'2027-01-03T00:00:00Z',caseId:scope.tax_case_id,taxYear:Y});
  await db.pool.query(`INSERT INTO taxguard_deadlines(id,tenant_id,client_id,case_id,tax_year,category,title,due_date)
    VALUES ('foreign-deadline','otherDeadline46',$2,$3,$4,'review','Foreign',now()),
    ('wrong-year-deadline',$1,$2,$3,$4::int-1,'review','Other year',now()),
    ('wrong-case-deadline',$1,$2,'different-case',$4,'review','Other case',now()),
    ('wrong-client-deadline',$1,'different-client',$3,$4,'review','Other client',now())`,[T,C,scope.tax_case_id,Y]);
  expect((await env.loadDeadlineFacts((await env.loadCase(T,scope))!))?.map(x=>x.deadline_id)).toEqual([created.deadlineId]);
  const a=await d.executeAgent('deadline-prep',input('deadline-run-1'));
  expect(a.structured_data.recorded_deadline_snapshot).toMatchObject({source:'taxguard_deadlines',rows:[{
    deadline_id:created.deadlineId,state:'DUE_SOON',days_remaining:1,recorded_status:'PENDING'}]});
  expect((await d.executeAgent('deadline-prep',input('deadline-run-1'))).advisory_id).toBe(a.advisory_id);
  expect((await judge(a)).decision).toBe('ACKNOWLEDGE');
  expect((await db.pool.query('SELECT status,escalation_level FROM taxguard_deadlines WHERE id=$1',[created.deadlineId])).rows)
    .toEqual([{status:'PENDING',escalation_level:0}]);
  const audit=await db.pool.query("SELECT action FROM taxguard_audit_log WHERE tenant_id=$1 AND metadata->>'advisoryId'=$2 ORDER BY action",[T,a.advisory_id]);
  expect(audit.rows.map(r=>r.action)).toEqual(['AI_WORKFORCE_ADVISORY_RECORDED','AI_WORKFORCE_DECISION_RECORDED']);
  const old=await d.executeAgent('deadline-prep',input('deadline-run-2'));
  await practice.resolveDeadline(T,C,'deadline-mgr',created.deadlineId,'MET','Synthetic completion');
  await expect(d.executeAgent('deadline-prep',input('deadline-run-2'))).rejects.toMatchObject({code:'STALE_EVIDENCE_CONFLICT'});
  await expect(judge(old)).rejects.toMatchObject({code:'STALE_EVIDENCE_CONFLICT'});
  const fresh=await d.executeAgent('deadline-prep',input('deadline-run-3'));
  expect(fresh.structured_data.recorded_deadline_snapshot).toMatchObject({rows:[{state:'MET'}]});
},60_000);
