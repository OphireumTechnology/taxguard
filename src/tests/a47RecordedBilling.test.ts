import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { RecordedBillingSnapshot } from '../server/ai/workforce/a47RecordedBilling';
import type { WorkforceCaseRecord } from '../server/ai/workforce/contracts';
import { createPerAgentHarness, SCOPE } from './helpers/workforcePerAgentHarness';

const revision = '2027-01-02T00:00:00.123456Z';
const payload = { invoice_id: 'draft', invoice_status: 'DRAFT', previously_billed_cents: 1000,
  line_items: [{description:'Synthetic preparation',charge_id:'fee',amount_cents:500}],
  approved_charges: [{charge_id:'fee',amount_cents:500}], engagement_limit_cents: 1500 };
const snapshot = (c: WorkforceCaseRecord): RecordedBillingSnapshot => ({
  ...SCOPE, case_record_id:c.case_record_id, engagement_id:c.engagement_id, active_stage:c.active_stage,
  case_status:c.status, engagement_status:'active', engagement_revision:revision, year_count:1, matching_year:true,
  selected_invoice_id:'draft', invoices:[
    {invoice_id:'draft',status:'DRAFT',currency:'USD',subtotal_cents:500,total_cents:500,revision},
    {invoice_id:'issued',status:'ISSUED',currency:'USD',subtotal_cents:900,total_cents:1000,revision}],
  selected_lines:[{line_id:'line',service_code:'PREP',amount_cents:500}],
});
const harness = () => createPerAgentHarness(getWorkforceAgentSpec('A47'));

test('records posted totals and draft lines, but caller charges never become approved authority', async () => {
  const h=harness();
  h.env.loadBillingFacts=async c=>snapshot(c);
  const input=h.input({payload,idempotency_key:'billing-run-1'});
  const a=await h.dispatcher.executeAgent('executor',input);
  assert.equal(a.structured_data.recorded_posted_invoice_total_cents,1000);
  assert.equal(a.structured_data.approval_verified,false);
  assert.equal(a.structured_data.billing_approval_allowed,false);
  assert.equal(a.structured_data.exception_referral,true);
  assert.equal(a.structured_data.invoice_issued,false);
  assert.deepEqual(a.structured_data.recorded_billing_blockers,['RECORDED_APPROVED_CHARGES_UNAVAILABLE','RECORDED_FEE_TERMS_UNAVAILABLE']);
  assert.deepEqual(a.permitted_decisions,['REJECT_PROPOSAL','RETURN_FOR_CORRECTION']);
  assert.equal((await h.dispatcher.executeAgent('executor',input)).advisory_id,a.advisory_id);
  const request={scope:SCOPE,advisory_id:a.advisory_id,request_id:'judge-billing',rationale:'Independent synthetic billing review.',
    expected_evidence_fingerprint:a.evidence_fingerprint};
  // Simulate a legacy advisory that erroneously offered approval.
  h.store.advisories.set(a.advisory_id,{...a,permitted_decisions:['APPROVE_PROPOSAL','REJECT_PROPOSAL']});
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer',{...request,decision:'APPROVE_PROPOSAL'}),{code:'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED'});
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer',{...request,decision:'REJECT_PROPOSAL'})).decision,'REJECT_PROPOSAL');
});

test('no records, ambiguous years, and mismatched amounts surface explicit blockers',async()=>{
  const h=harness();
  let a=await h.dispatcher.executeAgent('executor',h.input({payload}));
  assert.equal(a.structured_data.recorded_billing_snapshot,null);
  assert.ok((a.structured_data.recorded_billing_blockers as string[]).includes('RECORDED_BILLING_UNAVAILABLE'));
  h.env.loadBillingFacts=async c=>({...snapshot(c),year_count:2,invoices:[],selected_lines:[]});
  a=await h.dispatcher.executeAgent('executor',h.input({payload}));
  assert.equal(a.structured_data.recorded_posted_invoice_total_cents,null);
  assert.ok((a.structured_data.recorded_billing_blockers as string[]).includes('ENGAGEMENT_TAX_YEAR_AMBIGUOUS'));
  h.env.loadBillingFacts=async c=>snapshot(c);
  a=await h.dispatcher.executeAgent('executor',h.input({payload:{...payload,invoice_status:'PAID',previously_billed_cents:0,
    line_items:[{description:'Synthetic preparation',amount_cents:300}]}}));
  for(const code of ['REPORTED_PRIOR_TOTAL_MISMATCH','REPORTED_INVOICE_STATUS_MISMATCH','PROPOSED_DRAFT_DIFFERS_FROM_RECORDED_LINES'])
    assert.ok((a.structured_data.recorded_billing_blockers as string[]).includes(code));
});

test('denies foreign tenant before reading billing, invalid selection and invalid durable scope',async()=>{
  const h=harness(); let calls=0;
  h.env.loadBillingFacts=async c=>{calls++;return {...snapshot(c),tenant_id:'foreign'};};
  await assert.rejects(h.dispatcher.executeAgent('other_tenant',h.input({payload})));
  assert.equal(calls,0);
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload:{...payload,invoice_id:'bad id'}})),{code:'BILLING_INVALID_INVOICE_ID'});
  assert.equal(calls,0);
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload})),{code:'BILLING_RECORDED_EVIDENCE_INVALID'});
  assert.equal(h.store.advisories.size,0);
  h.env.loadBillingFacts=async c=>({...snapshot(c),invoices:[]});
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload})),{code:'BILLING_RECORDED_INVOICE_NOT_FOUND'});
});

test('changed records cannot replay and a mid-run change cannot save',async()=>{
  const h=harness();let total=1000;
  h.env.loadBillingFacts=async c=>{const s=snapshot(c);s.invoices[1].total_cents=total;return s;};
  const input=h.input({payload,idempotency_key:'billing-retry-1'});
  await h.dispatcher.executeAgent('executor',input);
  total++;
  await assert.rejects(h.dispatcher.executeAgent('executor',input),{code:'STALE_EVIDENCE_CONFLICT'});
  h.env.loadBillingFacts=async c=>{const s=snapshot(c);s.invoices[1].total_cents=total++;return s;};
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload,idempotency_key:'billing-race-1'})),{code:'STALE_EVIDENCE_CONFLICT'});
  assert.equal(h.store.advisories.size,1);
  assert.equal([...h.store.jobs.values()].find(j=>j.idempotency_key==='billing-race-1')?.status,'FAILED');
});
