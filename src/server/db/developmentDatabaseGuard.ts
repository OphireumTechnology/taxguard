/**
 * The development schema and demo seed may only ever touch a database on this machine. The message names the rule and
 * never echoes the connection string.
 */
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '[::1]']);

export class DevelopmentDatabaseRefused extends Error {
  readonly code = 'DEVELOPMENT_DATABASE_REFUSED';
}

export function assertLocalDevelopmentDatabase(env: Record<string, string | undefined>): void {
  if (env.NODE_ENV === 'production') {
    throw new DevelopmentDatabaseRefused('The development schema and demo accounts are not available in production.');
  }
  const url = env.DATABASE_URL?.trim();
  if (!url) return;
  let parsed: URL | null = null;
  try { parsed = new URL(url); } catch { /* refused below */ }
  // libpq-style ?host= and ?hostaddr= override the authority host, so any such parameter is refused as well.
  const overridden = parsed ? [...parsed.searchParams.keys()].some(key => /^host(addr)?$/i.test(key)) : true;
  if (!parsed || overridden || !LOOPBACK_HOSTS.has(parsed.hostname.toLowerCase())) {
    throw new DevelopmentDatabaseRefused('The development server applies its own schema and demo accounts, so DATABASE_URL must point to this machine.');
  }
}
