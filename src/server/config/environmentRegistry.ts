/**
 * Every environment setting that TaxGuard reads (MR36). One place to look up what a setting does, who needs it and where
 * it must not be set. `.env.example` is generated from this file (npx tsx scripts/generate-env-example.ts), the staging
 * validator takes its refused development settings from it, and environmentRegistry.test.ts fails when server code
 * reads a name that is not listed here. Names and explanations only: never put a value in this file.
 *
 * production   the production server refuses or cannot work without it
 * staging      needed only to validate a staging configuration
 * optional     has a safe default, or turns on an approved feature
 * provider     belongs to an external provider that must be commissioned first; unset keeps the feature off
 * development  local development and tests only; refused by the staging validator, refused by a production server
 * host         set by the hosting platform or the build
 * deprecated   no code reads it any more; kept so that an old configuration can be recognised and cleaned up
 */
export type SettingClass = 'production' | 'staging' | 'optional' | 'provider' | 'development' | 'host' | 'deprecated';
export interface EnvironmentSetting { name: string; class: SettingClass; secret: boolean; about: string }

const define = (cls: SettingClass, secret: boolean, entries: Record<string, string>): EnvironmentSetting[] =>
  Object.entries(entries).map(([name, about]) => ({ name, class: cls, secret, about }));

