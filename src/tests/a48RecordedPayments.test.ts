import { test } from 'vitest';
import assert from 'node:assert/strict';
import { getWorkforceAgentSpec } from '../server/ai/workforce/WorkforceDispatcher';
import type { RecordedPaymentSnapshot } from '../server/ai/workforce/a48RecordedPayments';
import type { WorkforceCaseRecord, WorkforceAdvisoryOutput } from '../server/ai/workforce/contracts';
import { createPerAgentHarness, SCOPE } from './helpers/workforcePerAgentHarness';

const stamp='2027-01-02T00:00:00.123456Z';
const snapshot=(c:WorkforceCaseRecord):RecordedPaymentSnapshot=>({
  ...SCOPE,case_record_id:c.case_record_id,engagement_id:c.engagement_id,active_stage:c.active_stage,case_status:c.status,
  engagement_revision:stamp,year_count:1,matching_year:true,selected_invoice_id:'invoice-48',
  invoice:{invoice_id:'invoice-48',status:'PARTIALLY_PAID',currency:'USD',total_cents:1500,paid_cents:1000,balance_cents:500,revision:stamp},
  payments:[{payment_id:'p-partial',status:'SETTLED',amount_cents:1250,refunded_cents:250,created_at:stamp},
    {payment_id:'p-returned',status:'REFUNDED',amount_cents:300,refunded_cents:300,created_at:stamp},
    {payment_id:'p-failed',status:'FAILED',amount_cents:400,refunded_cents:0,created_at:stamp}],
});
const harness=()=>createPerAgentHarness(getWorkforceAgentSpec('A48'));
const payload={invoice_id:'invoice-48'};
const judge=(a:WorkforceAdvisoryOutput,decision:'ACKNOWLEDGE'|'RETURN_FOR_CORRECTION'='ACKNOWLEDGE')=>({
  scope:SCOPE,advisory_id:a.advisory_id,request_id:'payment-review-48',rationale:'Independent synthetic accounting review.',
  expected_evidence_fingerprint:a.evidence_fingerprint,decision,
});
test('selected invoice needs no caller totals; partial and full refunds counted once and ledger acknowledgement is independent',async()=>{
  const h=harness();h.env.loadPaymentFacts=async c=>snapshot(c);
  const request=h.input({payload,idempotency_key:'payment48-run-1'});
  const a=await h.dispatcher.executeAgent('executor',request);
  assert.equal(a.structured_data.recorded_net_payment_cents,1000);
  assert.equal(a.structured_data.recorded_refund_cents,550);
  assert.equal(a.structured_data.recorded_remaining_balance_cents,500);
  assert.equal(a.structured_data.recorded_reconciliation_state,'BALANCE_OPEN');
  assert.equal(a.structured_data.recorded_acknowledgement_allowed,true);
  assert.equal(a.structured_data.external_settlement_verified,false);
  assert.equal(a.structured_data.posted,false);
  assert.equal(a.structured_data.caller_preview_only,false);
  assert.ok(a.permitted_decisions.includes('ACKNOWLEDGE'));
  assert.equal((await h.dispatcher.executeAgent('executor',request)).advisory_id,a.advisory_id);
  await assert.rejects(h.dispatcher.recordHumanDecision('executor',judge(a)));
  const result=await h.dispatcher.recordHumanDecision('reviewer',judge(a));
  assert.equal(result.decision,'ACKNOWLEDGE');
  assert.equal(result.authoritative_mutation,false);
});
test('missing source and ambiguous engagement year cannot be acknowledged, even with identical caller arithmetic',async()=>{
  const h=harness();
  const a=await h.dispatcher.executeAgent('executor',h.input({payload:{...payload,invoice_total_cents:500,payments_received_cents:500}}));
  assert.equal(a.structured_data.recorded_acknowledgement_allowed,false);
  assert.equal(a.structured_data.caller_preview_only,true);
  assert.equal(a.structured_data.settlement_verified,false);
  assert.ok(!a.permitted_decisions.includes('ACKNOWLEDGE'));
  h.store.advisories.set(a.advisory_id,{...a,permitted_decisions:['ACKNOWLEDGE','RETURN_FOR_CORRECTION']});
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer',judge(a)),{code:'WORKFORCE_ADVISORY_DECISION_NOT_PERMITTED'});
  h.env.loadPaymentFacts=async c=>({...snapshot(c),year_count:2,invoice:null,payments:[]});
  const b=await h.dispatcher.executeAgent('executor',h.input({payload}));
  assert.ok((b.structured_data.recorded_reconciliation_blockers as string[]).includes('ENGAGEMENT_TAX_YEAR_AMBIGUOUS'));
  assert.equal(b.structured_data.recorded_net_payment_cents,null);
  assert.equal((await h.dispatcher.recordHumanDecision('reviewer',judge(b,'RETURN_FOR_CORRECTION'))).decision,'RETURN_FOR_CORRECTION');
});
test('ledger inconsistency, pending receipts and conflicting caller rows block acknowledgement',async()=>{
  const h=harness();h.env.loadPaymentFacts=async c=>{
    const s=snapshot(c);s.invoice!.paid_cents=1100;s.invoice!.balance_cents=400;
    s.payments.push({payment_id:'pending',status:'PENDING',amount_cents:500,refunded_cents:0,created_at:stamp});return s;
  };
  const a=await h.dispatcher.executeAgent('executor',h.input({payload:{...payload,invoice_total_cents:1500,payments_received_cents:1500,
    payments:[{...SCOPE,payment_id:'imposter',invoice_id:'invoice-48',amount_cents:1500,status:'SETTLED'}]}}));
  for(const code of ['RECORDED_PAID_TOTAL_MISMATCH','RECORDED_BALANCE_MISMATCH','PENDING_SETTLEMENT_REVIEW','CALLER_PAYMENT_TOTAL_MISMATCH','CALLER_PAYMENT_ROWS_MISMATCH'])
    assert.ok((a.structured_data.recorded_reconciliation_blockers as string[]).includes(code),code);
  assert.equal(a.structured_data.recorded_acknowledgement_allowed,false);
});
test('foreign tenant/assignment denied before read, invalid id and malformed snapshot fail closed',async()=>{
  const h=harness();let reads=0;
  h.env.loadPaymentFacts=async c=>{reads++;return {...snapshot(c),tenant_id:'foreign'};};
  for(const token of ['other_tenant','unassigned']) await assert.rejects(h.dispatcher.executeAgent(token,h.input({payload})));
  assert.equal(reads,0);
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload:{invoice_id:'invalid space'}})),{code:'PAYMENT_INVALID_INVOICE_ID'});
  assert.equal(reads,0);
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload})),{code:'PAYMENT_RECORDED_EVIDENCE_INVALID'});
  h.env.loadPaymentFacts=async c=>({...snapshot(c),invoice:null,payments:[]});
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload})),{code:'PAYMENT_RECORDED_INVOICE_NOT_FOUND'});
  h.env.loadPaymentFacts=async c=>{const s=snapshot(c);s.payments[0].refunded_cents=1251;return s;};
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload})),{code:'PAYMENT_RECORDED_EVIDENCE_INVALID'});
  assert.equal(h.store.advisories.size,0);
});
test('changed ledger cannot replay, receive acknowledgement or persist a mid-run change',async()=>{
  const h=harness();let refunded=250;
  h.env.loadPaymentFacts=async c=>{const s=snapshot(c);s.payments[0].refunded_cents=refunded;return s;};
  const request=h.input({payload,idempotency_key:'payment48-retry-1'});
  const a=await h.dispatcher.executeAgent('executor',request);refunded++;
  await assert.rejects(h.dispatcher.executeAgent('executor',request),{code:'STALE_EVIDENCE_CONFLICT'});
  await assert.rejects(h.dispatcher.recordHumanDecision('reviewer',judge(a)),{code:'STALE_EVIDENCE_CONFLICT'});
  h.env.loadPaymentFacts=async c=>{const s=snapshot(c);s.payments[0].refunded_cents=refunded++;return s;};
  await assert.rejects(h.dispatcher.executeAgent('executor',h.input({payload,idempotency_key:'payment48-race-1'})),{code:'STALE_EVIDENCE_CONFLICT'});
  assert.equal(h.store.advisories.size,1);
  assert.equal([...h.store.jobs.values()].find(j=>j.idempotency_key==='payment48-race-1')?.status,'FAILED');
});

