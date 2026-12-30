import { createHash } from 'node:crypto';

export const RENEWAL_ROLES = ['operations', 'practice_manager', 'accountant', 'reviewer', 'senior_reviewer', 'cpa', 'ea', 'admin', 'super_admin'] as const;

export function renewalPlan(p: Readonly<Record<string, unknown>>, scope: {
  tenant_id: string; client_id: string; tax_case_id: string; tax_year: number;
}, prior?: { engagement_id: string; status: string }) {
  function invalid(): never { throw new Error('RENEWAL_INVALID_INPUT'); }
  function labels(raw: unknown): string[] {
    if (raw === undefined) return [];
    if (!Array.isArray(raw) || raw.length > 100) return invalid();
    const unique = new Map<string, string>();
    for (const item of raw) {
      if (typeof item !== 'string' || !item.trim() || item.length > 150 || /[\p{C}\p{Zl}\p{Zp}]/u.test(item))
        return invalid();
      const label = item.trim().replace(/\s+/g, ' ');
      if (!unique.has(label.toLowerCase())) unique.set(label.toLowerCase(), label);
    }
    return [...unique.values()];
  }
  function code(value: unknown) {
    if (typeof value !== 'string' || !/^[\w.:-]{1,80}$/.test(value)) return invalid();
    return value.toUpperCase();
  }
  const { tenant_id, client_id, tax_case_id, tax_year } = scope;
  if (![tenant_id, client_id, tax_case_id].every(v => typeof v === 'string' && v.trim()) ||
      !Number.isInteger(tax_year) || tax_year < 1900 || tax_year > 9998) return invalid();
  if (!p || typeof p !== 'object' || Array.isArray(p)) return invalid();
  const next = tax_year + 1;
  const requested = labels(p.prior_service_codes).map(code);
  const catalog = new Map<string, boolean>();
  if (p.service_catalog !== undefined) {
    if (!Array.isArray(p.service_catalog) || p.service_catalog.length > 250) return invalid();
    for (const row of p.service_catalog) {
      const key = code(row?.code);
      if (catalog.has(key) || typeof row.active !== 'boolean' || row.tax_year !== next ||
          row.tenant_id !== tenant_id) return invalid();
      catalog.set(key, row.active);
    }
  }
  const blockers: string[] = [];
  if (typeof prior?.engagement_id !== 'string' || !prior.engagement_id.trim() ||
      prior.engagement_id !== prior.engagement_id.trim() || /\p{C}/u.test(prior.engagement_id)) blockers.push('VERIFY_PRIOR_ENGAGEMENT');
  else if (!['FILED', 'CLOSED'].includes(prior.status)) blockers.push('REVIEW_CASE_STATUS');
  if (!requested.length) blockers.push('CONFIRM_SERVICE_SCOPE');
  if (!catalog.size) blockers.push('OBTAIN_CURRENT_CATALOG');
  const unavailable = requested.filter(key => !catalog.get(key));
  if (unavailable.length) blockers.push('RESOLVE_UNAVAILABLE_SERVICES');
  const services = blockers.length ? [] : requested.filter(key => catalog.get(key));
  const identity = [tenant_id, client_id, tax_case_id, next];
  const key = createHash('sha256').update(JSON.stringify(identity)).digest('hex');
  return {
    next, carryovers: labels(p.carryover_items), docs: labels(p.prior_year_document_types),
    details: { blockers, proposed_services: services, unavailable_services: unavailable,
      inactive_services: unavailable.filter(key => catalog.has(key)),
      unlisted_services: unavailable.filter(key => !catalog.has(key)),
      proposal_key: 'A50:' + key, catalog_verified: false, client_confirmed: false,
      checklist: [...blockers, 'VERIFY_SERVICE_TERMS', 'REVIEW_CARRYOVERS', 'OBTAIN_STAFF_APPROVAL', 'REQUEST_CLIENT_CONFIRMATION'] },
  };
}
