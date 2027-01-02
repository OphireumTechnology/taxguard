import { WorkforceError, type WorkforceCaseRecord } from './contracts';
import type { reconcilePayments } from './paymentProposal';

export type RecordedPaymentRow = {
  payment_id: string; status: string; amount_cents: number; refunded_cents: number; created_at: string;
};
export type RecordedPaymentInvoice = {
  invoice_id: string; status: string; currency: string; total_cents: number; paid_cents: number;
  balance_cents: number; revision: string;
};
export type RecordedPaymentSnapshot = {
  tenant_id: string; client_id: string; tax_case_id: string; tax_year: number; case_record_id: string;
  engagement_id: string; active_stage: number; case_status: string; engagement_revision: string;
  year_count: number; matching_year: boolean; selected_invoice_id: string; invoice: RecordedPaymentInvoice | null;
  payments: RecordedPaymentRow[];
};
const INVOICE_STATES = ['DRAFT', 'PENDING_APPROVAL', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'PAST_DUE', 'VOID'];
const PAYMENT_STATES = ['SETTLED', 'PENDING', 'FAILED', 'REVERSED', 'REFUNDED'];
const validId = (v: unknown): v is string => typeof v === 'string' && /^[\w.:-]{1,128}$/.test(v);
const cents = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const revision = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(v) && Number.isFinite(Date.parse(v));
const invalid = (): never => { throw new WorkforceError('PAYMENT_RECORDED_EVIDENCE_INVALID', 409); };

export function paymentInvoiceSelection(payload: Readonly<Record<string, unknown>>): string | null {
  if (payload.invoice_id === undefined) return null;
  if (!validId(payload.invoice_id)) throw new WorkforceError('PAYMENT_INVALID_INVOICE_ID', 400);
  return payload.invoice_id;
}

/** Verify server-loaded evidence, not a caller assertion of which case or receipts are in scope. */
export function validatePaymentSnapshot(s: RecordedPaymentSnapshot | null, c: WorkforceCaseRecord, selected: string | null): RecordedPaymentSnapshot | null {
  if (s === null) return null;
  if (selected === null || s.selected_invoice_id !== selected || s.tenant_id !== c.tenant_id ||
      s.client_id !== c.client_id || s.tax_case_id !== c.tax_case_id || s.tax_year !== c.tax_year ||
      s.case_record_id !== c.case_record_id || s.engagement_id !== c.engagement_id || s.active_stage !== c.active_stage ||
      s.case_status !== c.status || !revision(s.engagement_revision) ||
      !Number.isSafeInteger(s.year_count) || s.year_count < 0 || typeof s.matching_year !== 'boolean' ||
      (s.year_count === 0 && s.matching_year) || !Array.isArray(s.payments) || s.payments.length > 500) return invalid();
  const yearScoped = s.year_count === 1 && s.matching_year;
  if (!yearScoped && (s.invoice !== null || s.payments.length !== 0)) return invalid();
  if (yearScoped && s.invoice === null) throw new WorkforceError('PAYMENT_RECORDED_INVOICE_NOT_FOUND', 404);
  const i = s.invoice;
  if (i !== null && (!i || i.invoice_id !== selected || !INVOICE_STATES.includes(i.status) ||
      typeof i.currency !== 'string' || !/^[A-Z]{3}$/.test(i.currency) ||
      !cents(i.total_cents) || !cents(i.paid_cents) || !Number.isSafeInteger(i.balance_cents) || !revision(i.revision))) return invalid();
  const seen = new Set<string>();
  for (const row of s.payments) {
    if (!row || !validId(row.payment_id) || seen.has(row.payment_id) || !PAYMENT_STATES.includes(row.status) ||
        !cents(row.amount_cents) || row.amount_cents === 0 || !cents(row.refunded_cents) ||
        row.refunded_cents > row.amount_cents || !revision(row.created_at)) return invalid();
    seen.add(row.payment_id);
  }
  return {
    tenant_id:s.tenant_id, client_id:s.client_id, tax_case_id:s.tax_case_id, tax_year:s.tax_year,
    case_record_id:s.case_record_id, engagement_id:s.engagement_id, active_stage:s.active_stage, case_status:s.case_status,
    engagement_revision:s.engagement_revision, year_count:s.year_count, matching_year:s.matching_year, selected_invoice_id:selected,
    invoice:i ? { invoice_id:i.invoice_id, status:i.status, currency:i.currency, total_cents:i.total_cents,
      paid_cents:i.paid_cents, balance_cents:i.balance_cents, revision:i.revision } : null,
    payments:s.payments.map(row => ({ payment_id:row.payment_id, status:row.status, amount_cents:row.amount_cents,
      refunded_cents:row.refunded_cents, created_at:row.created_at })).sort((a,b)=>a.payment_id.localeCompare(b.payment_id)),
  };
}