export const ENVIRONMENT_SETTINGS: readonly EnvironmentSetting[] = Object.freeze([
  ...define('production', false, {
    TAXGUARD_TENANT_ID: 'The one tenant this deployment serves.',
    SUPABASE_URL: 'Supabase project URL used by the server.',
    VITE_SUPABASE_URL: 'The same project URL, built into the browser bundle.',
    VITE_API_BASE_URL: 'HTTPS origin of the API, built into the browser bundle.',
  }),
  ...define('production', true, {
    SUPABASE_SERVICE_ROLE_KEY: 'Server-only Supabase key. Never expose it to the browser.',
    SUPABASE_ANON_KEY: 'Public Supabase key used by the server. Must differ from the service role key.',
    VITE_SUPABASE_ANON_KEY: 'The same public key, built into the browser bundle.',
    SESSION_SIGNING_SECRET: 'Signs session tokens. The production server refuses to sign without it.',
  }),
  ...define('staging', false, {
    TAXGUARD_DEPLOYMENT_ENVIRONMENT: 'Name of the environment shown by health checks. The staging validator requires "staging".',
    VITE_APP_ENV: 'Environment name built into the browser bundle. The staging validator requires "staging".',
    TAXGUARD_STAGING_API_ORIGIN: 'HTTPS origin of the staging API.',
    TAXGUARD_STAGING_APP_ORIGIN: 'HTTPS origin of the staging web app.',
    TAXGUARD_STAGING_PROJECT_REF: 'Supabase project reference of staging, repeated as a confirmation.',
    TAXGUARD_PRODUCTION_PROJECT_REF: 'Supabase project reference of production. Staging uses it to prove that it is a different project; production uses it to verify its destination.',
    TAXGUARD_PRODUCTION_TENANT_ID: 'Production tenant, so that staging can prove it uses another one.',
    TAXGUARD_MFA_PROVIDER_VALIDATION_RECORDED: '"true" only after the MFA reset provider was validated and the result recorded.',
  }),
  ...define('staging', true, {
    TAXGUARD_CONSULTATION_FINGERPRINT_SALT: 'Salt for consultation request fingerprints, at least 32 characters. Unset: a new random salt at every start.',
    TAXGUARD_SECURITY_EVENT_FINGERPRINT_SECRET: 'Key for the fingerprints in security events, at least 32 characters.',
  }),
  ...define('optional', false, {
    APP_PORT: 'Port of the local server when PORT is not set.',
    TAXGUARD_DIAGNOSTIC_EVIDENCE_FILE: 'File made by "npm run diagnostics:collect". Without it, the checks of code and tests say NOT_MEASURED.',
    DATABASE_URL: 'Direct PostgreSQL connection. TLS is required outside loopback.',
    SUPABASE_DATABASE_URL: 'Direct PostgreSQL connection of the Supabase project.',
    DB_CA_CERT: 'Certificate authority for the PostgreSQL connection (PEM text).',
    DB_CONNECTION_TIMEOUT_MS: 'PostgreSQL connection timeout. Default 5000, at most 30000.',
    DB_QUERY_TIMEOUT_MS: 'Longest wait for an answer of PostgreSQL. Default 15000, at most 60000.',
    DB_POOL_MAX: 'PostgreSQL pool size of the hosted connection. Default 5, at most 30.',
    PG_POOL_MAX: 'PostgreSQL pool size of the local application. Default 15.',
    AI_KNOWLEDGE_STATUS_FILE: 'Path of the knowledge status file shown in the AI command center.',
    TAXGUARD_PRACTICE_STORE: '"durable" selects the database-backed practice store.',
    TAXGUARD_PRODUCTION_PRACTICE_STORE: '"owner-activated" records the owner decision that production may use the durable practice store.',
    TAXGUARD_SECURITY_EVENTS: '"durable" stores refused requests and lockouts in the database outbox. In production it also needs TAXGUARD_PRODUCTION_PROJECT_REF and an applied outbox migration.',
    TAXGUARD_STAGE_ONE_STORE: '"durable" selects the database-backed Stage 01 store in production.',
    TAXGUARD_LEDGER_STORE: '"durable" selects the database-backed ledger.',
    TAXGUARD_ACCOUNTING_SYNC_STORE: '"durable" selects the database-backed accounting sync store. Needs its approved migration.',
    TAXGUARD_PRODUCTION_ROUTE_CUTOVER: 'Comma-separated keys of the reviewed route groups to release in production.',
    TAXGUARD_LEGACY_ROUTES: '"retired" switches the legacy routes off. The staging validator accepts no other value.',
    TAXGUARD_CONTACT_INTAKE: '"enabled" opens the public contact form when a durable store is configured.',
    TAXGUARD_TRUST_PROXY_HOPS: 'Number of trusted reverse proxies, 0 to 2.',
    TAXGUARD_LISTEN_HOST: 'Address the local server listens on.',
    TAXGUARD_OPERATIONAL_ALERT_INTERVAL_SECONDS: 'How often operational alerts are evaluated. Unset: only when health is read.',
    TAXGUARD_RATE_LIMIT_STORE: '"memory" (default) counts per process. "database" shares limits between servers and needs migration 20261221090000_taxguard_shared_rate_limits.',
    TAXGUARD_RUNTIME: '"production" makes the signature and e-file contracts refuse local test providers, whatever NODE_ENV says.',
    TAXGUARD_AI_GOVERNANCE_ENABLED: '"true" opens the AI governance store. Needs the owner approval.',
    VITE_API_SAME_ORIGIN: '"true" when the web app and the API share one origin.',
    VITE_AUTH_RECOVERY_REDIRECT_URL: 'Where password recovery links return to.',
  }),
  ...define('optional', true, {
    TAXGUARD_DIAGNOSTICS_HASH_KEY: 'Key for the hashes in registration diagnostics.',
    TAXGUARD_SESSION_SECRET: 'Fallback for TAXGUARD_DIAGNOSTICS_HASH_KEY.',
    JWT_SECRET: 'Older name of SESSION_SIGNING_SECRET, still accepted.',
    TAXGUARD_RATE_LIMIT_KEY_SECRET: 'At least 32 random characters. Required when the rate limit store is "database".',
  }),
  ...define('provider', false, {
    TAXGUARD_INTEGRATIONS_MODE: '"sandbox" uses local test providers that reach no real service. Refused in production and staging.',
    TAXGUARD_SIGNATURE_PROVIDER_URL: 'Electronic signature provider endpoint (Form 8879).',
    TAXGUARD_FILING_PROVIDER_URL: 'Electronic filing provider endpoint.',
    TAXGUARD_MFA_RESET_PROVIDER: '"supabase-admin" allows approved MFA resets through the identity provider.',
    TAXGUARD_ALERT_WEBHOOK_URL: 'HTTPS address that receives operational alerts for the on-call person. Also set TAXGUARD_OPERATIONAL_ALERT_INTERVAL_SECONDS.',
    TAXGUARD_GOOGLE_CALENDAR_CLIENT_ID: 'Google Calendar OAuth client. The integration is not connected to the application yet.',
    TAXGUARD_GOOGLE_CALENDAR_REDIRECT_URI: 'HTTPS address Google returns to after a staff member approves calendar access.',
    TAXGUARD_MALWARE_SCANNER: 'Malware scanner to use. Unset or "disabled": uploads stay quarantined.',
    TAXGUARD_OCR_ENABLED: '"true" turns document text extraction on.',
    TAXGUARD_OCR_PROVIDER_MODE: 'OCR mode. The staging validator accepts only FAIL_SAFE.',
    TAXGUARD_OCR_LINEAGE_SIGNING: '"true" states that the approved OCR provider signs its output.',
    TAXGUARD_APPROVED_OCR_PROVIDER_ID: 'Identifier of the approved OCR provider.',
    TAXGUARD_APPROVED_OCR_PROVIDER_VERSION: 'Version of the approved OCR provider.',
    GOOGLE_CLOUD_PROJECT: 'Google Cloud project of the OCR provider.',
    DOCUMENT_AI_PROCESSOR_ID: 'Google Document AI processor.',
    OPENAI_MODEL: 'OpenAI model name.',
    TAXGUARD_OPENAI_CASES_ENABLED: '"true" turns the OpenAI case features on.',
    LOCAL_INFERENCE_ENDPOINT: 'Endpoint of the private local model.',
    TAXGUARD_LOCAL_MODEL_ID: 'Name of the private local model.',
    DESTRIA_STAFF_MAIL: '"enabled" turns staff e-mail notices on.',
    DESTRIA_MAIL_FROM: 'Verified sender address for staff e-mail.',
    DESTRIA_VERIFIED_CONTACTS: 'JSON directory of verified staff e-mail recipients.',
    SMTP_HOST: 'SMTP server.',
    TWILIO_ACCOUNT_SID: 'Twilio account for SMS.',
    GMAIL_CLIENT_ID: 'Gmail integration client.',
    GOOGLE_CLIENT_ID: 'Google integration client.',
    EMAIL_INGESTION_IMAP_HOST: 'Mail server for e-mail ingestion.',
    XERO_CLIENT_ID: 'Xero integration client.',
    QUICKBOOKS_CLIENT_ID: 'QuickBooks integration client.',
  }),
  ...define('provider', true, {
    TAXGUARD_ALERT_WEBHOOK_SECRET: 'Signs operational alerts, at least 32 random characters.',
    TAXGUARD_GOOGLE_CALENDAR_CLIENT_SECRET: 'Google Calendar OAuth client secret.',
    TAXGUARD_CALENDAR_TOKEN_KEY: 'Encrypts stored calendar tokens: 64 hexadecimal characters.',
    TAXGUARD_SIGNATURE_CALLBACK_SECRET: 'Verifies signature provider callbacks, at least 32 characters.',
    TAXGUARD_FILING_CALLBACK_SECRET: 'Verifies filing provider callbacks, at least 32 characters.',
    TAXGUARD_MALWARE_SCANNER_CALLBACK_SECRET: 'Verifies malware scanner callbacks, at least 32 characters.',
    OPENAI_API_KEY: 'OpenAI key. No client data may be sent before the owner approves the provider.',
    GEMINI_API_KEY: 'Gemini key. No client data may be sent before the owner approves the provider.',
    GOOGLE_CLOUD_VISION_KEY: 'Google Vision key.',
    GOOGLE_CLOUD_ACCESS_TOKEN: 'Google Cloud access token.',
    GOOGLE_DRIVE_API_KEY: 'Google Drive key.',
    GOOGLE_DRIVE_ACCESS_TOKEN: 'Google Drive access token.',
    GMAIL_ACCESS_TOKEN: 'Gmail access token.',
    RESEND_API_KEY: 'Resend e-mail key.',
    SENDGRID_API_KEY: 'SendGrid e-mail key.',
    TWILIO_AUTH_TOKEN: 'Twilio token for SMS.',
    STRIPE_SECRET_KEY: 'Stripe key. Staging accepts test keys only.',
    STRIPE_WEBHOOK_SECRET: 'Verifies Stripe callbacks.',
    XERO_CLIENT_SECRET: 'Xero integration secret.',
    QUICKBOOKS_CLIENT_SECRET: 'QuickBooks integration secret.',
  }),
  ...define('development', false, {
    TAXGUARD_ALLOW_LOCAL_AUTH: 'Local password sign-in. Production always refuses it (D37).',
    TAXGUARD_LOCAL_AUTH_DIAGNOSTICS: 'Prints why a local sign-in was refused.',
    TAXGUARD_DEV_EXPOSE_RESET_TOKEN: 'Returns the password reset token in the response.',
    TAXGUARD_STAFF_ACCESS_DEVELOPMENT_ENABLED: 'Opens the staff access APIs locally.',
    TAXGUARD_ALLOW_FAKE_SCANNER: 'Allows the fake malware scanner.',
    TAXGUARD_ALLOW_A10_SYNTHETIC_STAGING_DECISIONS: 'Allows synthetic decisions of agent A10.',
    TAXGUARD_AI_GOVERNANCE_LOCAL_DATABASE_URL: 'Loopback database for AI governance tests.',
    TAXGUARD_PGLITE_DATA_DIR: 'Folder of the embedded database.',
    TAXGUARD_PG_DATA_DIR: 'Folder of the local PostgreSQL data.',
    TAXGUARD_SUPER_ADMIN_EMAIL: 'Local super administrator: e-mail (scripts/provision-super-admin.mjs).',
    TAXGUARD_SUPER_ADMIN_NAME: 'Local super administrator: display name.',
    TAXGUARD_SUPER_ADMIN_TENANT_ID: 'Local super administrator: tenant.',
    TAXGUARD_VALIDATION_CONFIRM: 'Must be "non-production" before provider validation runs.',
    TAXGUARD_VALIDATION_SUPABASE_URL: 'Provider validation: disposable project URL.',
    TAXGUARD_VALIDATION_PROJECT_REF: 'Provider validation: disposable project reference.',
    TAXGUARD_VALIDATION_PRODUCTION_PROJECT_REF: 'Provider validation: production reference, to refuse it.',
    VITEST: 'Set by the test runner.',
  }),
  ...define('development', true, {
    TAXGUARD_SUPER_ADMIN_PASSWORD_HASH: 'Local super administrator: salt:hash printed by the provisioning script. Never a plain password.',
    TAXGUARD_SUPER_ADMIN_TOTP_SECRET: 'Local super administrator: authenticator secret.',
    SEED_STAFF_PASSWORD: 'Password of the local seeded staff.',
    SEED_CLIENT_PASSWORD: 'Password of the local seeded client.',
    TAXGUARD_BOOTSTRAP_ADMIN_PASS: 'Local seed password: administrator.',
    TAXGUARD_BOOTSTRAP_BOOKKEEPER_PASS: 'Local seed password: bookkeeper.',
    TAXGUARD_BOOTSTRAP_CLIENT_PASS: 'Local seed password: client.',
    TAXGUARD_BOOTSTRAP_MANAGER_PASS: 'Local seed password: manager.',
    TAXGUARD_BOOTSTRAP_OPERATIONS_PASS: 'Local seed password: operations.',
    TAXGUARD_BOOTSTRAP_REVIEWER_PASS: 'Local seed password: reviewer.',
    TAXGUARD_BOOTSTRAP_STAFF_PASS: 'Local seed password: staff.',
    TAXGUARD_VALIDATION_ANON_KEY: 'Provider validation: public key of the disposable project.',
    TAXGUARD_VALIDATION_SERVICE_ROLE_KEY: 'Provider validation: service key of the disposable project.',
  }),
  ...define('host', false, {
    NODE_ENV: 'Runtime mode. Hosted servers use "production".',
    PORT: 'Port given by the host.',
    TAXGUARD_BUILD_BRANCH: 'Branch of the build.',
    TAXGUARD_BUILD_COMMIT: 'Commit of the build.',
    TAXGUARD_BUILD_SHA: 'Commit of the build.',
    TAXGUARD_COMMIT_SHA: 'Commit of the build.',
    GITHUB_SHA: 'Set by GitHub Actions.',
    GITHUB_REF_NAME: 'Set by GitHub Actions.',
    RAILWAY_GIT_COMMIT_SHA: 'Set by Railway.',
    RAILWAY_GIT_BRANCH: 'Set by Railway.',
  }),
  ...define('deprecated', false, {
    TAXGUARD_AI_ENABLED: 'Replaced by TAXGUARD_AI_GOVERNANCE_ENABLED.',
    TAXGUARD_MALWARE_SCANNER_ENABLED: 'Replaced by TAXGUARD_MALWARE_SCANNER. The staging validator refuses any value but "false".',
    TAXGUARD_IRS_MEF_TRANSMITTER_ID: 'Not read. E-file identifiers belong to the commissioned provider.',
    TAXGUARD_MEF_ETIN: 'Not read. E-file identifiers belong to the commissioned provider.',
    GOOGLE_CALENDAR_CLIENT_ID: 'Not read.',
    VITE_PASSWORD_RESET_CONTINUE_URL: 'Replaced by VITE_AUTH_RECOVERY_REDIRECT_URL.',
  }),
  ...define('deprecated', true, {
    DOCUSIGN_INTEGRATION_KEY: 'Not read. Signature providers use TAXGUARD_SIGNATURE_*.',
    HELLO_SIGN_KEY: 'Not read. Signature providers use TAXGUARD_SIGNATURE_*.',
  }),
]);

