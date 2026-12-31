import { validA10Principal } from '../../../shared/a10ReviewHistory';
export const ARCHIVE_ROLES = ['operations', 'practice_manager', 'accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea', 'admin', 'super_admin'] as const;

export function archiveChecklist(p: Readonly<Record<string, unknown>>) {
  function flag(name: string, alias?: string) {
    const value = p[name];
    const alternate = alias ? p[alias] : undefined;
    if ((value !== undefined && typeof value !== 'boolean') ||
        (alternate !== undefined && typeof alternate !== 'boolean') ||
        (value !== undefined && alternate !== undefined && value !== alternate))
      throw new Error('ARCHIVE_INVALID_FLAG');
    return (value ?? alternate) === true;
  }
  const category = p.retention_category === undefined ? null : p.retention_category;
  if (category !== null && (typeof category !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(category)))
    throw new Error('ARCHIVE_INVALID_CATEGORY');
  const checks = {
    signed_engagement_letter: flag('signed_engagement_letter'),
    final_return_copy: flag('final_return_copy', 'signed_return_pdf'),
    signed_form_8879: flag('signed_form_8879', 'form_8879'),
    workpaper_index_complete: flag('workpaper_index_complete'),
    audit_trail_sealed: flag('audit_trail_sealed'),
    workpapers_bundle: flag('workpapers_bundle'),
    audit_log_export: flag('audit_log_export'),
    retention_category: category !== null,
  };
  const missing = Object.entries(checks).filter(([, ok]) => !ok).map(([name]) => name);
  function priorPin(value: unknown) {
    if (value === undefined) return null;
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error('ARCHIVE_INVALID_PIN');
    const { source_id, document_record_id, source_hash, document_version } = value as Record<string, unknown>;
    if (!validA10Principal(source_id) || !validA10Principal(document_record_id) || !validA10Principal(source_hash) ||
        typeof document_version !== 'number' || !Number.isSafeInteger(document_version) || document_version < 1)
      throw new Error('ARCHIVE_INVALID_PIN');
    return { source_id, document_record_id, source_hash, document_version };
  }
  return { checks, missing, category: category as string | null, expected: priorPin(p.expected_final_return_pin) };
}
