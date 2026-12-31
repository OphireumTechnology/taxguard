// Return only counts, sample positions and fixed codes. Never echo caller labels.
export function inspectPrivacy(p: Readonly<Record<string, unknown>>, tenant: string) {
  function invalid(): never { throw new Error('PRIVACY_INVALID_INPUT'); }
  function count(value: unknown) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 0) return invalid();
    return value;
  }
  function token(value: unknown) {
    if (typeof value !== 'string' || !/^[\w.:-]{1,128}$/.test(value)) return invalid();
    return value;
  }
  function flag(value: unknown) {
    if (typeof value !== 'boolean') return invalid();
    return value;
  }
  function record(value: unknown, keys: string[]) {
    if (!value || typeof value !== 'object' || Array.isArray(value) ||
        Object.keys(value).some(key => !keys.includes(key))) return invalid();
    const row = value as Record<string, unknown>;
    if (row.tenant_id !== tenant) throw new Error('PRIVACY_SCOPE_DENIED');
    return row;
  }
  token(tenant);
  const fields = p.unmasked_pii_field_names === undefined ? [] : p.unmasked_pii_field_names;
  if (!Array.isArray(fields) || fields.length > 500) return invalid();
  for (const field of fields) token(field);
  const reported = p.unencrypted_export_attempts === undefined ? null : count(p.unencrypted_export_attempts);
  const samples = p.privacy_events;
  const referrals: { sample_index: number; codes: string[] }[] = [];
  let inspected = 0, unencrypted = 0;
  if (samples === undefined) {
    if (p.handling_policy !== undefined || (reported === null && p.unmasked_pii_field_names === undefined)) return invalid();
  } else {
    if (!Array.isArray(samples) || !samples.length || samples.length > 500) return invalid();
    const policy = record(p.handling_policy, ['tenant_id', 'version', 'rules']);
    const version = token(policy.version);
    if (!Array.isArray(policy.rules) || !policy.rules.length || policy.rules.length > 50) return invalid();
    const rules = new Map<string, { days: number; exportAllowed: boolean; disclosureAllowed: boolean; requireDisclosureEncryption: boolean }>();
    for (const rule of policy.rules) {
      const key = token(rule?.classification);
      if (rules.has(key) || Object.keys(rule).some(k =>
        !['classification', 'max_retention_days', 'allow_export', 'allow_disclosure', 'require_disclosure_encryption'].includes(k))) return invalid();
      rules.set(key, { days: count(rule.max_retention_days), exportAllowed: flag(rule.allow_export),
        disclosureAllowed: flag(rule.allow_disclosure),
        requireDisclosureEncryption: rule.require_disclosure_encryption === undefined
          ? false : flag(rule.require_disclosure_encryption) });
    }
    for (const sample of samples) {
      const row = record(sample, ['tenant_id', 'policy_version', 'classification', 'action', 'encrypted', 'authorized', 'retained_days']);
      if (token(row.policy_version) !== version) return invalid();
      const rule = rules.get(token(row.classification));
      const codes: string[] = [];
      if (!rule) codes.push('UNKNOWN_CLASSIFICATION');
      if (row.action === 'RETENTION') {
        const days = count(row.retained_days);
        if (rule && days > rule.days) codes.push('RETENTION_EXCEEDED');
      } else if (row.action === 'EXPORT' || row.action === 'DISCLOSURE') {
        if (!flag(row.authorized)) codes.push('AUTHORIZATION_MISSING');
        if (row.action === 'EXPORT') {
          if (!flag(row.encrypted)) { unencrypted++; codes.push('UNENCRYPTED_EXPORT'); }
          if (rule && !rule.exportAllowed) codes.push('EXPORT_RESTRICTED');
        } else {
          if (rule && !rule.disclosureAllowed) codes.push('DISCLOSURE_RESTRICTED');
          const encrypted = row.encrypted === undefined ? undefined : flag(row.encrypted);
          if (rule?.requireDisclosureEncryption && !encrypted)
            codes.push(encrypted === undefined ? 'DISCLOSURE_ENCRYPTION_UNVERIFIED' : 'UNENCRYPTED_DISCLOSURE');
        }
      } else return invalid();
      if (codes.length) referrals.push({ sample_index: inspected, codes });
      inspected++;
    }
  }
  const attempts = Math.max(reported ?? 0, unencrypted);
  return { flagged_field_count: fields.length, unencrypted_export_attempts: attempts,
    export_count_underreported: reported !== null && reported < unencrypted,
    sampled_unencrypted_exports: unencrypted, reported_unencrypted_exports: reported,
    inspected, flagged_samples: referrals.length, referrals: referrals.slice(0, 50),
    truncated: referrals.length > 50, policy_verified: false, raw_pii_logged: false,
    critical: fields.length > 0 || attempts > 0 || referrals.length > 0 };
}
