function calendarDate(value: unknown) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value))
    throw new TypeError('INVALID_NOTICE_DATE');
  const ms = Date.parse(value + 'T00:00:00Z');
  if (!Number.isFinite(ms) || new Date(ms).toISOString().slice(0, 10) !== value)
    throw new TypeError('INVALID_NOTICE_DATE');
  return value;
}

export function assessNotice(input: Readonly<Record<string, unknown>>) {
  const raw = input.notice_code;
  if (typeof raw !== 'string' || !/^[A-Za-z]{1,8}[ -]?\d{1,6}(?:-?[A-Za-z]{1,3})?$/.test(raw.trim()))
    throw new TypeError('INVALID_NOTICE_CODE');
  const code = raw.trim().toUpperCase().replace(/[ -]/g, '');
  const date = calendarDate(input.notice_date);
  const printed = input.printed_due_date === undefined ? null : calendarDate(input.printed_due_date);
  if (printed && printed < date) throw new TypeError('NOTICE_DATE_ORDER');
  const reviewAsOfDate = input.review_as_of_date === undefined ? null : calendarDate(input.review_as_of_date);
  if (reviewAsOfDate && reviewAsOfDate < date) throw new TypeError('NOTICE_REVIEW_DATE_ORDER');
  const source = input.notice_source_id;
  if (source !== undefined && (typeof source !== 'string' || !source.trim() || source.length > 128))
    throw new TypeError('INVALID_NOTICE_SOURCE');
  const petition = code === 'CP3219A';
  const mismatch = /^CP2000[A-E]?$/.test(code);
  const kind = petition ? 'TAX_COURT_PETITION' : mismatch ? 'NOTICE_REPLY' : 'MANUAL_CLASSIFICATION';
  const action = petition ? 'Immediately verify the last petition date and escalate for qualified Tax Court review.'
    : mismatch ? 'Compare third-party reports to the return and confirm the reply date on the notice.'
    : 'Identify the issuing authority, required action and deadline before drafting a response.';
  const proposed = petition || mismatch ? printed : null;
  // Calendar comparison only: both dates are caller-supplied; never infer a legal deadline.
  const daysToPrintedDate = proposed && reviewAsOfDate ?
    (Date.parse(proposed) - Date.parse(reviewAsOfDate)) / 86400000 : null;
  const timing = daysToPrintedDate === null ? 'NOT_ASSESSED' :
    daysToPrintedDate < 0 ? 'PRINTED_DATE_PASSED' :
    daysToPrintedDate === 0 ? 'PRINTED_DATE_TODAY' : 'PRINTED_DATE_UPCOMING';
  return { code, date, source, kind, action, proposed, reviewAsOfDate, daysToPrintedDate, timing,
    days: proposed ? (Date.parse(proposed) - Date.parse(date)) / 86400000 : null,
    severity: petition || !proposed ? 'CRITICAL' as const : 'HIGH' as const };
}
