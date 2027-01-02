import { WorkforceError, type WorkforceCaseRecord } from './contracts';
import type { billingDraft } from './billingDraft';

export type RecordedInvoice = {
  invoice_id: string; status: string; currency: string; subtotal_cents: number;
  total_cents: number; revision: string;
};
export type RecordedInvoiceLine = { line_id: string; service_code: string; amount_cents: number };
export type RecordedBillingSnapshot = {
  case_record_id: string; tenant_id: string; client_id: string; tax_case_id: string; tax_year: number;
  engagement_id: string; active_stage: number; case_status: string;
  engagement_status: string; engagement_revision: string; year_count: number; matching_year: boolean;
  invoices: RecordedInvoice[]; selected_invoice_id: string | null; selected_lines: RecordedInvoiceLine[];
};
const STATES = ['DRAFT', 'PENDING_APPROVAL', 'ISSUED', 'PARTIALLY_PAID', 'PAID', 'PAST_DUE', 'VOID'];
const POSTED = ['ISSUED', 'PARTIALLY_PAID', 'PAID', 'PAST_DUE'];
const id = (v: unknown): v is string => typeof v === 'string' && /^[\w.:-]{1,128}$/.test(v);
const cents = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
const revision = (v: unknown): v is string => typeof v === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}Z$/.test(v) && Number.isFinite(Date.parse(v));
const invalid = (): never => { throw new WorkforceError('BILLING_RECORDED_EVIDENCE_INVALID', 409); };

export function billingInvoiceSelection(payload: Readonly<Record<string, unknown>>): string | null {
  if (payload.invoice_id === undefined) return null;
  if (!id(payload.invoice_id)) throw new WorkforceError('BILLING_INVALID_INVOICE_ID', 400);
  return payload.invoice_id;
}

/** Only a server-loaded projection may enter the advisory. Multi-year engagement records have no invoice year key. */
export function validateBillingSnapshot(snapshot: RecordedBillingSnapshot | null, record: WorkforceCaseRecord, selected: string | null): RecordedBillingSnapshot | null {
  if (snapshot === null) return null;
  if (snapshot.tenant_id !== record.tenant_id || snapshot.client_id !== record.client_id ||
      snapshot.tax_case_id !== record.tax_case_id || snapshot.tax_year !== record.tax_year ||
      snapshot.case_record_id !== record.case_record_id || snapshot.engagement_id !== record.engagement_id ||
      snapshot.active_stage !== record.active_stage || snapshot.case_status !== record.status ||
      snapshot.selected_invoice_id !== selected) return invalid();
  if (!id(snapshot.engagement_status) || !revision(snapshot.engagement_revision) ||
      !Number.isSafeInteger(snapshot.year_count) || snapshot.year_count < 0 || typeof snapshot.matching_year !== 'boolean' ||
      !Array.isArray(snapshot.invoices) || snapshot.invoices.length > 200 ||
      !Array.isArray(snapshot.selected_lines) || snapshot.selected_lines.length > 200) return invalid();
  const scopedYear = snapshot.year_count === 1 && snapshot.matching_year;
  if (!scopedYear && (snapshot.invoices.length || snapshot.selected_lines.length)) return invalid();
  const invoices = new Set<string>();
  for (const i of snapshot.invoices) {
    if (!i || !id(i.invoice_id) || invoices.has(i.invoice_id) || !STATES.includes(i.status) ||
        typeof i.currency !== 'string' || !/^[A-Z]{3}$/.test(i.currency) ||
        !cents(i.subtotal_cents) || !cents(i.total_cents) || !revision(i.revision)) return invalid();
    invoices.add(i.invoice_id);
  }
  if (scopedYear && selected !== null && !invoices.has(selected))
    throw new WorkforceError('BILLING_RECORDED_INVOICE_NOT_FOUND', 404);
  if (selected === null && snapshot.selected_lines.length) return invalid();
  const lines = new Set<string>();
  for (const l of snapshot.selected_lines) {
    if (!l || !id(l.line_id) || lines.has(l.line_id) || !id(l.service_code) || !cents(l.amount_cents)) return invalid();
    lines.add(l.line_id);
  }
  // Copy only contract fields, sort deterministically, and exclude descriptions and payment details.
  return {
    case_record_id: snapshot.case_record_id, tenant_id: snapshot.tenant_id, client_id: snapshot.client_id,
    tax_case_id: snapshot.tax_case_id, tax_year: snapshot.tax_year, engagement_id: snapshot.engagement_id,
    active_stage: snapshot.active_stage, case_status: snapshot.case_status, engagement_status: snapshot.engagement_status,
    engagement_revision: snapshot.engagement_revision, year_count: snapshot.year_count, matching_year: snapshot.matching_year,
    selected_invoice_id: selected,
    invoices: snapshot.invoices.map(i => ({ invoice_id: i.invoice_id, status: i.status, currency: i.currency,
      subtotal_cents: i.subtotal_cents, total_cents: i.total_cents, revision: i.revision })).sort((a,b) => a.invoice_id.localeCompare(b.invoice_id)),
    selected_lines: snapshot.selected_lines.map(l => ({ line_id: l.line_id, service_code: l.service_code,
      amount_cents: l.amount_cents })).sort((a,b) => a.line_id.localeCompare(b.line_id)),
  };
}

