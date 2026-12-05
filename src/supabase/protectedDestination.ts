/**
 * Centralized Protected Production Destination & Project Guard (Phase 06)
 *
 * Public deployment identifiers supplied by the project owner; never credentials.
 * Protects BOTH identified production Supabase project references
 * (`cvrlhixxczerytiocxid` and `yialkjanoxqrlcsbykzc`) and production hosts
 * from accidental development, staging, or validation access.
 */

export const PROTECTED_SUPABASE_PROJECT_REFS = Object.freeze([
  'cvrlhixxczerytiocxid',
  'yialkjanoxqrlcsbykzc',
] as const);

export const PROTECTED_PRODUCTION_HOSTS = Object.freeze([
  'cvrlhixxczerytiocxid.supabase.co',
  'db.cvrlhixxczerytiocxid.supabase.co',
  'yialkjanoxqrlcsbykzc.supabase.co',
  'db.yialkjanoxqrlcsbykzc.supabase.co',
  'destriataxservices.com',
  'www.destriataxservices.com',
  'api.destriataxservices.com',
  'artaxserv.com',
  'www.artaxserv.com',
  'api.artaxserv.com',
] as const);

const protectedHostSet = new Set<string>(PROTECTED_PRODUCTION_HOSTS);

/** Returns true if a project ref string matches any protected Supabase project ref. */
export function isProtectedProjectRef(ref?: string | null): boolean {
  if (typeof ref !== 'string') return false;
  const normalized = ref.trim().toLowerCase();
  return (PROTECTED_SUPABASE_PROJECT_REFS as readonly string[]).includes(normalized);
}

/** Returns true if an arbitrary URL, connection string, or config value contains a protected Supabase project ref. */
export function containsProtectedProjectRef(raw?: string | null): boolean {
  if (typeof raw !== 'string') return false;
  const lower = raw.toLowerCase();
  return PROTECTED_SUPABASE_PROJECT_REFS.some((ref) => lower.includes(ref));
}

/**
 * Checks whether a URL or connection string points at a protected production destination
 * (either protected Supabase project via HTTPS, direct DB host, or pooler username,
 * or a production web/API host).
 */
export function isProtectedIdentityDestination(raw?: string): boolean {
  if (!raw || typeof raw !== 'string') return false;
  const trimmed = raw.trim();
  if (!trimmed) return false;
  if (containsProtectedProjectRef(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    const host = parsed.hostname.toLowerCase().replace(/\.$/, '');
    if (protectedHostSet.has(host)) return true;
    const decodedUser = decodeURIComponent(parsed.username || '').toLowerCase();
    if (decodedUser && containsProtectedProjectRef(decodedUser)) return true;
    return false;
  } catch {
    return false;
  }
}

/**
 * Fail-closed destination check for development-only and non-production runtime paths:
 * returns true (refuse) if the destination is missing, malformed, or points at any
 * protected production Supabase project or production host.
 */
export function isProtectedOrMalformedDestination(raw?: string | null): boolean {
  if (typeof raw !== 'string' || !raw.trim()) return true;
  const trimmed = raw.trim();
  if (isProtectedIdentityDestination(trimmed)) return true;
  try {
    const parsed = new URL(trimmed);
    return !parsed.hostname;
  } catch {
    return true;
  }
}
