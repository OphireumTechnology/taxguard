export function filingChecklist(payload: Readonly<Record<string, unknown>>) {
  function flag(key: string) {
    const value = payload[key];
    if (value !== undefined && typeof value !== 'boolean') throw new TypeError('INVALID_FILING_FLAG');
    return value === true;
  }
  function numberField(key: string, min = 1) {
    const value = payload[key];
    if (value === undefined) return null;
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < min)
      throw new TypeError('INVALID_FILING_NUMBER');
    return value;
  }
  const references = new Set<string>();
  const records = ['return', 'signature', 'release', 'authorization', 'validation'].map(kind => {
    const id = payload[kind + '_source_id'];
    if (id !== undefined) {
      if (typeof id !== 'string' || !id.trim() || id.length > 128 || references.has(id))
        throw new TypeError('INVALID_FILING_REFERENCE');
      references.add(id);
    }
    return { kind, source_id: typeof id === 'string' ? id : null,
      return_version: numberField(kind === 'return' ? 'return_version' : kind + '_return_version') };
  });
  const version = records[0]?.return_version;
  const checks = {
    form_8879_signed: flag('form_8879_signed'),
    cpa_release_recorded: flag('cpa_release_recorded'),
    zero_blocking_diagnostics: numberField('blocking_diagnostics', 0) === 0,
    filing_authorization_confirmed: flag('filing_authorization_confirmed'),
    package_validated: flag('package_validated'),
    evidence_supplied: references.size === records.length,
    versions_match: version != null && records.every(row => row.return_version === version),
  };
  return { checks, records };
}
