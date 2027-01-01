/** Shared time gate for initial readiness, idempotent replay and human acknowledgement. */
export function signaturePackageInWindow(issued: unknown, expires: unknown, now = Date.now()): boolean {
  return typeof issued === 'number' && Number.isSafeInteger(issued) && issued > 0 &&
    typeof expires === 'number' && Number.isSafeInteger(expires) && expires > 0 &&
    issued <= now && now < expires && expires <= 8640000000000000;
}

export function signatureChecklist(input: Readonly<Record<string, unknown>>, now = Date.now()) {
  function flag(key: string) {
    const value = input[key];
    if (value !== undefined && typeof value !== 'boolean') throw new TypeError('INVALID_SIGNATURE_FLAG');
    return value;
  }
  function integer(key: string, minimum = 1) {
    const value = input[key];
    if (value === undefined) return null;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum)
      throw new TypeError('INVALID_SIGNATURE_NUMBER');
    return value;
  }
  function source(key: string) {
    const value = input[key];
    if (value === undefined) return null;
    if (typeof value !== 'string' || !value.trim() || value.length > 128) throw new TypeError('INVALID_SIGNATURE_SOURCE');
    return value;
  }
  const identity = flag('taxpayer_identity_verified');
  const legacy = flag('identity_verified');
  if (identity !== undefined && legacy !== undefined && identity !== legacy) throw new TypeError('CONFLICTING_IDENTITY');
  const approved = integer('approved_return_version');
  const packaged = integer('package_return_version');
  const consent = integer('consent_return_version');
  const issued = integer('package_issued_at_ms');
  const expires = integer('package_expires_at_ms');
  const returnId = source('return_source_id');
  const packageId = source('package_source_id');
  const consentId = source('consent_source_id');
  const ids = [returnId, packageId, consentId].filter((id): id is string => id !== null);
  if (new Set(ids).size !== ids.length) throw new TypeError('DUPLICATE_SIGNATURE_SOURCE');
  const checks = {
    qc_approved: flag('qc_approved') === true,
    taxpayer_identity_verified: (identity ?? legacy) === true,
    zero_open_exceptions: integer('open_exceptions', 0) === 0,
    final_return_locked: flag('final_return_locked') === true,
    consent_current: flag('consent_active') === true && approved !== null && consent === approved,
    package_current: approved !== null && packaged === approved,
    package_in_window: signaturePackageInWindow(issued, expires, now),
    sources_supplied: ids.length === 3,
  };
  return { checks, ids, returnId, packageId, consentId, approved, packaged, consent, issued, expires };
}
