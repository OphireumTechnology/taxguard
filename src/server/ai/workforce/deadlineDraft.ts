export function deadlineDraft(p: Readonly<Record<string, unknown>>, year: number) {
  function invalid(): never { throw new Error('DEADLINE_INVALID_INPUT'); }
  function date(value: unknown) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
        !Number.isFinite(Date.parse(value)) || new Date(value).toISOString().slice(0, 10) !== value)
      return invalid();
    return value;
  }
  if (!Number.isInteger(year) || year < 1900 || year > 9998) return invalid();
  const entityType = p.entity_type === undefined ? 'INDIVIDUAL' :
    typeof p.entity_type === 'string' ? p.entity_type.trim().toUpperCase() : invalid();
  const early = ['1065', '1120S', 'S_CORP', 'PARTNERSHIP'].includes(entityType);
  if (!early && !['1040', 'INDIVIDUAL', '1120', 'C_CORP'].includes(entityType)) return invalid();
  const asOf = date(p.as_of_date === undefined ? new Date().toISOString().slice(0, 10) : p.as_of_date);
  // Preserve existing calendar-year estimates only as unverified review prompts.
  let primary = String(year + 1) + (early ? '-03-15' : '-04-15');
  let extension: string | null = String(year + 1) + (early ? '-09-15' : '-10-15');
  let payment: string | null = null;
  let source = 'CALENDAR_YEAR_ESTIMATE';
  let jurisdiction = 'UNVERIFIED';
  if (p.calendar !== undefined) {
    if (!p.calendar || typeof p.calendar !== 'object' || Array.isArray(p.calendar)) return invalid();
    const c = p.calendar as Record<string, unknown>;
    if (c.tax_year !== year || c.entity_type !== entityType || typeof c.source_id !== 'string' ||
        !/^[\w.:-]{1,128}$/.test(c.source_id) || typeof c.jurisdiction !== 'string' ||
        !/^[A-Z0-9-]{2,32}$/.test(c.jurisdiction)) return invalid();
    primary = date(c.filing_date);
    payment = date(c.payment_date);
    extension = c.extension_date == null ? null : date(c.extension_date);
    if (extension && extension <= primary) return invalid();
    source = c.source_id;
    jurisdiction = c.jurisdiction;
  }
  function deadline(kind: string, due: string) {
    const days = (Date.parse(due) - Date.parse(asOf)) / 86400000;
    return { kind, due, days, state: days < 0 ? 'OVERDUE' : days === 0 ? 'DUE_TODAY' :
      days <= 14 ? 'DUE_SOON' : 'UPCOMING' };
  }
  const alerts = [deadline('FILING', primary)];
  if (payment) alerts.push(deadline('PAYMENT', payment));
  alerts.sort((a, b) => a.days - b.days);
  const first = alerts[0]!;
  const urgency = first.days <= 7 ? 'CRITICAL' : first.days <= 21 ? 'HIGH' : 'LOW';
  const details = { alerts, source, jurisdiction, as_of_date: asOf, calendar_verified: false,
    estimated: p.calendar === undefined, extension_applied: false, payment_date: payment,
    assumption: 'Calendar days. Confirm jurisdiction, calendar adjustments, case status and extension evidence before action.' };
  return { entityType, primary, extension, details, first, urgency } as const;
}
