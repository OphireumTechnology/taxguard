import { afterAll, beforeAll, test } from 'vitest';
import assert from 'node:assert/strict';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { PgGovernanceDatabase } from '../server/ai/governance/SqlGovernanceStore';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';
import type { AICaseScope } from '../ai/types';

let db: TestDatabase, scope: AICaseScope, env: PgWorkforceEnvironment, dispatcher: WorkforceDispatcher;
const tenant='a44SyntheticTenant', foreign='a44ForeignTenant', client='a44Client', prep='a44-prep', reviewer='a44-reviewer', manager='a44-manager';
const base = Date.now() + 5 * 24 * 3_600_000;
const at = (h: number) => new Date(base + h * 3_600_000).toISOString();
async function insert(i: number, t: string, c: string, staff: string | null, h: number, status = 'REQUESTED') {
  await db.pool.query(`INSERT INTO taxguard_appointments(tenant_id, appointment_id, client_id, staff_uid, category, mode, status,
    title, starts_at, ends_at, timezone, created_by, created_by_role, updated_by, cancel_reason)
    VALUES ($1,$2,$3,$4,'CONSULTATION','PHONE',$5,'Synthetic appointment',$6,$7,'UTC',$8,'practice_manager',$8,$9)`,
    [t, 'apt_' + i.toString(16).padStart(32,'0'), c, staff, status, at(h), at(h+1), manager, status==='CANCELLED'?'Synthetic cancellation':null]);
}
beforeAll(async () => {
  db = await startDatabase();
  await db.pool.query(`INSERT INTO taxguard_tenants(id,name) VALUES ($1,'Synthetic appointment evidence'),($2,'Other tenant');
    `, [tenant, foreign]);
  await db.pool.query(`INSERT INTO taxguard_clients(tenant_id,client_id,owner_uid,name,status) VALUES
    ($1,$2,'a44-owner','Synthetic Client','active'),($1,'a44OtherClient','a44-other-owner','Other Client','active'),
    ($3,'a44ForeignClient','a44-foreign-owner','Foreign Client','active')`, [tenant, client, foreign]);
  await db.pool.query(`INSERT INTO taxguard_members(tenant_id,uid,role,status,client_id) VALUES
    ($1,$2,'accountant','active',NULL),($1,$3,'senior_reviewer','active',NULL),($1,$4,'practice_manager','active',NULL),
    ($1,'a44-owner','client','active',$5),($6,$2,'accountant','active',NULL)`, [tenant,prep,reviewer,manager,client,foreign]);
  const rpc = pgRpc(db.pool), practice = new PracticeStore(rpc);
  const engagement = (await practice.createEngagement(tenant,client,manager,'a44-engagement-key',{
    title:'Synthetic return',type:'tax_preparation',taxYears:[2025]})).engagementId;
  await practice.setEngagementStatus(tenant,client,manager,engagement,'active',1);
  await practice.assign(tenant,client,manager,'a44-assign-prep',{engagementId:engagement,taxYear:2025,role:'preparer',userId:prep,reason:'Synthetic staffing'});
  await practice.assign(tenant,client,manager,'a44-assign-review',{engagementId:engagement,taxYear:2025,role:'reviewer',userId:reviewer,reason:'Synthetic staffing'});
  scope = { tenant_id:tenant,client_id:client,tax_case_id:(await new CaseStore(rpc).create(tenant,client,manager,'a44-case-key',
    {engagementId:engagement,taxYear:2025,returnFamily:'1040'})).caseId,tax_year:2025 };
  await db.pool.query('UPDATE taxguard_cases SET active_stage=1 WHERE tenant_id=$1 AND case_id=$2',[tenant,scope.tax_case_id]);
  const sql = new PgGovernanceDatabase(db.pool);
  env = new PgWorkforceEnvironment(sql,async token=>({tenant_id:tenant,uid:token}));
  dispatcher = new WorkforceDispatcher(env,new SqlWorkforceStore(sql));
  await insert(1,tenant,'a44OtherClient',prep,0,'CONFIRMED');
  await insert(2,tenant,client,null,2);
  await insert(3,foreign,'a44ForeignClient',prep,4,'CONFIRMED');
  await insert(4,tenant,client,null,6,'CANCELLED');
},240_000);
afterAll(async()=>{await db?.stop();});

test('real PostgreSQL screens staff and client busy, excludes other tenant and cancelled rows, binds durable reviewer approval', async()=>{
  const record = await env.loadCase(tenant,scope); assert.ok(record);
  const windows = [0,2,4,6].map(h=>({start:at(h),end:at(h+0.5)}));
  assert.deepEqual(await env.loadAppointmentConflicts(record,windows),[true,true,false,false]);
  await assert.rejects(env.loadAppointmentConflicts({...record,client_id:'a44OtherClient'},windows),{code:'APPOINTMENT_SCOPE_CHANGED'});
  const run = { request_id:'a44-db-run',idempotency_key:'a44-db-idempotent',agent_id:'A44' as const,scope,workflow_stage:1,evidence_source_ids:[],
    payload:{preferred_slots_iso:[0,2,4,6].map(at),free_windows:[{start:at(-1),end:at(8)}],duration_minutes:30} };
  const original = await dispatcher.executeAgent(prep,run);
  assert.deepEqual(original.structured_data.candidate_slots,[at(4),at(6)]);
  assert.equal(original.structured_data.availability_verified,false);
  assert.equal((await dispatcher.executeAgent(prep,run)).advisory_id,original.advisory_id);
  await insert(5,tenant,'a44OtherClient',prep,4,'CONFIRMED');
  await assert.rejects(dispatcher.executeAgent(prep,run),{code:'STALE_EVIDENCE_CONFLICT'});
  const review = (a: typeof original) => dispatcher.recordHumanDecision(reviewer,{request_id:'a44-db-review',scope,advisory_id:a.advisory_id,
    expected_evidence_fingerprint:a.evidence_fingerprint,decision:'APPROVE_PROPOSAL',rationale:'Independent review of recorded appointment conflicts.'});
  await assert.rejects(review(original),{code:'STALE_EVIDENCE_CONFLICT'});
  const fresh = await dispatcher.executeAgent(prep,{...run,idempotency_key:'a44-db-fresh'});
  assert.deepEqual(fresh.structured_data.candidate_slots,[at(6)]);
  const decision = await review(fresh);
  assert.equal(decision.authoritative_mutation,false);
  assert.equal((await db.pool.query('SELECT count(*)::int AS n FROM taxguard_appointments WHERE tenant_id=$1',[tenant])).rows[0].n,4);
});
