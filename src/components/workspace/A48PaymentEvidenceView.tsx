import type { ClientWorkforceAdvisory } from '../../services/aiWorkforceService';

type PaymentAdvisory = Pick<ClientWorkforceAdvisory, 'scope' | 'structured_data'>;
const object = (value:unknown):Record<string,unknown>|null =>
  value !== null && typeof value === 'object' && !Array.isArray(value) ? value as Record<string,unknown> : null;
const integer = (v:unknown):v is number => typeof v === 'number' && Number.isSafeInteger(v);
function invoiceEvidence(advisory:PaymentAdvisory) {
  const s=object(advisory.structured_data.recorded_payment_snapshot), i=object(s?.invoice);
  if (!s || !i || s.tenant_id !== advisory.scope.tenant_id || s.client_id !== advisory.scope.client_id ||
      s.tax_case_id !== advisory.scope.tax_case_id || s.tax_year !== advisory.scope.tax_year ||
      s.year_count !== 1 || s.matching_year !== true || typeof i.invoice_id !== 'string' ||
      i.invoice_id !== s.selected_invoice_id || typeof i.status !== 'string' || typeof i.currency !== 'string' ||
      !/^[A-Z]{3}$/.test(i.currency) || !integer(i.total_cents) || !integer(i.paid_cents) || !integer(i.balance_cents)) return null;
  return i;
}

/** Only a consistent scoped result can offer acknowledgement; the server independently repeats the ledger check. */
export function canAcknowledgePaymentEvidence(advisory:PaymentAdvisory):boolean {
  const i=invoiceEvidence(advisory), d=advisory.structured_data;
  return i !== null && d.recorded_acknowledgement_allowed === true &&
    Array.isArray(d.recorded_reconciliation_blockers) && d.recorded_reconciliation_blockers.length === 0 &&
    integer(d.recorded_net_payment_cents) && d.recorded_net_payment_cents === i.paid_cents &&
    integer(d.recorded_remaining_balance_cents) && d.recorded_remaining_balance_cents === i.balance_cents &&
    integer(d.recorded_refund_cents) && d.recorded_refund_cents >= 0;
}

export function A48PaymentEvidenceView({ advisory }: { advisory: PaymentAdvisory }) {
  const data = advisory.structured_data, invoice = invoiceEvidence(advisory);
  const blockers = Array.isArray(data.recorded_reconciliation_blockers) ?
    data.recorded_reconciliation_blockers.filter((v):v is string=>typeof v === 'string') : [];
  const money = (v:unknown) => integer(v) ? `${v} cents` : 'Unavailable';
  return <section aria-label="Recorded payment reconciliation" className="space-y-2 rounded border border-slate-700 p-3 text-sm">
    <p className="font-semibold">Recorded payment reconciliation</p>
    <p>Internal ledger comparison only. External settlement, payment posting and refunds are not verified or performed.</p>
    {!invoice ? <p>No scoped invoice evidence available for acknowledgement.</p> : <>
      <p>Invoice: {String(invoice.invoice_id)} · {String(invoice.status)} · {String(invoice.currency)}</p>
      <dl className="grid grid-cols-2 gap-2">
        <dt>Invoice total</dt><dd>{money(invoice.total_cents)}</dd>
        <dt>Recorded payment total</dt><dd>{money(data.recorded_net_payment_cents)}</dd>
        <dt>Recorded refunds</dt><dd>{money(data.recorded_refund_cents)}</dd>
        <dt>Calculated balance</dt><dd>{money(data.recorded_remaining_balance_cents)}</dd>
      </dl>
    </>}
    {blockers.length > 0 && <ul className="list-disc pl-5">{blockers.map((b,i)=><li key={i}>{b.replaceAll('_',' ')}</li>)}</ul>}
    {!canAcknowledgePaymentEvidence(advisory) && <p>Return for correction or escalate; acknowledgement is unavailable.</p>}
  </section>;
}
