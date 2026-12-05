import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  PROTECTED_SUPABASE_PROJECT_REFS, classifyDestination, isDevelopmentSafeDestination, isProtectedIdentityDestination,
  mentionsProtectedProject, supabaseProjectRefOf,
} from '../supabase/protectedDestination';
import { practiceStoreConfigured } from '../server/taxguard/practice/practiceStoreConfig';
import { configuredMfaResetProvider } from '../server/mfaResetProvider';
import { staffAccessDevelopmentConfigured } from '../server/routes/staff-access.routes';
import { validationTarget } from '../server/providerValidationTarget';
import { selectLedger } from '../server/taxguard/bookkeeping/ledgerBackend';
import { selectAccountingSyncStore } from '../server/taxguard/bookkeeping/accountingSyncStore';
import { assessStagingConfiguration } from '../server/config/stagingConfiguration';
import { validateStagingEnvironment } from '../server/config/stagingEnvironmentValidator';

// Master Development 17.5, Phase 02: both the documented production project and the project the live site
// actually uses are protected; development and validation runtimes can never address either of them.
const DOCUMENTED = 'cvrlhixxczerytiocxid';
const LIVE = 'yialkjanoxqrlcsbykzc';
const SAFE = 'abcdefghijklmnopqrst';
// Synthetic, obviously fake credentials; never a real key.
const FAKE_SERVICE_KEY = 'synthetic-service-role-key-for-tests';

const destinations = (ref: string) => [
  `https://${ref}.supabase.co`,
  `https://${ref}.supabase.co/`,
  `https://${ref.toUpperCase()}.SUPABASE.CO`,
  `https://${ref}.supabase.co.`,
  `postgresql://postgres:pw@db.${ref}.supabase.co:5432/postgres`,
  `postgresql://postgres.${ref}:pw@aws-0-us-east-1.pooler.supabase.com:6543/postgres`,
  `https://proxy.example.test/${ref}`,
];

describe('protected project authority', () => {
  it('protects both project references', () => {
    expect([...PROTECTED_SUPABASE_PROJECT_REFS].sort()).toEqual([DOCUMENTED, LIVE].sort());
  });

  it.each([DOCUMENTED, LIVE])('classifies every form of %s as protected', ref => {
    for (const d of destinations(ref)) {
      expect(classifyDestination(d).kind, d).toBe('PROTECTED');
      expect(isProtectedIdentityDestination(d), d).toBe(true);
      expect(isDevelopmentSafeDestination(d), d).toBe(false);
      expect(mentionsProtectedProject(d), d).toBe(true);
    }
  });

  it.each(['https://destriataxservices.com', 'https://api.destriataxservices.com/api', 'https://www.artaxserv.com'])('protects the production host %s', host => {
    expect(classifyDestination(host)).toEqual({ kind: 'PROTECTED', reason: 'PROTECTED_SITE_HOST' });
  });

  it('admits a hosted non-production project and loopback, and reports its reference', () => {
    expect(classifyDestination(`https://${SAFE}.supabase.co`)).toEqual({ kind: 'UNPROTECTED', projectRef: SAFE });
    expect(supabaseProjectRefOf(`postgresql://postgres.${SAFE}:pw@aws-0-eu-west-1.pooler.supabase.com:6543/postgres`)).toBe(SAFE);
    expect(isDevelopmentSafeDestination('http://127.0.0.1:54321')).toBe(true);
  });

  it('does not treat a lookalike host as the protected project, and does not let one through either', () => {
    // A protected ref embedded in a longer label is not the project; it is still refused because it mentions one.
    expect(isDevelopmentSafeDestination(`https://x${LIVE}.supabase.co`)).toBe(false);
    expect(isDevelopmentSafeDestination(`https://${LIVE}.attacker.example`)).toBe(false);
  });

  it.each([
    ['empty', '', 'EMPTY'],
    ['whitespace', '   ', 'EMPTY'],
    ['not a URL', 'yialk project', 'MALFORMED'],
    ['an unsupported protocol', 'ftp://files.example.test', 'UNSUPPORTED_PROTOCOL'],
    ['a pooler without a project user', 'postgresql://postgres:pw@aws-0-us-east-1.pooler.supabase.com:6543/postgres', 'POOLER_PROJECT_UNKNOWN'],
  ])('fails closed for %s', (_case, raw, reason) => {
    expect(classifyDestination(raw)).toEqual({ kind: 'UNCLASSIFIABLE', reason });
    expect(isDevelopmentSafeDestination(raw)).toBe(false);
  });
});

