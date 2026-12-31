const rules = new Map<string, [string, string]>([
  ['IND-031-04', ['PRIOR_YEAR_AGI_MISMATCH', 'Check the primary taxpayer’s prior-year AGI or prior-year PIN against the original filing.']],
  ['IND-517-01', ['DEPENDENCY_STATUS_CONFLICT', 'Review whether another filer can claim the taxpayer and verify the dependency indicator before any correction.']],
  ['R0000-500-01', ['PRIMARY_SSN_NAME_MISMATCH', 'Check the primary taxpayer’s name and SSN against identity records through the secure workspace.']],
  ['F8962-070', ['MISSING_FORM_8962', 'Review Marketplace coverage and Form 1095-A. Determine whether Form 8962 or an explanation is needed.']],
]);

export function rejectionPlan(input: Readonly<Record<string, unknown>>) {
  const value = input.rejection_code;
  if (typeof value !== 'string' || !/^[a-z][a-z0-9]{0,15}(?:-[a-z0-9]{1,16}){1,4}$/i.test(value.trim()))
    throw new TypeError('INVALID_REJECTION_CODE');
  const code = value.trim().toUpperCase();
  const match = rules.get(code);
  const category = match?.[0] ?? 'UNMAPPED_MEF_RULE';
  const remediation = match?.[1] ?? 'Escalate to a CPA/EA to check the issuing authority’s rule for this tax year.';
  const { rejection_source_id: notice, return_source_id: snapshot, rejected_return_version: version } = input;
  for (const id of [notice, snapshot]) {
    if (id !== undefined && (typeof id !== 'string' || !id.trim() || id !== id.trim() || id.length > 128))
      throw new TypeError('INVALID_REJECTION_REFERENCE');
  }
  if (notice !== undefined && notice === snapshot) throw new TypeError('DUPLICATE_REJECTION_REFERENCE');
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1))
    throw new TypeError('INVALID_REJECTED_VERSION');
  return { code, category, remediation, known: !!match, notice: notice as string | undefined,
    snapshot: snapshot as string | undefined, version: version as number | undefined,
    steps: ['Match the rejection to the filed return and confirm the rule for the filing year.', remediation,
      'Document the proposed change for preparer review. Repeat validation and obtain fresh authorization before resubmission.'] };
}
