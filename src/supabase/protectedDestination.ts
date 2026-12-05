/**
 * Centralized Protected Production Destination & Project Authority (Master Recovery 20.0 / Section 15)
 *
 * Public deployment identifiers supplied by the project owner; never credentials. Both Supabase projects stay
 * protected until their ownership and environment classification are independently verified:
 *   - cvrlhixxczerytiocxid: named as production in repository documentation;
 *   - yialkjanoxqrlcsbykzc: the live TaxGuard production Supabase project used by destriataxservices.com.
 *
 * Classification parses the destination (an https project URL or a postgres connection string) and compares the
 * exact project reference taken from the hostname, or from the pooler user name, never a bare substring of the
 * hostname. Development-only guards must call isDevelopmentSafeDestination, which fails closed: a destination that
 * cannot be confidently classified is treated as unsafe.
 *
 * This module is shared by the browser bundle and the server: no Node APIs.
 */

export const PROTECTED_SUPABASE_PROJECT_REFS: readonly string[] = Object.freeze([
  'cvrlhixxczerytiocxid',
  'yialkjanoxqrlcsbykzc',
]);

/** Production site and API hosts. A development or validation runtime must never treat these as its own project. */
export const PROTECTED_SITE_HOSTS: readonly string[] = Object.freeze([
  'artaxserv.com',
  'www.artaxserv.com',
  'api.artaxserv.com',
  'destriataxservices.com',
  'www.destriataxservices.com',
  'api.destriataxservices.com',
]);

/** Combined list of protected Supabase project hosts and production web/API hosts. */
export const PROTECTED_PRODUCTION_HOSTS: readonly string[] = Object.freeze([
  'cvrlhixxczerytiocxid.supabase.co',
  'db.cvrlhixxczerytiocxid.supabase.co',
  'yialkjanoxqrlcsbykzc.supabase.co',
  'db.yialkjanoxqrlcsbykzc.supabase.co',
  ...PROTECTED_SITE_HOSTS,
]);

export type DestinationClassification =
  | { kind: 'PROTECTED'; reason: 'PROTECTED_PROJECT_REF' | 'PROTECTED_SITE_HOST' }
  | { kind: 'UNPROTECTED'; projectRef: string | null }
  | { kind: 'UNCLASSIFIABLE'; reason: 'EMPTY' | 'MALFORMED' | 'UNSUPPORTED_PROTOCOL' | 'POOLER_PROJECT_UNKNOWN' };

const SUPABASE_REF = /^[a-z0-9]{20}$/;
const SUPABASE_PROJECT_HOST = /^(?:db\.)?([a-z0-9]{20})\.supabase\.(?:co|in)$/;
const SUPABASE_POOLER_HOST = /\.pooler\.supabase\.com$/;
const PROTOCOLS = new Set(['https:', 'http:', 'postgres:', 'postgresql:']);

function normalizedHost(url: URL): string {
  return url.hostname.toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
}

function protectedRefOf(raw: string | undefined | null): string | null {
  try {
    const url = new URL(String(raw).trim());
    const host = normalizedHost(url);
    const m = SUPABASE_PROJECT_HOST.exec(host);
    if (m) return m[1];
    const user = decodeURIComponent(url.username).toLowerCase();
    const p = /^[a-z_]+\.([a-z0-9]{20})$/.exec(user);
    return p ? p[1] : null;
  } catch {
    return null;
  }
}

/**
 * The Supabase project reference a destination addresses, or null when it does not address a hosted Supabase
 * project. Pooler connection strings carry the reference in the user name (`postgres.<ref>`).
 */
export function supabaseProjectRefOf(raw: string | undefined | null): string | null {
  const c = classifyDestination(raw);
  return c.kind === 'UNPROTECTED' ? c.projectRef : c.kind === 'PROTECTED' ? protectedRefOf(raw) : null;
}

