// PostgreSQL can retain six fractional digits. Date.parse alone drops the last three.
export function a10Instant(value: unknown): readonly [number, number] | null {
  if (typeof value !== 'string') return null;
  const match = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d:[0-5]\d(?:\.(\d{1,6}))?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/.exec(value);
  if (!match) return null;
  const millis = Date.parse(value);
  if (!Number.isFinite(millis) || new Date(match[1] + 'T00:00:00Z').toISOString().slice(0, 10) !== match[1]) return null;
  return [millis, Number((match[2] ?? '').padEnd(6, '0').slice(3))];
}

export function validA10DecisionTime(created: unknown, recorded: unknown): boolean {
  const start = a10Instant(created);
  const end = a10Instant(recorded);
  return !!start && !!end && (end[0] > start[0] || (end[0] === start[0] && end[1] >= start[1]));
}

export function sameA10Instant(left: unknown, right: unknown): boolean {
  const a = a10Instant(left);
  const b = a10Instant(right);
  return !!a && !!b && a[0] === b[0] && a[1] === b[1];
}

// Keep the PostgreSQL precision visible when comparing a receipt with its audit row.
export function formatA10ReviewTime(value: unknown): string {
  const instant = a10Instant(value);
  if (!instant) return 'Review time unavailable';
  const [millis, micros] = instant;
  const utc = new Date(millis).toISOString();
  return micros === 0 ? utc : utc.slice(0, -1) + String(micros).padStart(3, '0') + 'Z';
}
