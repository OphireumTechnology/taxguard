export const BILLING_ROLES = ['operations', 'practice_manager', 'accountant', 'admin', 'super_admin'] as const;

export function billingDraft(p: Readonly<Record<string, unknown>>) {
  const rows = p.line_items;
  if (!Array.isArray(rows) || !rows.length) throw new Error('BILLING_LINE_ITEMS_REQUIRED');
  function invalid(): never { throw new Error('BILLING_INVALID_LINE_ITEM'); }
  function cents(value: unknown) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
    return value;
  }
  function id(value: unknown) {
    if (typeof value !== 'string' || !/^[\w.:-]{1,128}$/.test(value)) return invalid();
    return value;
  }
  if (rows.length > 200) return invalid();
  const status = p.invoice_status === undefined ? 'UNKNOWN' : p.invoice_status;
  if (typeof status !== 'string' || !['UNKNOWN', 'DRAFT', 'NONE', 'ISSUED', 'PAID', 'VOID', 'PARTIALLY_PAID'].includes(status))
    return invalid();
  const exceptions = new Set<string>();
  if (!['NONE', 'DRAFT', 'UNKNOWN'].includes(status)) exceptions.add('EXISTING_INVOICE');
  const charges = new Map<string, number>();
  if (p.approved_charges !== undefined) {
    if (!Array.isArray(p.approved_charges) || p.approved_charges.length > 200) return invalid();
    for (const charge of p.approved_charges) {
      const key = id(charge?.charge_id);
      if (charges.has(key)) return invalid();
      charges.set(key, cents(charge.amount_cents));
    }
  }
  const seen = new Set<string>();
  let total = 0;
  const items = Array.from(rows, row => {
    if (!row || typeof row !== 'object' || Array.isArray(row)) return invalid();
    const description: unknown = row.description;
    if (typeof description !== 'string' || !description.trim() || description.length > 250 ||
        /[\p{Cc}\p{Cf}]/u.test(description)) return invalid();
    const amount = cents(row.amount_cents);
    total = cents(total + amount);
    const key = row.charge_id === undefined ? null : id(row.charge_id);
    if (key !== null) {
      if (seen.has(key)) exceptions.add('DUPLICATE_CHARGE');
      seen.add(key);
    }
    if (p.approved_charges !== undefined) {
      if (!key || !charges.has(key)) exceptions.add('UNMATCHED_CHARGE');
      else if (charges.get(key) !== amount) exceptions.add('AMOUNT_MISMATCH');
    }
    return { description: description.trim(), amount_cents: amount, charge_id: key };
  });
  const cap = p.engagement_limit_cents === undefined ? null : cents(p.engagement_limit_cents);
  // Prior charges exclude the draft being reviewed, including on retries.
  const prior = p.previously_billed_cents === undefined ? null : cents(p.previously_billed_cents);
  const projected = cents((prior ?? 0) + total);
  const missing = [...charges.keys()].filter(key => !seen.has(key)).sort();
  if (missing.length) exceptions.add('APPROVED_CHARGE_OMITTED');
  if (p.approved_charges === undefined) exceptions.add('APPROVED_CHARGES_REQUIRED');
  if (status === 'UNKNOWN') exceptions.add('INVOICE_STATUS_REQUIRED');
  if (cap !== null && projected > cap) exceptions.add('ENGAGEMENT_LIMIT_EXCEEDED');
  return { items, total, referral: exceptions.size > 0, checks: {
    exceptions: [...exceptions], invoice_status: status, engagement_limit_cents: cap,
    omitted_charge_ids: missing, previously_billed_cents: prior,
    projected_engagement_cents: prior === null ? null : projected,
    over_limit_cents: cap === null ? null : Math.max(0, projected - cap),
    charges_compared: p.approved_charges !== undefined, approval_verified: false,
  } };
}