describe('development-only privileged operations refuse protected projects', () => {
  afterEach(() => vi.unstubAllEnvs());

  function developmentAgainst(url: string) {
    vi.stubEnv('NODE_ENV', 'development');
    vi.stubEnv('SUPABASE_URL', url);
    vi.stubEnv('SUPABASE_SERVICE_ROLE_KEY', FAKE_SERVICE_KEY);
    vi.stubEnv('TAXGUARD_TENANT_ID', 'tenantSynthetic');
    vi.stubEnv('TAXGUARD_PRACTICE_STORE', 'durable');
    vi.stubEnv('TAXGUARD_MFA_RESET_PROVIDER', 'supabase-admin');
    vi.stubEnv('TAXGUARD_STAFF_ACCESS_DEVELOPMENT_ENABLED', 'true');
    vi.stubEnv('TAXGUARD_LEDGER_STORE', 'durable');
    vi.stubEnv('TAXGUARD_ACCOUNTING_SYNC_STORE', 'durable');
  }

  it.each([DOCUMENTED, LIVE])('refuses every development store and provider for %s', ref => {
    developmentAgainst(`https://${ref}.supabase.co`);
    expect(practiceStoreConfigured()).toBe(false);
    expect(configuredMfaResetProvider(process.env)).toBeNull();
    expect(staffAccessDevelopmentConfigured()).toBe(false);
    expect(selectLedger().mode).toBe('unavailable');
    expect(selectAccountingSyncStore()).toBeNull();
  });

  it('refuses a malformed project URL rather than guessing', () => {
    developmentAgainst('https://');
    expect(practiceStoreConfigured()).toBe(false);
    expect(configuredMfaResetProvider(process.env)).toBeNull();
    expect(staffAccessDevelopmentConfigured()).toBe(false);
  });

  it('still allows the development practice store for a verified non-production project', () => {
    developmentAgainst(`https://${SAFE}.supabase.co`);
    expect(practiceStoreConfigured()).toBe(true);
    expect(staffAccessDevelopmentConfigured()).toBe(true);
  });

  it('never opens the development practice store in production, whatever the project', () => {
    developmentAgainst(`https://${SAFE}.supabase.co`);
    vi.stubEnv('NODE_ENV', 'production');
    expect(practiceStoreConfigured()).toBe(false);
  });
});

describe('validation and staging configuration refuse protected projects', () => {
  it.each([DOCUMENTED, LIVE])('provider validation refuses %s', ref => {
    const target = validationTarget({
      NODE_ENV: 'development', TAXGUARD_VALIDATION_CONFIRM: 'non-production',
      TAXGUARD_VALIDATION_SUPABASE_URL: `https://${ref}.supabase.co`, TAXGUARD_VALIDATION_PROJECT_REF: ref,
      TAXGUARD_VALIDATION_SERVICE_ROLE_KEY: FAKE_SERVICE_KEY, TAXGUARD_VALIDATION_ANON_KEY: 'synthetic-anon-key',
    } as NodeJS.ProcessEnv);
    expect(target).toMatchObject({ ok: false, reason: 'REFUSED_PROTECTED_PROJECT' });
  });

  it.each([DOCUMENTED, LIVE])('staging configuration refuses %s as the staging project', ref => {
    const issues = assessStagingConfiguration({ SUPABASE_URL: `https://${ref}.supabase.co` }).issues;
    expect(issues).toContainEqual({ field: 'SUPABASE_URL', code: 'PROTECTED_PRODUCTION_PROJECT_REFUSED' });
    const validation = validateStagingEnvironment({ SUPABASE_URL: `https://${ref}.supabase.co`, DATABASE_URL: `postgresql://x@db.${ref}.supabase.co/postgres` });
    expect(validation.issues).toContainEqual({ area: 'PROJECT', field: 'DATABASE_URL', code: 'PROTECTED_PRODUCTION_PROJECT_REFUSED' });
    expect(validation.releaseAuthorized).toBe(false);
  });
});
