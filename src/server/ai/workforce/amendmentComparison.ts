export function compareAmendment(p: Readonly<Record<string, unknown>>) {
  function cents(value: unknown, signed = false) {
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || (!signed && value < 0))
      throw new Error('AMENDMENT_INVALID_INPUT');
    return value;
  }
  function reference(value: unknown) {
    if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,128}$/.test(value))
      throw new Error('AMENDMENT_INVALID_INPUT');
    return value;
  }
  const originalTax = cents(p.original_tax_cents);
  const correctedTax = cents(p.corrected_tax_cents);
  const reason = typeof p.amendment_reason === 'string' ? p.amendment_reason.trim() : '';
  if (reason.length < 5 || reason.length > 500) throw new Error('AMENDMENT_INVALID_INPUT');
  const rows = p.amendment_items === undefined ? [] : p.amendment_items;
  if (!Array.isArray(rows) || rows.length > 100) throw new Error('AMENDMENT_INVALID_INPUT');
  const seen = new Set<string>();
  const changes = [];
  for (const row of rows) {
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw new Error('AMENDMENT_INVALID_INPUT');
    const line = reference(row.line).toUpperCase();
    if (seen.has(line)) throw new Error('AMENDMENT_INVALID_INPUT');
    seen.add(line);
    const before = cents(row.original_cents, true);
    const after = cents(row.corrected_cents, true);
    if (!Number.isSafeInteger(after - before)) throw new Error('AMENDMENT_INVALID_INPUT');
    const source = reference(row.source_id);
    const version = cents(row.document_version);
    if (!version) throw new Error('AMENDMENT_INVALID_INPUT');
    if (before !== after) changes.push({ line, before, after, delta: after - before, source, version });
  }
  const filing = p.original_filing_version === undefined ? null : cents(p.original_filing_version);
  if (filing === 0) throw new Error('AMENDMENT_INVALID_INPUT');
  const procedure = p.procedure_id === undefined ? null : reference(p.procedure_id);
  const originalSource = p.original_filing_source_id === undefined ? null : reference(p.original_filing_source_id);
  const procedureSource = p.procedure_source_id === undefined ? null : reference(p.procedure_source_id);
  const procedureVersion = p.procedure_document_version === undefined ? null : cents(p.procedure_document_version);
  if ((originalSource && filing === null) || (procedureSource && (!procedure || !procedureVersion)) || procedureVersion === 0)
    throw new Error('AMENDMENT_INVALID_INPUT');
  const steps = [
    ...(filing === null ? ['OBTAIN_ORIGINAL_VERSION'] : ['VERIFY_ORIGINAL_VERSION']),
    ...(changes.length ? ['VERIFY_CHANGED_ITEMS'] : ['REQUEST_CHANGED_ITEMS']),
    ...(procedure ? ['VERIFY_PROCEDURE_APPROVAL'] : ['REQUEST_APPROVED_PROCEDURE']),
    'CPA_EA_REVIEW',
  ];
  return { originalTax, correctedTax, reason, varianceCents: correctedTax - originalTax, filing, procedure, originalSource, procedureSource, procedureVersion, changes, steps };
}
