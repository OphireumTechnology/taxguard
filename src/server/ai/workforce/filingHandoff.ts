import { createHash } from 'node:crypto';
import type { AICaseScope } from '../../../ai/types';

export function filingHandoff(scope: AICaseScope, payload: Readonly<Record<string, unknown>>) {
  const { tenant_id, client_id, tax_case_id, tax_year } = scope;
  if (![tenant_id, client_id, tax_case_id].every(v => typeof v === 'string' && v.trim()) ||
      !Number.isSafeInteger(tax_year)) throw new TypeError('INVALID_HANDOFF_SCOPE');
  const list = payload.included_forms;
  if (!Array.isArray(list) || !list.length || list.length > 100) throw new TypeError('INVALID_HANDOFF_FORMS');
  const forms: string[] = [];
  for (const entry of list) {
    if (typeof entry !== 'string' || !/^[A-Za-z0-9][A-Za-z0-9 ._()/&-]{0,79}$/.test(entry.trim()))
      throw new TypeError('INVALID_HANDOFF_FORM');
    forms.push(entry.trim().replace(/ +/g, ' ').toUpperCase());
  }
  if (new Set(forms).size !== forms.length) throw new TypeError('DUPLICATE_HANDOFF_FORM');
  forms.sort();
  const { package_source_id: source, package_version: version, readiness_passed: ready } = payload;
  if (source !== undefined && (typeof source !== 'string' || !source.trim() || source.length > 128))
    throw new TypeError('INVALID_HANDOFF_SOURCE');
  if (version !== undefined && (typeof version !== 'number' || !Number.isSafeInteger(version) || version < 1))
    throw new TypeError('INVALID_HANDOFF_VERSION');
  if (ready !== undefined && typeof ready !== 'boolean') throw new TypeError('INVALID_READINESS');
  const blockers: string[] = [];
  if (!source || !version) blockers.push('PACKAGE_REFERENCE_REQUIRED');
  if (ready !== true) blockers.push('A37_READINESS_REQUIRED');
  const metadata = { schema: 'A38-v2', tenant_id, client_id, tax_case_id, tax_year, forms,
    package_source_id: source ?? null, package_version: version ?? null, readiness_passed: ready ?? null };
  const checksum = createHash('sha256').update(JSON.stringify(metadata)).digest('hex');
  return { forms, checksum, blockers, source: source as string | undefined, version: version as number | undefined };
}
