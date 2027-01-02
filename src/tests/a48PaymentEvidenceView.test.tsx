import { test, expect } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { A48PaymentEvidenceView, canAcknowledgePaymentEvidence } from '../components/workspace/A48PaymentEvidenceView';

const scope = { tenant_id:'tenant',client_id:'client',tax_case_id:'case',tax_year:2025 };
const sample = {scope,structured_data:{
  recorded_payment_snapshot:{...scope,year_count:1,matching_year:true,selected_invoice_id:'invoice-48',
    invoice:{invoice_id:'invoice-48',status:'PARTIALLY_PAID',currency:'USD',total_cents:1500,paid_cents:1000,balance_cents:500}},
  recorded_reconciliation_blockers:[],recorded_acknowledgement_allowed:true,recorded_net_payment_cents:1000,
  recorded_remaining_balance_cents:500,recorded_refund_cents:550,
}};
test('payment evidence view renders recorded balance, refunds and explicit no-provider verification',()=>{
  expect(canAcknowledgePaymentEvidence(sample)).toBe(true);
  const html=renderToStaticMarkup(<A48PaymentEvidenceView advisory={sample}/>);
  expect(html).toContain('aria-label="Recorded payment reconciliation"');
  expect(html).toContain('550 cents');
  expect(html).toContain('500 cents');
  expect(html).toContain('External settlement, payment posting and refunds are not verified or performed.');
});
test('legacy or foreign-scoped evidence never exposes acknowledgement or foreign invoice',()=>{
  const legacy={scope,structured_data:{recorded_acknowledgement_allowed:true}};
  expect(canAcknowledgePaymentEvidence(legacy)).toBe(false);
  const foreign={...sample,scope:{...scope,tenant_id:'other'}};
  expect(canAcknowledgePaymentEvidence(foreign)).toBe(false);
  const html=renderToStaticMarkup(<A48PaymentEvidenceView advisory={foreign}/>);
  expect(html).not.toContain('invoice-48');
  expect(html).toContain('acknowledgement is unavailable');
});
test('recorded balance drift or blockers suppress acknowledgement',()=>{
  expect(canAcknowledgePaymentEvidence({...sample,structured_data:{...sample.structured_data,recorded_remaining_balance_cents:499}})).toBe(false);
  expect(canAcknowledgePaymentEvidence({...sample,structured_data:{...sample.structured_data,recorded_reconciliation_blockers:['RECORDED_BALANCE_MISMATCH']}})).toBe(false);
});
