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

const T = 'tenantTask45', C = 'clientTask45', Y = 2025;
let db: TestDatabase, practice: PracticeStore, scope: AICaseScope, eng: string, d: WorkforceDispatcher, env: PgWorkforceEnvironment;
beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id,name) VALUES ($1,'Synthetic task practice'),('otherTask45','Other practice')`, [T]);
  await db.pool.query(`INSERT INTO taxguard_clients(tenant_id,client_id,owner_uid,name,status)
    VALUES ($1,$2,'task-client','Synthetic client','active'),('otherTask45','otherClient45','other-owner','Other client','active')`, [T,C]);
  await db.pool.query(`INSERT INTO taxguard_members(tenant_id,uid,role,status,client_id) VALUES
    ($1,'task-mgr','practice_manager','active',NULL),($1,'task-prep','accountant','active',NULL),
    ($1,'task-review','senior_reviewer','active',NULL),($1,'task-client','client','active',$2)`, [T,C]);
  const rpc = pgRpc(db.pool);
  practice = new PracticeStore(rpc);
  eng = (await practice.createEngagement(T,C,'task-mgr','task-engagement-1',{ title:'Synthetic return',type:'tax_preparation',taxYears:[Y] })).engagementId;
  await practice.setEngagementStatus(T,C,'task-mgr',eng,'active',1);
  for (const [role,userId] of [['preparer','task-prep'],['reviewer','task-review']])
    await practice.assign(T,C,'task-mgr','task-assignment-'+role,{ engagementId:eng,taxYear:Y,role,userId,reason:'Initial assignment' });
  const c = await new CaseStore(rpc).create(T,C,'task-mgr','task-case-1',{engagementId:eng,taxYear:Y,returnFamily:'1040'});
  scope = { tenant_id:T,client_id:C,tax_case_id:c.caseId,tax_year:Y };
  const database = new PgGovernanceDatabase(db.pool);
  env = new PgWorkforceEnvironment(database, async token => ({ tenant_id: token === 'foreign' ? 'otherTask45' : T, uid:token }));
  d = new WorkforceDispatcher(env,new SqlWorkforceStore(database));
}, 240_000);
afterAll(async () => { await db?.stop(); });
const inputs = (key: string) => ({ request_id:key,idempotency_key:key,agent_id:'A45' as const,scope,workflow_stage:1,
  evidence_source_ids:[],payload:{ task_title:'Review records' } });
const decision = (a: WorkforceAdvisoryOutput) => d.recordHumanDecision('task-review',{ request_id:'task-review-request',scope,
  advisory_id:a.advisory_id,decision:'APPROVE_PROPOSAL',rationale:'Independent synthetic evidence review.',expected_evidence_fingerprint:a.evidence_fingerprint });
test('real PostgreSQL stage and assignment evidence, duplicate screen, durable audit and draft-only review', async () => {
  const created = await db.pool.query('SELECT event_id FROM taxguard_case_stage_events WHERE tenant_id=$1 AND case_id=$2 AND action=$3',[T,scope.tax_case_id,'CREATED']);
  const record = (await env.loadCase(T,scope))!;
  await expect(env.loadTaskFacts({...record,tenant_id:'otherTask45'},{title:'Review records',kind:null})).rejects.toMatchObject({code:'TASK_SCOPE_CHANGED'});
  const a = await d.executeAgent('task-prep',inputs('task-execute-1'));
  expect(a.structured_data).toMatchObject({ recorded_stage_event:{event_id:created.rows[0].event_id},proposed_assignee:{uid:'task-prep'},active_duplicate_count:0,approval_blockers:[],task_persisted_authoritatively:false });
  expect((await d.executeAgent('task-prep',inputs('task-execute-1'))).advisory_id).toBe(a.advisory_id);
  expect((await decision(a)).decision).toBe('APPROVE_PROPOSAL');
  expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_practice_tasks WHERE tenant_id=$1',[T])).rows[0].n).toBe(0);
  const audit = await db.pool.query(`SELECT action FROM taxguard_audit_log WHERE tenant_id=$1 AND metadata->>'advisoryId'=$2 ORDER BY action`,[T,a.advisory_id]);
  expect(audit.rows.map(r=>r.action)).toEqual(['AI_WORKFORCE_ADVISORY_RECORDED','AI_WORKFORCE_DECISION_RECORDED']);
  const b = await d.executeAgent('task-prep',inputs('task-execute-2'));
  await practice.createTask(T,C,'task-mgr','task-created-1',{ title:'Review records',caseId:scope.tax_case_id,engagementId:eng,taxYear:Y,assignedUserId:'task-prep' });
  await expect(d.executeAgent('task-prep',inputs('task-execute-2'))).rejects.toMatchObject({code:'STALE_EVIDENCE_CONFLICT'});
  await expect(decision(b)).rejects.toMatchObject({code:'STALE_EVIDENCE_CONFLICT'});
  const c = await d.executeAgent('task-prep',inputs('task-execute-3'));
  expect(c.structured_data.active_duplicate_count).toBe(1);
  expect(c.permitted_decisions).toEqual(['REJECT_PROPOSAL']);
  expect((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_practice_tasks WHERE tenant_id=$1',[T])).rows[0].n).toBe(1);
}, 60_000);
