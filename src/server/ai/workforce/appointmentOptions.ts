export function appointmentOptions(p: Readonly<Record<string, unknown>>, now = Date.now()) {
  function invalid(): never { throw new Error('APPOINTMENT_INVALID_INPUT'); }
  function instant(value: unknown) {
    if (typeof value !== 'string' ||
        !/^\d{4}-\d\d-\d\dT(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,3})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.test(value))
      return invalid();
    const ms = Date.parse(value);
    if (!Number.isFinite(ms) || new Date(value.slice(0, 10)).toISOString().slice(0, 10) !== value.slice(0, 10))
      return invalid();
    return ms;
  }
  function ranges(raw: unknown) {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > 200) return invalid();
    return Array.from(raw, row => {
      const start = instant(row?.start);
      const end = instant(row?.end);
      if (start >= end) return invalid();
      return { start, end };
    });
  }
  const raw = p.preferred_slots_iso;
  if (!Array.isArray(raw) || !raw.length || raw.length > 50) return invalid();
  const duration = p.duration_minutes === undefined ? 30 : p.duration_minutes;
  if (typeof duration !== 'number' || !Number.isInteger(duration) || duration < 1 || duration > 480) return invalid();
  const purpose = p.meeting_purpose === undefined ? 'Tax Review Consultation' : p.meeting_purpose;
  if (typeof purpose !== 'string' || !purpose.trim() || purpose.length > 150 || /[\p{C}\p{Zl}\p{Zp}]/u.test(purpose)) return invalid();
  function buffer(value: unknown) {
    if (value === undefined) return 0;
    if (typeof value !== 'number' || !Number.isInteger(value) || value < 0 || value > 480) return invalid();
    return value;
  }
  const before = buffer(p.buffer_before_minutes);
  const after = buffer(p.buffer_after_minutes);
  const free = ranges(p.free_windows);
  const busy = ranges(p.busy_windows);
  const starts = [...new Set(Array.from(raw, instant))];
  // Caller-supplied windows can narrow preferences but cannot authorize a booking.
  const slots = starts.filter(start => {
    const reservedStart = start - before * 60000;
    const end = start + (duration + after) * 60000;
    return start > now && reservedStart >= now &&
      (p.free_windows === undefined || free.some(w => w.start <= reservedStart && end <= w.end)) &&
      !busy.some(w => reservedStart < w.end && end > w.start);
  }).map(start => new Date(start).toISOString());
  return { slots, before, after, purpose: purpose.trim(), duration, excluded: starts.length - slots.length,
    next: slots.length ? 'VERIFY_CALENDAR_AND_CONFIRM_WITH_CLIENT' : 'REQUEST_NEW_PREFERENCES' };
}
