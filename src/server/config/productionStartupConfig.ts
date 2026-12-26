import { developmentSettingsPresent } from './environmentRegistry';
import { PRODUCTION_HOSTS, validateStagingEnvironment } from './stagingEnvironmentValidator';
import { isProtectedOrMalformedDestination } from '../../supabase/protectedDestination';

type Environment = Readonly<Record<string, string | undefined>>;

/** Strict, environment-specific CORS. Never accept production browsers in staging. */
export function allowedProductionOrigins(env: Environment): readonly string[] {
  if (env.TAXGUARD_DEPLOYMENT_ENVIRONMENT !== 'staging') {
    return PRODUCTION_HOSTS.map(host => `https://${host}`);
  }
  const raw = env.TAXGUARD_STAGING_APP_ORIGIN;
  if (!raw || isProtectedOrMalformedDestination(raw)) return [];
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || u.search || u.hash ||
        !['/', ''].includes(u.pathname) || raw.trim() !== raw) return [];
    return [u.origin];
  } catch { return []; }
}

/** Pure, names/codes-only decision. Validate staging at startup before any server imports can reach services.
 * Staging must provide the same configuration validated offline, including frontend destination metadata.
 * Neither this check nor a successful start authorizes migrations or enables route cutover.
 */
export function productionStartupIssues(env: Environment): string[] {
  const issues = developmentSettingsPresent(env).map(name => `${name}:DEVELOPMENT_SHORTCUT_DENIED`);
  if (env.TAXGUARD_INTEGRATIONS_MODE === 'sandbox') issues.push('TAXGUARD_INTEGRATIONS_MODE:LOCAL_TEST_DOUBLE_REFUSED');
  if ((env.TAXGUARD_MALWARE_SCANNER ?? '').toLowerCase() === 'fake') issues.push('TAXGUARD_MALWARE_SCANNER:FAKE_SCANNER_DENIED');
  if (env.VITE_APP_ENV === 'staging' && env.TAXGUARD_DEPLOYMENT_ENVIRONMENT !== 'staging') {
    issues.push('TAXGUARD_DEPLOYMENT_ENVIRONMENT:STAGING_IDENTITY_REQUIRED');
  }
  if (env.TAXGUARD_DEPLOYMENT_ENVIRONMENT === 'staging') {
    for (const issue of validateStagingEnvironment(env).issues) issues.push(`${issue.field}:${issue.code}`);
  }
  return [...new Set(issues)];
}