/** Internal billing ledger reconciliation only; never evidence of external settlement or an instruction to post money. */
export function reviewRecordedPayments(s: RecordedPaymentSnapshot | null, preview: ReturnType<typeof reconcilePayments> | null = null,
  payload: Readonly<Record<string, unknown>> = {}) {
  const issues = new Set<string>();
  let net: number | null = null, balance: number | null = null, refunds: number | null = null;
  let state = 'RECORDED_EVIDENCE_REQUIRED';
  if (!s) issues.add('RECORDED_PAYMENT_EVIDENCE_UNAVAILABLE');
  else if (s.year_count !== 1 || !s.matching_year || !s.invoice) issues.add('ENGAGEMENT_TAX_YEAR_AMBIGUOUS');
  else {
    const i = s.invoice;
    let netSum = 0, refundSum = 0;
    for (const row of s.payments) {
      if (row.status === 'SETTLED') {
        if (row.refunded_cents === row.amount_cents) issues.add('RECORDED_PAYMENT_STATUS_MISMATCH');
        netSum += row.amount_cents - row.refunded_cents;
        refundSum += row.refunded_cents;
      } else if (row.status === 'REFUNDED') {
        if (row.refunded_cents !== row.amount_cents) issues.add('RECORDED_PAYMENT_STATUS_MISMATCH');
        refundSum += row.refunded_cents;
      } else {
        if (row.refunded_cents !== 0) issues.add('RECORDED_PAYMENT_STATUS_MISMATCH');
        if (row.status === 'PENDING') issues.add('PENDING_SETTLEMENT_REVIEW');
      }
    }
    if (!cents(netSum) || !cents(refundSum)) issues.add('RECORDED_PAYMENT_SUM_UNSAFE');
    else {
      net = netSum; refunds = refundSum; balance = i.total_cents - net;
      if (net !== i.paid_cents) issues.add('RECORDED_PAID_TOTAL_MISMATCH');
      if (balance !== i.balance_cents) issues.add('RECORDED_BALANCE_MISMATCH');
      if (balance < 0) issues.add('RECORDED_OVERPAYMENT_REVIEW');
      if (!['ISSUED','PARTIALLY_PAID','PAID','PAST_DUE'].includes(i.status)) issues.add('INVOICE_NOT_RECONCILABLE');
      else if ((i.status === 'PAID' && balance !== 0) || (i.status === 'PARTIALLY_PAID' && !(net > 0 && balance > 0)) ||
          (i.status === 'ISSUED' && net !== 0) || (i.status === 'PAST_DUE' && balance <= 0)) issues.add('RECORDED_INVOICE_STATUS_MISMATCH');
      state = balance < 0 ? 'OVERPAYMENT_REVIEW' : balance === 0 ? 'BALANCED' : 'BALANCE_OPEN';
    }
    if (preview) {
      if (preview.invoiceTotal !== i.total_cents || (preview.details.reported_cents !== null && preview.details.reported_cents !== net) ||
          (payload.payments !== undefined && preview.received !== net)) issues.add('CALLER_PAYMENT_TOTAL_MISMATCH');
      if (preview.details.invoice_currency !== null && preview.details.invoice_currency !== i.currency) issues.add('CALLER_CURRENCY_MISMATCH');
      if (Array.isArray(payload.payments)) {
        const rows = new Map(s.payments.map(r=>[r.payment_id,r]));
        if (payload.payments.length !== rows.size || payload.payments.some(p => {
          const r = rows.get(p.payment_id);
          return !r || p.invoice_id !== i.invoice_id || p.status !== r.status || p.amount_cents !== r.amount_cents ||
            (p.refunded_cents ?? 0) !== r.refunded_cents || (p.currency !== undefined && p.currency !== i.currency);
        })) issues.add('CALLER_PAYMENT_ROWS_MISMATCH');
      }
    }
  }
  const blockers = [...issues];
  return { recorded_payment_snapshot:s, recorded_net_payment_cents:net, recorded_refund_cents:refunds,
    recorded_remaining_balance_cents:balance, recorded_reconciliation_state:blockers.length ? 'CORRECTION_REQUIRED' : state,
    recorded_reconciliation_blockers:blockers, recorded_acknowledgement_allowed:!!s?.invoice && blockers.length === 0,
    external_settlement_verified:false };
}
