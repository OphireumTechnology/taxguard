export function securityTriage(p: Readonly<Record<string, unknown>>, tenant: string, now = Date.now()) {
  function invalid(): never { throw new Error('SECURITY_INVALID_TELEMETRY'); }
  function counter(name: string, alias: string) {
    const v = p[name] === undefined ? p[alias] : p[name];
    if (v === undefined) return null;
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0 ||
        (p[alias] !== undefined && p[alias] !== v)) return invalid();
    return v;
  }
  if (typeof tenant !== 'string' || !tenant.trim()) throw new Error('SECURITY_SCOPE_DENIED');
  const reported = [
    counter('cross_tenant_attempts_24h', 'cross_tenant_probes_24h'),
    counter('prompt_injection_events_24h', 'prompt_injections_24h'),
    counter('failed_auth_events_24h', 'auth_denials_24h'),
  ];
  const rows = p.security_events;
  const seen = new Map<string, string>();
  const failures = new Map<string, number[]>();
  const timeline: { time: number; subject: string }[] = [];
  const observed = [0, 0, 0];
  let stale = 0, retries = 0;
  if (rows === undefined && reported.every(v => v === null)) return invalid();
  if (rows !== undefined) {
    if (!Array.isArray(rows) || !rows.length || rows.length > 2000) return invalid();
    for (const row of rows) {
      if (!row || row.tenant_id !== tenant) throw new Error('SECURITY_SCOPE_DENIED');
      if (Object.keys(row).some(k => !['tenant_id', 'event_id', 'kind', 'occurred_at', 'subject_ref'].includes(k))) return invalid();
      const kind = ['CROSS_TENANT_ATTEMPT', 'PROMPT_INJECTION', 'AUTH_FAILURE'].indexOf(row.kind);
      const valid = (v: unknown) => typeof v === 'string' && /^[\w.:-]{1,128}$/.test(v);
      if (kind < 0 || !valid(row.event_id) || (row.subject_ref !== undefined && !valid(row.subject_ref)) ||
          typeof row.occurred_at !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{3})?Z$/.test(row.occurred_at)) return invalid();
      const time = Date.parse(row.occurred_at);
      if (!Number.isFinite(time) || time > now ||
          new Date(time).toISOString() !== row.occurred_at.replace(/(\d\d:\d\d:\d\d)Z$/, '$1.000Z')) return invalid();
      const signature = JSON.stringify([kind, time, row.subject_ref]);
      if (seen.has(row.event_id)) {
        if (seen.get(row.event_id) !== signature) return invalid();
        retries++;
        continue;
      }
      seen.set(row.event_id, signature);
      if (time <= now - 86400000) { stale++; continue; }
      observed[kind] = observed[kind]! + 1;
      if (kind === 2 && row.subject_ref) {
        const times = failures.get(row.subject_ref) ?? [];
        timeline.push({ time, subject: row.subject_ref });
        times.push(time);
        failures.set(row.subject_ref, times);
      }
    }
  }
  let bursts = 0;
  for (const times of failures.values()) {
    times.sort((a, b) => a - b);
    if (times.some((t, i) => i >= 4 && t - times[i - 4]! <= 600000)) bursts++;
  }
  // Count distinct subjects in a rolling ten-minute window, independent of delivery order.
  timeline.sort((a, b) => a.time - b.time);
  const active = new Map<string, number>();
  let left = 0, peakSubjects = 0;
  for (const { time, subject } of timeline) {
    while (time - timeline[left]!.time > 600000) {
      const expired = timeline[left++]!.subject;
      const remaining = active.get(expired)! - 1;
      if (remaining) active.set(expired, remaining);
      else active.delete(expired);
    }
    active.set(subject, (active.get(subject) ?? 0) + 1);
    peakSubjects = Math.max(peakSubjects, active.size);
  }
  const distributed = peakSubjects >= 5;
  // Reported counters and samples may overlap. Never add them together.
  const effective = (i: number) => Math.max(reported[i] ?? 0, observed[i]!);
  const cross = effective(0), injection = effective(1), auth = effective(2);
  const incomplete = reported.includes(null);
  const conflict = reported.some((v, i) => v !== null && v < observed[i]!);
  const severity: 'CRITICAL' | 'HIGH' | 'MATERIAL' | 'LOW' = cross || injection || auth >= 25 ? 'CRITICAL' : auth > 10 || bursts || distributed || conflict ? 'HIGH' :
    incomplete ? 'MATERIAL' : 'LOW';
  const summary = 'Security review: ' + cross + ' cross-tenant attempts, ' + injection +
    ' injection flags, ' + auth + ' authentication failures, ' + bursts + ' subjects with repeated failures.' +
    (distributed ? ' Authentication failures span five or more subjects in ten minutes.' : '') +
    (incomplete ? ' Counter coverage incomplete.' : '') + (conflict ? ' Reported counts below sample.' : '');
  return { severity, summary, data: { cross_tenant_attempts_24h: cross, failed_auth_events_24h: auth,
    prompt_injection_events_24h: injection, burst_subjects: bursts, stale_events: stale,
    peak_failed_subjects_10m: peakSubjects, multi_subject_burst: distributed,
    duplicate_deliveries: retries, incomplete_counters: incomplete, count_conflict: conflict,
    telemetry_verified: false, automated_lockout_executed: false } } as const;
}
