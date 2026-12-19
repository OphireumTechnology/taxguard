export function uniqueA10ReviewHistory(items: readonly {
  advisory: { advisory_id: string; job_id: string | null };
  decisions: readonly { decision_id: string }[];
}[] | undefined): boolean {
  if (!Array.isArray(items)) return false;
  const advisories = new Set<string>();
  const jobs = new Set<string>();
  const decisions = new Set<string>();
  function claim(ids: Set<string>, value: unknown): boolean {
    if (!validA10Identifier(value)) return false;
    const key = value.toLowerCase();
    if (ids.has(key)) return false;
    ids.add(key);
    return true;
  }
  for (const item of items) {
    if (!claim(advisories, item?.advisory?.advisory_id)) return false;
    const job = item.advisory.job_id;
    if (job !== null && !claim(jobs, job)) return false;
    if (!Array.isArray(item.decisions) || item.decisions.length > 1) return false;
    for (const decision of item.decisions) {
      if (!claim(decisions, decision?.decision_id)) return false;
    }
  }
  return true;
}

// Reject ambiguous identifiers instead of rewriting the identity used for audit and retry keys.
export function validA10Principal(uid: unknown): uid is string {
  return validA10Identifier(uid);
}

function validA10Identifier(uid: unknown): uid is string {
  return typeof uid === 'string' && uid.length > 0 && uid === uid.trim() &&
    !/[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u.test(uid);
}

export const A10_REVIEW_ACTIONS = Object.freeze([
  'ACKNOWLEDGE', 'ESCALATE', 'DISMISS', 'RETURN_FOR_CORRECTION',
] as const);

export function validA10Actions(value: unknown): value is readonly (typeof A10_REVIEW_ACTIONS)[number][] {
  if (!Array.isArray(value) || !value.length || value.length > A10_REVIEW_ACTIONS.length) return false;
  const actions = new Set(value);
  return actions.size === value.length && [...actions].every(action => A10_REVIEW_ACTIONS.includes(action));
}

// A reclaimed job may still carry the last evidence outage until completion.
export function validA10ActiveError(code: unknown): boolean {
  return code === null || code === 'WORKFORCE_EVIDENCE_UNAVAILABLE';
}
