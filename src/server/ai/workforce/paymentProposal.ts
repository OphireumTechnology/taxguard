export const ACCOUNTING_ROLES = ['accountant', 'bookkeeper', 'practice_manager', 'admin', 'super_admin'] as const;

export function reconcilePayments(p: Readonly<Record<string, unknown>>, scope: {
  tenant_id: string; client_id: string; tax_case_id: string; tax_year: number;
}) {
  function invalid(): never { throw new Error('PAYMENT_RECON_INVALID_AMOUNTS'); }
  function cents(value: unknown) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
    return value;
  }
  function id(value: unknown) {
    if (typeof value !== 'string' || !/^[\w.:-]{1,128}$/.test(value)) return invalid();
    return value;
  }
  if (![scope.tenant_id, scope.client_id, scope.tax_case_id].every(v => typeof v === 'string' && v.trim()) ||
      !Number.isInteger(scope.tax_year)) return invalid();
  function currency(value: unknown) {
    if (value === undefined) return null;
    if (typeof value !== 'string' || !/^[A-Z]{3}$/.test(value)) return invalid();
    return value;
  }
  const invoiceCurrency = currency(p.invoice_currency);
  let deductedRefunds = 0;
  const invoiceTotal = cents(p.invoice_total_cents);
  const rows = p.payments;
  const reported = p.payments_received_cents === undefined ? null : cents(p.payments_received_cents);
  const matched: string[] = [];
  const excluded: string[] = [];
  const issues = new Set<string>();
  let received = 0;
  let invoice: string | null = null;
  if (rows === undefined) {
    if (reported === null) return invalid();
    received = reported;
    issues.add('SETTLEMENT_DETAILS_REQUIRED');
  } else {
    if (!Array.isArray(rows) || rows.length > 500) return invalid();
    invoice = id(p.invoice_id);
    const seen = new Set<string>();
    for (const row of rows) {
      if (!row || row.tenant_id !== scope.tenant_id || row.client_id !== scope.client_id ||
          row.tax_case_id !== scope.tax_case_id || row.tax_year !== scope.tax_year)
        throw new Error('PAYMENT_SCOPE_DENIED');
      const key = id(row.payment_id);
      if (seen.has(key)) return invalid();
      seen.add(key);
      const amount = cents(row.amount_cents);
      const refunded = row.refunded_cents === undefined ? 0 : cents(row.refunded_cents);
      if (refunded > amount) return invalid();
      const paymentCurrency = currency(row.currency);
      const target = id(row.invoice_id);
      if (!['SETTLED', 'PENDING', 'FAILED', 'REVERSED', 'REFUNDED'].includes(row.status)) return invalid();
      if (target !== invoice || row.status !== 'SETTLED') {
        issues.add(target !== invoice ? 'OTHER_INVOICE' : 'NOT_SETTLED');
        excluded.push(key);
        continue;
      }
      // Preserve legacy rows without currency, but never assume a currency for one side.
      if (invoiceCurrency !== paymentCurrency) {
        issues.add(invoiceCurrency && paymentCurrency ? 'CURRENCY_MISMATCH' : 'CURRENCY_REQUIRED');
        excluded.push(key);
        continue;
      }
      deductedRefunds = cents(deductedRefunds + refunded);
      const net = amount - refunded;
      if (!net) {
        issues.add(refunded ? 'FULLY_REFUNDED' : 'ZERO_SETTLEMENT');
        excluded.push(key);
        continue;
      }
      received = cents(received + net);
      matched.push(key);
    }
    if (reported !== null && reported !== received) issues.add('REPORTED_TOTAL_MISMATCH');
  }
  const balance = invoiceTotal - received;
  const state = balance < 0 ? 'OVERPAYMENT_CREDIT_REVIEW' : balance > 0 ? 'BALANCE_OPEN' :
    issues.size || !matched.length ? 'MATCH_REVIEW_REQUIRED' : 'PAID_IN_FULL';
  const details = { invoice_currency: invoiceCurrency, deducted_refunds_cents: deductedRefunds,
    invoice_id: invoice, matched_payment_ids: matched, excluded_payment_ids: excluded,
    reported_cents: reported, discrepancies: [...issues], settlement_verified: false, posted: false };
  return { invoiceTotal, received, balance, state, details };
}