export const DEVELOPMENT_ONLY_SETTINGS: readonly string[] = Object.freeze(ENVIRONMENT_SETTINGS.filter(s => s.class === 'development').map(s => s.name));

/** Names (never values) of development-only settings present in an environment, for the production start-up refusal. */
export const developmentSettingsPresent = (env: Readonly<Record<string, string | undefined>>): string[] => DEVELOPMENT_ONLY_SETTINGS.filter(name => Boolean(env[name]));

const TITLES: Record<SettingClass, string> = {
  production: 'Required in production', staging: 'Staging validation', optional: 'Optional: safe default or approved feature switch',
  provider: 'External providers: leave empty until the provider is commissioned and approved',
  development: 'Local development only: must be empty in staging and production', host: 'Set by the host or the build: do not set by hand',
  deprecated: 'Deprecated: not used, remove from old configurations',
};

/** The text of .env.example: every setting, explained, with no value. */
export function renderEnvExample(): string {
  const out = ['# TaxGuard AI settings. Generated from src/server/config/environmentRegistry.ts by', '#   npx tsx scripts/generate-env-example.ts',
    '# Copy the names you need and fill in the values outside git. [secret]: keep it in the host\'s secret store.'];
  for (const cls of Object.keys(TITLES) as SettingClass[]) {
    out.push('', `# ===== ${TITLES[cls]} =====`);
    for (const s of ENVIRONMENT_SETTINGS.filter(x => x.class === cls)) out.push(`# ${s.secret ? '[secret] ' : ''}${s.about}`, cls === 'host' ? `# ${s.name}=` : `${s.name}=`);
  }
  return out.join('\n') + '\n';
}
