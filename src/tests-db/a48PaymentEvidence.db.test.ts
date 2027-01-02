import { afterAll, beforeAll, expect, test } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { PgGovernanceDatabase } from '../server/ai/governance/SqlGovernanceStore';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';
import type { AICaseScope } from '../ai/types';

const T='tenantPayment48', C='clientPayment48', Y=2025;
let db:TestDatabase, scope:AICaseScope, eng:string, d:WorkforceDispatcher;
beforeAll(async()=>{
  db=await startDatabase();
  await db.pool.query("INSERT INTO taxguard_tenants(id,name) VALUES ($1,'Payment practice'),('otherPayment48','Other practice')",[T]);
  await db.pool.query("INSERT INTO taxguard_clients(tenant_id,client_id,owner_uid,name,status) VALUES ($1,$2,'payment-client','Synthetic client','active')",[T,C]);
  await db.pool.query(`INSERT INTO taxguard_members(tenant_id,uid,role,status,client_id) VALUES
    ($1,'payment-mgr','practice_manager','active',NULL),($1,'payment-prep','accountant','active',NULL),
    ($1,'payment-review','senior_reviewer','active',NULL),($1,'payment-client','client','active',$2)`,[T,C]);
  const rpc=pgRpc(db.pool), practice=new PracticeStore(rpc);
  eng=(await practice.createEngagement(T,C,'payment-mgr','payment-engagement-1',{title:'Synthetic return',type:'tax_preparation',taxYears:[Y]})).engagementId;
  await practice.setEngagementStatus(T,C,'payment-mgr',eng,'active',1);
  for(const [role,userId] of [['preparer','payment-prep'],['reviewer','payment-review']])
    await practice.assign(T,C,'payment-mgr','payment-assign-'+role,{engagementId:eng,taxYear:Y,role,userId,reason:'Initial assignment'});
  const c=await new CaseStore(rpc).create(T,C,'payment-mgr','payment-case-1',{engagementId:eng,taxYear:Y,returnFamily:'1040'});
  scope={tenant_id:T,client_id:C,tax_case_id:c.caseId,tax_year:Y};
  await db.pool.query("UPDATE taxguard_cases SET active_stage=15 WHERE tenant_id=$1 AND case_id=$2",[T,c.caseId]);
  const database=new PgGovernanceDatabase(db.pool);
  d=new WorkforceDispatcher(new PgWorkforceEnvironment(database,async token=>({tenant_id:T,uid:token})),new SqlWorkforceStore(database));
},240_000);
afterAll(async()=>{await db?.stop();});
const input=(key:string, invoice='payment48-invoice')=>({request_id:key,idempotency_key:key,agent_id:'A48' as const,scope,workflow_stage:15,evidence_source_ids:[],payload:{invoice_id:invoice}});
test('real PostgreSQL exact-case payment ledger and refund amounts, immutable audit, stale review and ambiguous year',async()=>{
  await db.pool.query(`INSERT INTO taxguard_invoices(id,tenant_id,client_id,engagement_id,invoice_number,status,subtotal,total,amount_paid,balance_due,due_date,created_by)
    VALUES ('payment48-invoice',$1,$2,$3,'P48-I','PARTIALLY_PAID',15,15,10,5,current_date,'payment-prep'),
    ('payment48-foreign','otherPayment48',$2,$3,'P48-F','ISSUED',99,99,0,99,current_date,'payment-prep'),
    ('payment48-other-eng',$1,$2,'different-engagement','P48-E','ISSUED',99,99,0,99,current_date,'payment-prep'),
    ('payment48-other-client',$1,'different-client',$3,'P48-C','ISSUED',99,99,0,99,current_date,'payment-prep')`,[T,C,eng]);
  await db.pool.query(`INSERT INTO taxguard_invoice_payments(id,tenant_id,invoice_id,client_id,amount,refunded_amount,payment_method,status,recorded_by)
    VALUES ('payment48-partial',$1,'payment48-invoice',$2,12.50,2.50,'CHECK','SETTLED','payment-prep'),
    ('payment48-returned',$1,'payment48-invoice',$2,3,3,'CHECK','REFUNDED','payment-prep'),
    ('payment48-failed',$1,'payment48-invoice',$2,4,0,'CHECK','FAILED','payment-prep'),
    ('payment48-other-invoice',$1,'payment48-other-eng',$2,10,0,'CHECK','SETTLED','payment-prep')`,[T,C]);
  for(const wrong of ['payment48-foreign','payment48-other-eng','payment48-other-client'])
    await expect(d.executeAgent('payment-prep',input('payment-denied-'+wrong,wrong))).rejects.toMatchObject({code:'PAYMENT_RECORDED_INVOICE_NOT_FOUND'});
  const a=await d.executeAgent('payment-prep',input('payment-run-1'));
  expect(a.structured_data.recorded_payment_snapshot).toMatchObject({year_count:1,matching_year:true,invoice:{invoice_id:'payment48-invoice',paid_cents:1000,balance_cents:500},
    payments:[{payment_id:'payment48-failed'},{payment_id:'payment48-partial',refunded_cents:250},{payment_id:'payment48-returned',refunded_cents:300}]});
  expect(a.structured_data.recorded_net_payment_cents).toBe(1000);
  expect(a.structured_data.recorded_refund_cents).toBe(550);
  expect(a.structured_data.recorded_acknowledgement_allowed).toBe(true);
  expect(a.structured_data.external_settlement_verified).toBe(false);
  const judge={request_id:'payment-decision',scope,advisory_id:a.advisory_id,decision:'ACKNOWLEDGE' as const,
    rationale:'Independent synthetic accounting review.',expected_evidence_fingerprint:a.evidence_fingerprint};
  expect((await d.executeAgent('payment-prep',input('payment-run-1'))).advisory_id).toBe(a.advisory_id);
  expect((await d.recordHumanDecision('payment-review',judge)).decision).toBe('ACKNOWLEDGE');
  expect((await db.pool.query("SELECT status,amount_paid::text,balance_due::text FROM taxguard_invoices WHERE id='payment48-invoice'")).rows)
    .toEqual([{status:'PARTIALLY_PAID',amount_paid:'10.00',balance_due:'5.00'}]);
  const audit=await db.pool.query("SELECT action FROM taxguard_audit_log WHERE tenant_id=$1 AND metadata->>'advisoryId'=$2 ORDER BY action",[T,a.advisory_id]);
  expect(audit.rows.map(r=>r.action)).toEqual(['AI_WORKFORCE_ADVISORY_RECORDED','AI_WORKFORCE_DECISION_RECORDED']);
  const second=await d.executeAgent('payment-prep',input('payment-run-2'));
  await db.pool.query("UPDATE taxguard_invoice_payments SET refunded_amount=3 WHERE id='payment48-partial'");
  await expect(d.executeAgent('payment-prep',input('payment-run-2'))).rejects.toMatchObject({code:'STALE_EVIDENCE_CONFLICT'});
  await expect(d.recordHumanDecision('payment-review',{...judge,request_id:'payment-decision-2',advisory_id:second.advisory_id,
    expected_evidence_fingerprint:second.evidence_fingerprint})).rejects.toMatchObject({code:'STALE_EVIDENCE_CONFLICT'});
  const inconsistent=await d.executeAgent('payment-prep',input('payment-run-3'));
  expect(inconsistent.structured_data.recorded_reconciliation_blockers).toContain('RECORDED_PAID_TOTAL_MISMATCH');
  await db.pool.query("INSERT INTO taxguard_tax_years(tenant_id,client_id,engagement_id,tax_year) VALUES ($1,$2,$3,2024)",[T,C,eng]);
  const ambiguous=await d.executeAgent('payment-prep',input('payment-run-4'));
  expect(ambiguous.structured_data.recorded_payment_snapshot).toMatchObject({year_count:2,invoice:null,payments:[]});
  expect(ambiguous.structured_data.recorded_acknowledgement_allowed).toBe(false);
},60_000);