export function classifyDestination(raw: string | undefined | null): DestinationClassification {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (!text) return { kind: 'UNCLASSIFIABLE', reason: 'EMPTY' };
  let url: URL;
  try {
    url = new URL(text);
  } catch {
    return { kind: 'UNCLASSIFIABLE', reason: 'MALFORMED' };
  }
  if (!PROTOCOLS.has(url.protocol)) return { kind: 'UNCLASSIFIABLE', reason: 'UNSUPPORTED_PROTOCOL' };
  const host = normalizedHost(url);
  if (!host) return { kind: 'UNCLASSIFIABLE', reason: 'MALFORMED' };
  if (PROTECTED_SITE_HOSTS.includes(host)) return { kind: 'PROTECTED', reason: 'PROTECTED_SITE_HOST' };

  // Exact label match: a protected reference anywhere in the hostname's labels (custom domains, branches).
  const labels = host.split('.');
  if (labels.some((label) => PROTECTED_SUPABASE_PROJECT_REFS.includes(label))) {
    return { kind: 'PROTECTED', reason: 'PROTECTED_PROJECT_REF' };
  }

  let projectRef: string | null = null;
  const direct = SUPABASE_PROJECT_HOST.exec(host);
  if (direct) projectRef = direct[1];
  else if (SUPABASE_POOLER_HOST.test(host)) {
    let user = '';
    try {
      user = decodeURIComponent(url.username).toLowerCase();
    } catch {
      return { kind: 'UNCLASSIFIABLE', reason: 'MALFORMED' };
    }
    const pooled = /^[a-z_]+\.([a-z0-9]{20})$/.exec(user);
    if (!pooled || !SUPABASE_REF.test(pooled[1])) {
      return { kind: 'UNCLASSIFIABLE', reason: 'POOLER_PROJECT_UNKNOWN' };
    }
    projectRef = pooled[1];
  }

  if (projectRef && PROTECTED_SUPABASE_PROJECT_REFS.includes(projectRef)) {
    return { kind: 'PROTECTED', reason: 'PROTECTED_PROJECT_REF' };
  }

  // Fail closed on a protected reference anywhere else in the destination (user name, path, query).
  const lower = text.toLowerCase();
  if (PROTECTED_SUPABASE_PROJECT_REFS.some((ref) => lower.includes(ref))) {
    return { kind: 'PROTECTED', reason: 'PROTECTED_PROJECT_REF' };
  }

  return { kind: 'UNPROTECTED', projectRef };
}

/** True only for a destination positively classified as protected (production project or production host). */
export function isProtectedIdentityDestination(raw?: string | null): boolean {
  return classifyDestination(raw).kind === 'PROTECTED';
}

/**
 * Guard for development-only and validation-only privileged operations: true only when the destination parses
 * and is positively classified as not protected. Empty, malformed, unsupported and ambiguous pooler
 * destinations are refused.
 */
export function isDevelopmentSafeDestination(raw?: string | null): boolean {
  return classifyDestination(raw).kind === 'UNPROTECTED';
}

/** Fail-closed inverse of isDevelopmentSafeDestination for callers checking whether to refuse a destination. */
export function isProtectedOrMalformedDestination(raw?: string | null): boolean {
  return !isDevelopmentSafeDestination(raw);
}

/** Exact match against protected Supabase project references. */
export function isProtectedProjectRef(ref?: string | null): boolean {
  if (typeof ref !== 'string') return false;
  return PROTECTED_SUPABASE_PROJECT_REFS.includes(ref.trim().toLowerCase());
}

/** True when any value mentions a protected project reference (for offline configuration validators). */
export function mentionsProtectedProject(value: string | undefined | null): boolean {
  if (typeof value !== 'string' || !value) return false;
  const lower = value.toLowerCase();
  return PROTECTED_SUPABASE_PROJECT_REFS.some((ref) => lower.includes(ref));
}

/** Alias preserved for Master Development 18.0 callers. */
export const containsProtectedProjectRef = mentionsProtectedProject;
