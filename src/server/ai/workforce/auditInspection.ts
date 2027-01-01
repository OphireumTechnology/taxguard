export const AUDIT_ROLES = ['compliance', 'admin', 'super_admin'] as const;

// Input order is append order. Each correlation has an independent expected sequence.
export function inspectAudit(p: Readonly<Record<string, unknown>>, tenant: string) {
  function invalid(): never { throw new Error('AUDIT_INVALID_INPUT'); }
  function id(v: unknown) {
    if (typeof v !== 'string' || !/^[\w.:-]{1,128}$/.test(v)) return invalid();
    return v;
  }
  function count(v: unknown) {
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) return invalid();
    return v;
  }
  id(tenant);
  const rows = p.audit_events;
  const issues: { code: string; event_id: string | null }[] = [];
  function flag(code: string, event_id: string | null = null) { issues.push({ code, event_id }); }
  let total = 0, missing = 0, unlinked = 0;
  const gapCount = p.events_missing_correlation === undefined ? p.correlation_gaps : p.events_missing_correlation;
  if (p.correlation_gaps !== undefined && count(p.correlation_gaps) !== gapCount) return invalid();
  if (rows === undefined) {
    total = count(p.audit_event_count);
    missing = gapCount === undefined ? 0 : count(gapCount);
    unlinked = p.unlinked_decision_count === undefined ? 0 : count(p.unlinked_decision_count);
    if (missing > total || unlinked > total) return invalid();
    flag('EVENT_METADATA_REQUIRED');
    if (missing) flag('MISSING_CORRELATION');
    if (unlinked) flag('UNLINKED_DECISION');
  } else {
    if (!Array.isArray(rows) || rows.length > 1000) return invalid();
    total = rows.length;
    const model = p.expected_sequence;
    if (!Array.isArray(model) || !model.length || model.length > 64) return invalid();
    const expected = Array.from(model, id);
    // A later duplicate also makes earlier references ambiguous.
    const ids = new Set<string>();
    const ambiguous = new Set<string>();
    for (const row of rows) {
      if (!row || row.tenant_id !== tenant) throw new Error('AUDIT_SCOPE_DENIED');
      const event = id(row.event_id);
      if (ids.has(event)) ambiguous.add(event);
      ids.add(event);
    }
    const seen = new Map<string, { correlation: string; kind: string }>();
    const streams = new Map<string, { position: number; last: string }>();
    for (const row of rows) {
      const event = id(row.event_id);
      const kind = id(row.event_type);
      if (seen.has(event)) { flag('DUPLICATE_EVENT', event); continue; }
      const correlation = row.correlation_id == null || row.correlation_id === '' ? '' : id(row.correlation_id);
      if (kind === 'DECISION') {
        const proposal = row.proposal_event_id == null ? undefined : seen.get(id(row.proposal_event_id));
        if (!correlation || ambiguous.has(row.proposal_event_id) || proposal?.kind !== 'PROPOSAL' || proposal.correlation !== correlation) {
          unlinked++;
          flag('UNLINKED_DECISION', event);
        }
      }
      seen.set(event, { correlation, kind });
      if (!correlation) { missing++; flag('MISSING_CORRELATION', event); continue; }
      const stream = streams.get(correlation) ?? { position: 0, last: event };
      stream.last = event;
      if (expected[stream.position] === kind) stream.position++;
      else flag('UNEXPECTED_SEQUENCE', event);
      streams.set(correlation, stream);
    }
    for (const stream of streams.values())
      if (stream.position < expected.length) flag('INCOMPLETE_SEQUENCE', stream.last);
    if ((p.audit_event_count !== undefined && count(p.audit_event_count) !== total) ||
        (gapCount !== undefined && count(gapCount) !== missing) ||
        (p.unlinked_decision_count !== undefined && count(p.unlinked_decision_count) !== unlinked))
      flag('COUNT_MISMATCH');
  }
  if (!total) flag('EMPTY_SAMPLE');
  return { total_events: total, missing_correlation: missing, unlinked_decisions: unlinked,
    issue_count: issues.length, referrals: issues.slice(0, 100), truncated: issues.length > 100,
    source_verified: false };
}
