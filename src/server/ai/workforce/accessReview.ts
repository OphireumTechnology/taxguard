export function assessAccess(p: Readonly<Record<string, unknown>>, tenant: string) {
  function invalid(): never { throw new Error('ACCESS_INVALID_INPUT'); }
  function token(v: unknown) {
    if (typeof v !== 'string' || !/^[\w.:-]{1,128}$/.test(v)) return invalid();
    return v;
  }
  function count(v: unknown) {
    if (typeof v !== 'number' || !Number.isSafeInteger(v) || v < 0) return invalid();
    return v;
  }
  function counter(name: string, alias: string) {
    const value = p[name] === undefined ? p[alias] : p[name];
    if (p[alias] !== undefined && p[alias] !== value) return invalid();
    return value === undefined ? null : count(value);
  }
  function grants(raw: unknown) {
    if (!Array.isArray(raw) || raw.length > 128) return invalid();
    const set = new Set(Array.from(raw, token));
    if (set.size !== raw.length) return invalid();
    return set;
  }
  token(tenant);
  const reported = [counter('expired_staff_credentials', 'expired_credentials'),
    counter('inactive_staff_with_active_cases', 'orphaned_assignments'),
    counter('staff_without_mfa', 'staff_without_mfa')];
  const rows = p.staff_inventory;
  const policy = p.role_policy;
  const referrals: { index: number; reasons: string[]; excess_grants: number }[] = [];
  let expired = 0, orphaned = 0, noMfa = 0, drift = 0, reviewed = 0;
  if (rows === undefined) {
    if (policy !== undefined || reported.every(v => v === null)) return invalid();
  } else {
    if (!Array.isArray(rows) || !rows.length || rows.length > 500 ||
        !Array.isArray(policy) || !policy.length || policy.length > 100) return invalid();
    const allowed = new Map<string, Set<string>>();
    const conflicts = new Map<string, string[][]>();
    const seen = new Set<string>();
    for (const rule of policy) {
      if (rule?.tenant_id !== tenant) throw new Error('ACCESS_SCOPE_DENIED');
      const role = token(rule.role);
      if (allowed.has(role)) return invalid();
      const permitted = grants(rule.allowed_grants);
      const pairs = rule.incompatible_grant_pairs === undefined ? [] : rule.incompatible_grant_pairs;
      if (!Array.isArray(pairs) || pairs.length > 128) return invalid();
      const unique = new Map<string, string[]>();
      for (const pair of pairs) {
        const names = [...grants(pair)].sort();
        if (names.length !== 2 || names.some(name => !permitted.has(name))) return invalid();
        const key = JSON.stringify(names);
        if (unique.has(key)) return invalid();
        unique.set(key, names);
      }
      conflicts.set(role, [...unique.values()]);
      allowed.set(role, permitted);
    }
    for (const row of rows) {
      if (row?.tenant_id !== tenant) throw new Error('ACCESS_SCOPE_DENIED');
      const subject = token(row.staff_ref);
      if (seen.has(subject) || typeof row.active !== 'boolean' || typeof row.mfa_enrolled !== 'boolean' ||
          typeof row.credential_expired !== 'boolean') return invalid();
      seen.add(subject);
      const cases = count(row.active_case_count);
      const role = token(row.role);
      const rule = allowed.get(role);
      const actual = grants(row.grants);
      const excess = [...actual].filter(g => !rule?.has(g)).length;
      const reasons: string[] = [];
      if (!rule) reasons.push('UNKNOWN_ROLE');
      if (excess) reasons.push('UNEXPECTED_GRANT');
      if (!row.active && actual.size) reasons.push('INACTIVE_GRANT');
      const conflict = conflicts.get(role)?.some(pair => pair.every(name => actual.has(name)));
      if (conflict) reasons.push('INCOMPATIBLE_GRANTS');
      if (!rule || conflict || excess || (!row.active && actual.size)) drift++;
      if (!row.active && cases) { orphaned++; reasons.push('REASSIGN_CASES'); }
      if (row.credential_expired) { expired++; reasons.push('EXPIRED_CREDENTIAL'); }
      if (row.active && !row.mfa_enrolled) { noMfa++; reasons.push('MFA_REQUIRED'); }
      if (reasons.length) referrals.push({ index: reviewed, reasons, excess_grants: excess });
      reviewed++;
    }
  }
  const mismatch = reviewed > 0 && reported.some((v, i) => v !== null && v !== [expired, orphaned, noMfa][i]);
  expired = Math.max(expired, reported[0] ?? 0);
  orphaned = Math.max(orphaned, reported[1] ?? 0);
  noMfa = Math.max(noMfa, reported[2] ?? 0);
  const severity: 'CRITICAL' | 'HIGH' | 'MATERIAL' = drift || orphaned || noMfa ? 'CRITICAL' :
    expired || mismatch ? 'HIGH' : 'MATERIAL';
  const summary = 'Staff records inspected: ' + reviewed + '. Privilege drift: ' + drift +
    '. Expired credentials: ' + expired + '. Inactive staff with cases: ' + orphaned + '. MFA gaps: ' + noMfa +
    (reviewed ? '.' : '. Inventory required for verification.');
  return { severity, summary, data: {
    expired_staff_credentials: expired, inactive_staff_with_active_cases: orphaned, staff_without_mfa: noMfa,
    reviewed, drift, count_mismatch: mismatch, incomplete_counts: reported.includes(null),
    referrals: referrals.slice(0, 100), truncated: referrals.length > 100,
    policy_verified: false, permissions_mutated: false,
  } };
}
