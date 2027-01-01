export function qualityChecks(payload: Readonly<Record<string, unknown>>) {
  function flag(key: string) {
    const value = payload[key];
    if (value !== undefined && typeof value !== 'boolean') throw new TypeError('QC_INVALID_FLAG');
    return value === true;
  }
  function integer(key: string, minimum: number) {
    const value = payload[key];
    if (value === undefined) return null;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < minimum)
      throw new TypeError('QC_INVALID_NUMBER');
    return value;
  }
  const source = payload.return_source_id;
  if (source !== undefined && (typeof source !== 'string' || !source.trim() || source.length > 128))
    throw new TypeError('QC_INVALID_SOURCE');
  const version = integer('reviewed_version', 1);
  const exceptions = integer('open_exceptions', 0);
  const diagnostics = integer('critical_diagnostics', 0);
  const checks = {
    second_level_review_signed: flag('second_level_review_signed'),
    zero_critical_diagnostics: diagnostics === 0,
    reconciliations_tied: flag('reconciliations_tied'),
    citations_verified: flag('citations_verified'),
    zero_open_exceptions: exceptions === 0,
    reviewed_snapshot_supplied: version !== null && source !== undefined,
  };
  return { checks, source, version, exceptions, diagnostics };
}

export function failedQualityChecks(checks: Record<string, boolean>) {
  return Object.keys(checks).filter(key => !checks[key]);
}