export function reviewRecordedBilling(snapshot: RecordedBillingSnapshot | null, draft: ReturnType<typeof billingDraft>) {
  // The current schema does not bind approved charge IDs or contractual fee caps to a case.
  // Even an exact invoice match is NOT verified authorization to issue or charge.
  const blockers = ['RECORDED_APPROVED_CHARGES_UNAVAILABLE', 'RECORDED_FEE_TERMS_UNAVAILABLE'];
  let postedTotal: number | null = null;
  if (!snapshot) blockers.push('RECORDED_BILLING_UNAVAILABLE');
  else if (snapshot.year_count !== 1 || !snapshot.matching_year) blockers.push('ENGAGEMENT_TAX_YEAR_AMBIGUOUS');
  else {
    if (snapshot.engagement_status !== 'active') blockers.push('ENGAGEMENT_NOT_ACTIVE');
    const posted = snapshot.invoices.filter(i => POSTED.includes(i.status));
    const sum = posted.reduce((n, i) => n + i.total_cents, 0);
    if (posted.some(i => i.currency !== 'USD') || !cents(sum)) blockers.push('RECORDED_POSTED_TOTAL_UNAVAILABLE');
    else postedTotal = sum;
    if (postedTotal !== null && draft.checks.previously_billed_cents !== null &&
        postedTotal !== draft.checks.previously_billed_cents) blockers.push('REPORTED_PRIOR_TOTAL_MISMATCH');
    const selected = snapshot.invoices.find(i => i.invoice_id === snapshot.selected_invoice_id);
    if (!selected) {
      if (snapshot.invoices.some(i => i.status !== 'VOID')) blockers.push('RECORDED_INVOICE_SELECTION_REQUIRED');
      if (draft.checks.invoice_status !== 'UNKNOWN' && draft.checks.invoice_status !== 'NONE')
        blockers.push('REPORTED_INVOICE_STATUS_UNVERIFIED');
    } else {
      if (selected.status !== 'DRAFT') blockers.push('RECORDED_INVOICE_NOT_EDITABLE_DRAFT');
      if (selected.currency !== 'USD') blockers.push('RECORDED_INVOICE_CURRENCY_MISMATCH');
      if (draft.checks.invoice_status !== 'UNKNOWN' && selected.status !== draft.checks.invoice_status)
        blockers.push('REPORTED_INVOICE_STATUS_MISMATCH');
      const amounts = snapshot.selected_lines.map(l => l.amount_cents).sort((a,b) => a-b);
      const proposed = draft.items.map(l => l.amount_cents).sort((a,b) => a-b);
      const lineTotal = amounts.reduce((n,a) => n+a,0);
      if (!cents(lineTotal) || lineTotal !== selected.subtotal_cents) blockers.push('RECORDED_INVOICE_LINE_TOTAL_MISMATCH');
      if (draft.total !== selected.subtotal_cents || amounts.length !== proposed.length ||
          amounts.some((a,i) => a !== proposed[i])) blockers.push('PROPOSED_DRAFT_DIFFERS_FROM_RECORDED_LINES');
    }
  }
  return { recorded_billing_snapshot: snapshot, recorded_billing_blockers: blockers,
    recorded_posted_invoice_total_cents: postedTotal, billing_approval_allowed: false };
}
