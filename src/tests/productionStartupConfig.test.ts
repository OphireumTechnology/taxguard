import { afterEach, describe, expect, it, vi } from 'vitest';
import { allowedProductionOrigins, productionStartupIssues } from '../server/config/productionStartupConfig';
import { getAuthorizedAdminRecoveryRedirectUrl, getAuthorizedRecoveryRedirectUrl } from '../config/authRecoveryPolicy';
import { AdminRecoveryRateLimiter, processAdminRecoveryRequest } from '../server/adminRecoveryLimiter';

const STAGING = 'https://staging.taxguard.test';
const ADMIN = STAGING + '/admin/reset-password';
const CLIENT = STAGING + '/portal/reset-password';
const PROD = 'https://destriataxservices.com';
afterEach(() => vi.unstubAllEnvs());

describe('production and staging startup isolation', () => {
  it('refuses development-only settings and sandbox providers without logging their values', () => {
    const issues = productionStartupIssues({ NODE_ENV: 'production', SEED_STAFF_PASSWORD: 'sensitive-test-value',
      TAXGUARD_INTEGRATIONS_MODE: 'sandbox', TAXGUARD_MALWARE_SCANNER: 'fake' });
    expect(issues).toEqual(['SEED_STAFF_PASSWORD:DEVELOPMENT_SHORTCUT_DENIED',
      'TAXGUARD_INTEGRATIONS_MODE:LOCAL_TEST_DOUBLE_REFUSED','TAXGUARD_MALWARE_SCANNER:FAKE_SCANNER_DENIED']);
    expect(issues.join(' ')).not.toContain('sensitive-test-value');
    expect(productionStartupIssues({ NODE_ENV: 'production', SEED_STAFF_PASSWORD: '' })).toEqual([]);
  });
  it('does not start a staging runtime with missing isolation metadata', () => {
    expect(productionStartupIssues({ NODE_ENV: 'production', TAXGUARD_DEPLOYMENT_ENVIRONMENT: 'staging' }))
      .toContain('TAXGUARD_STAGING_PROJECT_REF:STAGING_PROJECT_CONFIRMATION_REQUIRED');
  });
  it('keeps CORS origin allowlists mutually exclusive', () => {
    expect(allowedProductionOrigins({ NODE_ENV: 'production' })).toContain(PROD);
    expect(allowedProductionOrigins({ NODE_ENV: 'production' })).not.toContain(STAGING);
    expect(allowedProductionOrigins({ TAXGUARD_DEPLOYMENT_ENVIRONMENT: 'staging', TAXGUARD_STAGING_APP_ORIGIN: STAGING })).toEqual([STAGING]);
    for (const origin of [undefined, PROD, 'http://staging.taxguard.test', STAGING + '/route', 'https://api.destriataxservices.com']) {
      expect(allowedProductionOrigins({ TAXGUARD_DEPLOYMENT_ENVIRONMENT: 'staging', TAXGUARD_STAGING_APP_ORIGIN: origin })).toEqual([]);
    }
  });
  it('uses only the configured staging recovery host in the browser; no live fallback', () => {
    vi.stubEnv('VITE_APP_ENV', 'staging');
    vi.stubEnv('VITE_AUTH_RECOVERY_REDIRECT_URL', CLIENT);
    expect(getAuthorizedRecoveryRedirectUrl()).toBe(CLIENT);
    expect(getAuthorizedAdminRecoveryRedirectUrl()).toBe(ADMIN);
    expect(() => getAuthorizedRecoveryRedirectUrl(PROD + '/portal/reset-password')).toThrow();
    expect(() => getAuthorizedAdminRecoveryRedirectUrl(PROD + '/admin/reset-password')).toThrow();
    vi.stubEnv('VITE_AUTH_RECOVERY_REDIRECT_URL', '');
    expect(() => getAuthorizedAdminRecoveryRedirectUrl()).toThrow();
    expect(() => getAuthorizedRecoveryRedirectUrl()).toThrow();
  });
  it('admin recovery dispatch uses the server-configured staging host and refuses a production redirect', async () => {
    vi.stubEnv('TAXGUARD_DEPLOYMENT_ENVIRONMENT', 'staging');
    vi.stubEnv('TAXGUARD_STAGING_APP_ORIGIN', STAGING);
    const dispatchRecovery = vi.fn(async () => ({}));
    const deps = { isProduction: true, limiter: new AdminRecoveryRateLimiter(), dispatchRecovery };
    const denied = await processAdminRecoveryRequest({ email: 'admin@example.test', redirectTo: PROD + '/admin/reset-password', ip: '127.0.0.1' }, deps);
    expect(denied.status).toBe(400);
    expect(dispatchRecovery).not.toHaveBeenCalled();
    const allowed = await processAdminRecoveryRequest({ email: 'admin@example.test', redirectTo: ADMIN, ip: '127.0.0.1' }, deps);
    expect(allowed.status).toBe(200);
    expect(dispatchRecovery).toHaveBeenCalledWith('admin@example.test', ADMIN);
  });
});
