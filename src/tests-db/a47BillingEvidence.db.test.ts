import { afterAll, beforeAll, expect, test } from 'vitest';
import { pgRpc, startDatabase, type TestDatabase } from './harness';
import { PracticeStore } from '../server/taxguard/practice/practiceStore';
import { CaseStore } from '../server/taxguard/practice/caseStore';
import { PgGovernanceDatabase } from '../server/ai/governance/SqlGovernanceStore';
import { PgWorkforceEnvironment } from '../server/ai/workforce/productionWorkforceEnvironment';
import { SqlWorkforceStore } from '../server/ai/workforce/sqlWorkforceStore';
import { WorkforceDispatcher } from '../server/ai/workforce/WorkforceDispatcher';
import type { AICaseScope } from '../ai/types';

const T='tenantBilling47', C='clientBilling47', Y=2025;
let db:TestDatabase, scope:AICaseScope, eng:string, d:WorkforceDispatcher;
beforeAll(async()=>{
  db=await startDatabase();
  await db.pool.query("INSERT INTO taxguard_tenants(id,name) VALUES ($1,'Billing practice'),('otherBilling47','Other practice')",[T]);
  await db.pool.query("INSERT INTO taxguard_clients(tenant_id,client_id,owner_uid,name,status) VALUES ($1,$2,'billing-client','Synthetic client','active')",[T,C]);
  await db.pool.query(`INSERT INTO taxguard_members(tenant_id,uid,role,status,client_id) VALUES
    ($1,'billing-mgr','practice_manager','active',NULL),($1,'billing-prep','accountant','active',NULL),
    ($1,'billing-review','senior_reviewer','active',NULL),($1,'billing-client','client','active',$2)`,[T,C]);
  const rpc=pgRpc(db.pool), practice=new PracticeStore(rpc);
  eng=(await practice.createEngagement(T,C,'billing-mgr','billing-engagement-1',{title:'Synthetic return',type:'tax_preparation',taxYears:[Y]})).engagementId;
  await practice.setEngagementStatus(T,C,'billing-mgr',eng,'active',1);
  for(const [role,userId] of [['preparer','billing-prep'],['reviewer','billing-review']])
    await practice.assign(T,C,'billing-mgr','billing-assign-'+role,{engagementId:eng,taxYear:Y,role,userId,reason:'Initial assignment'});
  const c=await new CaseStore(rpc).create(T,C,'billing-mgr','billing-case-1',{engagementId:eng,taxYear:Y,returnFamily:'1040'});
  scope={tenant_id:T,client_id:C,tax_case_id:c.caseId,tax_year:Y};
  await db.pool.query("UPDATE taxguard_cases SET active_stage=2 WHERE tenant_id=$1 AND case_id=$2",[T,c.caseId]);
  const database=new PgGovernanceDatabase(db.pool);
  d=new WorkforceDispatcher(new PgWorkforceEnvironment(database,async token=>({tenant_id:T,uid:token})),new SqlWorkforceStore(database));
},240_000);
afterAll(async()=>{await db?.stop();});
const input=(key:string, invoice='billing47-draft')=>({request_id:key,idempotency_key:key,agent_id:'A47' as const,scope,workflow_stage:2,evidence_source_ids:[],
  payload:{invoice_id:invoice,invoice_status:'DRAFT',previously_billed_cents:1000,line_items:[{description:'Synthetic preparation',amount_cents:500}]}});
test('real PostgreSQL scoped invoice projection, audit, immutable invoice and retry conflict',async()=>{
  await db.pool.query(`INSERT INTO taxguard_invoices(id,tenant_id,client_id,engagement_id,invoice_number,status,subtotal,total,balance_due,due_date,created_by)
    VALUES ('billing47-draft',$1,$2,$3,'B47-D','DRAFT',5,5,5,current_date,'billing-prep'),
    ('billing47-issued',$1,$2,$3,'B47-I','ISSUED',9,10,10,current_date,'billing-prep'),
    ('billing47-foreign','otherBilling47',$2,$3,'B47-F','DRAFT',99,99,99,current_date,'billing-prep'),
    ('billing47-other-eng',$1,$2,'different-engagement','B47-E','DRAFT',99,99,99,current_date,'billing-prep'),
    ('billing47-other-client',$1,'different-client',$3,'B47-C','DRAFT',99,99,99,current_date,'billing-prep')`,[T,C,eng]);
  await db.pool.query(`INSERT INTO taxguard_invoice_lines(invoice_id,tenant_id,line_no,service_code,description,amount)
    VALUES ('billing47-draft',$1,1,'PREP','Synthetic preparation',5)`,[T]);
  await expect(d.executeAgent('billing-prep',input('billing-foreign-1','billing47-foreign'))).rejects.toMatchObject({code:'BILLING_RECORDED_INVOICE_NOT_FOUND'});
  const a=await d.executeAgent('billing-prep',input('billing-run-1'));
  expect(a.structured_data.recorded_billing_snapshot).toMatchObject({year_count:1,matching_year:true,invoices:[
    {invoice_id:'billing47-draft',status:'DRAFT',subtotal_cents:500},
    {invoice_id:'billing47-issued',status:'ISSUED',total_cents:1000}],selected_lines:[{service_code:'PREP',amount_cents:500}]});
  expect(a.structured_data.recorded_posted_invoice_total_cents).toBe(1000);
  expect(a.permitted_decisions).toEqual(['REJECT_PROPOSAL','RETURN_FOR_CORRECTION']);
  expect((await d.executeAgent('billing-prep',input('billing-run-1'))).advisory_id).toBe(a.advisory_id);
  const judge={request_id:'billing-decision',scope,advisory_id:a.advisory_id,decision:'RETURN_FOR_CORRECTION' as const,
    rationale:'Independent synthetic billing review.',expected_evidence_fingerprint:a.evidence_fingerprint};
  expect((await d.recordHumanDecision('billing-review',judge)).decision).toBe('RETURN_FOR_CORRECTION');
  expect((await db.pool.query("SELECT status,total::text FROM taxguard_invoices WHERE id='billing47-draft'")).rows)
    .toEqual([{status:'DRAFT',total:'5.00'}]);
  const audit=await db.pool.query("SELECT action FROM taxguard_audit_log WHERE tenant_id=$1 AND metadata->>'advisoryId'=$2 ORDER BY action",[T,a.advisory_id]);
  expect(audit.rows.map(r=>r.action)).toEqual(['AI_WORKFORCE_ADVISORY_RECORDED','AI_WORKFORCE_DECISION_RECORDED']);
  await db.pool.query("UPDATE taxguard_invoices SET status='PENDING_APPROVAL',updated_at=now() WHERE id='billing47-draft'");
  await expect(d.executeAgent('billing-prep',input('billing-run-1'))).rejects.toMatchObject({code:'STALE_EVIDENCE_CONFLICT'});
  await db.pool.query("INSERT INTO taxguard_tax_years(tenant_id,client_id,engagement_id,tax_year) VALUES ($1,$2,$3,2024)",[T,C,eng]);
  const ambiguous=await d.executeAgent('billing-prep',input('billing-run-2'));
  expect(ambiguous.structured_data.recorded_billing_snapshot).toMatchObject({year_count:2,invoices:[],selected_lines:[]});
  expect(ambiguous.structured_data.recorded_billing_blockers).toContain('ENGAGEMENT_TAX_YEAR_AMBIGUOUS');
},60_000);