test('caller-supplied recorded data is ignored, and unsafe aggregate/overpayment never becomes an acknowledgement',async()=>{
  const h=harness();
  const fake=await h.dispatcher.executeAgent('executor',h.input({payload:{...payload,
    recorded_acknowledgement_allowed:true,recorded_payment_snapshot:{invoice:{invoice_id:'invoice-48'}}}}));
  assert.equal(fake.structured_data.recorded_acknowledgement_allowed,false);
  assert.equal(fake.structured_data.recorded_payment_snapshot,null);
  h.env.loadPaymentFacts=async c=>{const s=snapshot(c);s.payments=[
    {payment_id:'huge1',status:'SETTLED',amount_cents:Number.MAX_SAFE_INTEGER,refunded_cents:0,created_at:stamp},
    {payment_id:'huge2',status:'SETTLED',amount_cents:1,refunded_cents:0,created_at:stamp}];return s;};
  const huge=await h.dispatcher.executeAgent('executor',h.input({payload}));
  assert.ok((huge.structured_data.recorded_reconciliation_blockers as string[]).includes('RECORDED_PAYMENT_SUM_UNSAFE'));
  assert.equal(huge.structured_data.recorded_net_payment_cents,null);
  h.env.loadPaymentFacts=async c=>{const s=snapshot(c);s.payments[0].amount_cents=2000;return s;};
  const over=await h.dispatcher.executeAgent('executor',h.input({payload}));
  assert.ok((over.structured_data.recorded_reconciliation_blockers as string[]).includes('RECORDED_OVERPAYMENT_REVIEW'));
  assert.equal(over.structured_data.recorded_acknowledgement_allowed,false);
});
