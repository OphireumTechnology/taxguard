# 12. Staging deployment plan (MR35)

**Nothing here has been run against a hosted environment. No staging environment exists yet: creating one is owner decision 1.** Every command below has been run locally on synthetic data unless the step says "owner".

## 1. Reproducible build

| Step | Command | Evidence |
| --- | --- | --- |
| Install exactly the locked dependencies | `npm ci` | CI job "Build and test", run on every push |
| Typecheck | `npm run lint` (= `tsc --noEmit`) | CI; local |
| Production build | `npm run build` (Vite client plus `build/server.cjs`) | CI; local `scratchpad/logs/mr35-build.log` |
| Boundary check of the built server | `npm run smoke:production-boundary` | 97 checks pass locally |
| Pin the release to one commit | Deploy only a SHA whose CI run on the integration branch passed. `deploy-pages.yml` is manual `workflow_dispatch` only | `.github/workflows/deploy-pages.yml` |
| Integration guard | `node scripts/integration-guard.mjs --base <main> --head <sha>` | PASS for `main..HEAD` |

## 2. Environment variables

`src/server/config/stagingEnvironmentValidator.ts` is the gate. Run `npx tsx scripts/staging/check-staging-config.ts --config-file <file>`. It prints only codes and never values, and exits 0 only for `READY_FOR_OWNER_REVIEW`. It never authorizes a release. MR35 taught it about the MR34 settings and refuses the development sign-in settings.

Server code reads 114 setting names. 66 of them are missing from `.env.example`. Development-only names must be unset in staging and production; the validator refuses the ones that matter. The full inventory, generated from the source, is in the appendix.

## 3. Deployment plan (owner approves each step)

1. **Owner:** create a separate Supabase staging project, a staging host and their secrets. Never reuse production. The validator refuses the protected production project in any field.
2. Fill the staging configuration in the host's secret store and run the validator until it reports `READY_FOR_OWNER_REVIEW`.
3. Apply migrations as described in section 4.
4. Deploy the exact SHA with the manual workflow.
5. Run the smoke tests in section 7.
6. Run the browser suites against staging with synthetic users only. The E2E runner refuses non-loopback origins today, so this needs a staging runner (open work).

## 4. Migration execution plan

> Replaced in MR47 by [MIGRATION-INSTRUCTIONS.md](../../production/MIGRATION-INSTRUCTIONS.md). Do not record versions from the version map: the server would not find them.

- Order: `docs/development/migration-execution-order.json` (the dependency DAG). The manifest is regenerated with `node scripts/migrations/build-migration-manifest.mjs`.
- Release candidate check: `npm run staging:migration:release-candidate` (130 entries, 43 replay-safe at MR34).
- Before applying: a read-only fingerprint of the target (`scripts/staging/schema-fingerprint.ts`), compared with `docs/development/production-migration-version-map.json`.
- Apply in batches, in a staging project first. Each proposal has a rollback in `docs/proposed-migrations/rollback/`.
- The new MR34 proposal `20261221090000_taxguard_shared_rate_limits.sql` has its rollback alongside it.
- **Hosted migrations need the owner's approval per batch.** None has been applied.

## 5. Backup and restoration

| | Command | State |
| --- | --- | --- |
| Local backup rehearsal | `npm run staging:backup:local` | Local only |
| Local logical recovery rehearsal | `npm run staging:recovery:local` | Local only |
| Restore comparison | `scripts/staging/restore-comparison.ts` | Local only |
| Hosted point-in-time recovery and a restore drill on staging | Owner | Not done |

## 6. Monitoring and alerting

- `GET /api/health` and `/api/ready` give liveness and readiness. Administrator diagnostics feed `src/server/observability/operationalAlerts.ts`, which writes one JSON line per RAISED or CLEARED condition for the host's log collector.
- MR35 adds `FILING_TRANSMISSION_UNCONFIRMED`, `SIGNATURE_REQUEST_STUCK` and `FILING_BACKLOG_UNAVAILABLE`, fed by the optional `filing` probe.
- **Delivery to a person (email, SMS, pager) is not configured.** Paging policy and thresholds are owner decisions.

## 7. Rollback

1. Redeploy the previous exact SHA with the same manual workflow.
2. Database: run the proposal's rollback file, only for proposals applied in this release and only after a backup. Data-changing rollbacks need the owner.
3. Turn off the new behaviour with configuration: leave `TAXGUARD_RATE_LIMIT_STORE` and `TAXGUARD_INTEGRATIONS_MODE` empty.

## 8. Deployment smoke tests

`npm run smoke:production-boundary` against the built server; `GET /api/health`; `GET /api/ready`; sign-in through the staging identity with MFA (owner, synthetic account); and the provider browser profile against staging (open work, see section 3).

## 9. Release acceptance checklist

See `13-production-release-checklist.md`.

## Appendix: environment variable inventory

Generated from `process.env.*` reads in `src/server` and `server.ts` at the MR35 commit. "Read in" names the first file that reads each setting.

| Name | Read in | In `.env.example` | Class |
| --- | --- | --- | --- |
| `AI_KNOWLEDGE_STATUS_FILE` | `ai/commandCenter/knowledgeStatus.ts` | yes | configuration |
| `APP_PORT` | `server.ts` | yes | configuration |
| `DATABASE_URL` | `ai/governance/productionGovernance.ts` | yes | configuration |
| `DB_CA_CERT` | `taxguard/postgresPool.ts` | no | secret — hosted secret store only |
| `DB_CONNECTION_TIMEOUT_MS` | `taxguard/postgresPool.ts` | no | configuration |
| `DB_POOL_MAX` | `taxguard/postgresPool.ts` | no | configuration |
| `DESTRIA_MAIL_FROM` | `taxguard/communications/destriaMail.ts` | no | configuration |
| `DESTRIA_STAFF_MAIL` | `taxguard/communications/destriaMail.ts` | no | configuration |
| `DESTRIA_VERIFIED_CONTACTS` | `taxguard/communications/destriaMail.ts` | no | configuration |
| `DOCUMENT_AI_PROCESSOR_ID` | `config/stagingEnvironmentValidator.ts` | yes | configuration |
| `EMAIL_INGESTION_IMAP_HOST` | `config/stagingEnvironmentValidator.ts` | yes | configuration |
| `GEMINI_API_KEY` | `ai/workforce/productionWorkforceEnvironment.ts` | yes | secret — hosted secret store only |
| `GITHUB_REF_NAME` | `developmentControlCenter.ts` | no | set by the host or build |
| `GITHUB_SHA` | `developmentControlCenter.ts` | no | set by the host or build |
| `GMAIL_ACCESS_TOKEN` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `GMAIL_CLIENT_ID` | `config/stagingEnvironmentValidator.ts` | yes | configuration |
| `GOOGLE_CLIENT_ID` | `taxguard/accountingConnectors.ts` | yes | configuration |
| `GOOGLE_CLOUD_ACCESS_TOKEN` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `GOOGLE_CLOUD_PROJECT` | `taxguard/ocrProvider.ts` | yes | configuration |
| `GOOGLE_CLOUD_VISION_KEY` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `GOOGLE_DRIVE_ACCESS_TOKEN` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `GOOGLE_DRIVE_API_KEY` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `JWT_SECRET` | `security/authSecurity.ts` | yes | secret — hosted secret store only |
| `LOCAL_INFERENCE_ENDPOINT` | `app.ts` | no | configuration |
| `NODE_ENV` | `ai/capabilities/GovernedCapabilityExecutor.ts` | no | set by the host or build |
| `OPENAI_API_KEY` | `ai/OpenAIReasoningProvider.ts` | yes | secret — hosted secret store only |
| `OPENAI_MODEL` | `ai/OpenAIReasoningProvider.ts` | yes | configuration |
| `PG_POOL_MAX` | `db/postgres.ts` | no | configuration |
| `PORT` | `config/stagingConfiguration.ts` | no | set by the host or build |
| `RAILWAY_GIT_BRANCH` | `developmentControlCenter.ts` | no | set by the host or build |
| `RAILWAY_GIT_COMMIT_SHA` | `developmentControlCenter.ts` | no | set by the host or build |
| `RESEND_API_KEY` | `app.ts` | no | secret — hosted secret store only |
| `SEED_CLIENT_PASSWORD` | `auth.ts` | yes | secret — hosted secret store only |
| `SEED_STAFF_PASSWORD` | `auth.ts` | yes | secret — hosted secret store only |
| `SENDGRID_API_KEY` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `SESSION_SIGNING_SECRET` | `security/authSecurity.ts` | no | secret — hosted secret store only |
| `SMTP_HOST` | `app.ts` | yes | configuration |
| `STRIPE_SECRET_KEY` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `STRIPE_WEBHOOK_SECRET` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `SUPABASE_ANON_KEY` | `config/stagingConfiguration.ts` | yes | secret — hosted secret store only |
| `SUPABASE_DATABASE_URL` | `app.ts` | yes | configuration |
| `SUPABASE_SERVICE_ROLE_KEY` | `ai/governance/productionGovernance.ts` | yes | secret — hosted secret store only |
| `SUPABASE_URL` | `ai/governance/productionGovernance.ts` | yes | configuration |
| `TAXGUARD_ACCOUNTING_SYNC_STORE` | `taxguard/bookkeeping/accountingSyncStore.ts` | no | configuration |
| `TAXGUARD_AI_GOVERNANCE_ENABLED` | `ai/governance/productionGovernance.ts` | yes | configuration |
| `TAXGUARD_AI_GOVERNANCE_LOCAL_DATABASE_URL` | `ai/governance/productionGovernance.ts` | yes | configuration |
| `TAXGUARD_ALLOW_A10_SYNTHETIC_STAGING_DECISIONS` | `ai/workforce/productionWorkforceEnvironment.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_ALLOW_FAKE_SCANNER` | `config/stagingEnvironmentValidator.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_ALLOW_LOCAL_AUTH` | `middleware/auth.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_APPROVED_OCR_PROVIDER_ID` | `ai/workforce/productionWorkforceEnvironment.ts` | no | configuration |
| `TAXGUARD_APPROVED_OCR_PROVIDER_VERSION` | `ai/workforce/productionWorkforceEnvironment.ts` | no | configuration |
| `TAXGUARD_BOOTSTRAP_ADMIN_PASS` | `db/seed.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_BOOTSTRAP_BOOKKEEPER_PASS` | `db/seed.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_BOOTSTRAP_CLIENT_PASS` | `db/seed.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_BOOTSTRAP_MANAGER_PASS` | `db/seed.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_BOOTSTRAP_OPERATIONS_PASS` | `db/seed.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_BOOTSTRAP_REVIEWER_PASS` | `db/seed.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_BOOTSTRAP_STAFF_PASS` | `db/seed.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_BUILD_BRANCH` | `routes/adminAndAiRoutes.ts` | no | set by the host or build |
| `TAXGUARD_BUILD_COMMIT` | `observability/health.ts` | no | set by the host or build |
| `TAXGUARD_BUILD_SHA` | `routes/adminAndAiRoutes.ts` | no | set by the host or build |
| `TAXGUARD_COMMIT_SHA` | `developmentControlCenter.ts` | no | set by the host or build |
| `TAXGUARD_CONSULTATION_FINGERPRINT_SALT` | `config/stagingEnvironmentValidator.ts` | no | secret — hosted secret store only |
| `TAXGUARD_CONTACT_INTAKE` | `routes/contact-intake.routes.ts` | no | configuration |
| `TAXGUARD_DEPLOYMENT_ENVIRONMENT` | `config/stagingEnvironmentValidator.ts` | no | configuration |
| `TAXGUARD_DEV_EXPOSE_RESET_TOKEN` | `config/stagingEnvironmentValidator.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_DIAGNOSTICS_HASH_KEY` | `registrationLifecycle.ts` | yes | secret — hosted secret store only |
| `TAXGUARD_FILING_PROVIDER_URL` | `routes/casesWorkflow.routes.ts` | yes | configuration |
| `TAXGUARD_INTEGRATIONS_MODE` | `config/stagingEnvironmentValidator.ts` | yes | configuration |
| `TAXGUARD_LEDGER_STORE` | `taxguard/bookkeeping/ledgerBackend.ts` | no | configuration |
| `TAXGUARD_LEGACY_ROUTES` | `config/stagingConfiguration.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_LISTEN_HOST` | `config/stagingEnvironmentValidator.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_LOCAL_AUTH_DIAGNOSTICS` | `localAuthDiagnostics.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_LOCAL_MODEL_ID` | `routes/aiGovernance.routes.ts` | no | configuration |
| `TAXGUARD_MALWARE_SCANNER` | `config/stagingEnvironmentValidator.ts` | no | configuration |
| `TAXGUARD_MALWARE_SCANNER_CALLBACK_SECRET` | `config/stagingEnvironmentValidator.ts` | no | secret — hosted secret store only |
| `TAXGUARD_MFA_RESET_PROVIDER` | `config/stagingEnvironmentValidator.ts` | no | configuration |
| `TAXGUARD_OCR_ENABLED` | `ai/workforce/experimentalBatches/batch1FoundationCollection.ts` | yes | configuration |
| `TAXGUARD_OCR_LINEAGE_SIGNING` | `ai/workforce/productionWorkforceEnvironment.ts` | no | configuration |
| `TAXGUARD_OCR_PROVIDER_MODE` | `config/stagingConfiguration.ts` | yes | configuration |
| `TAXGUARD_OPENAI_CASES_ENABLED` | `config/stagingConfiguration.ts` | yes | configuration |
| `TAXGUARD_OPERATIONAL_ALERT_INTERVAL_SECONDS` | `observability/operationalAlerts.ts` | no | configuration |
| `TAXGUARD_PGLITE_DATA_DIR` | `db/database.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_PG_DATA_DIR` | `db/postgres.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_PRACTICE_STORE` | `db.ts` | no | configuration |
| `TAXGUARD_PRODUCTION_PRACTICE_STORE` | `taxguard/practice/practiceStoreConfig.ts` | no | configuration |
| `TAXGUARD_PRODUCTION_PROJECT_REF` | `config/stagingEnvironmentValidator.ts` | no | configuration |
| `TAXGUARD_PRODUCTION_ROUTE_CUTOVER` | `productionApp.ts` | no | configuration |
| `TAXGUARD_RATE_LIMIT_KEY_SECRET` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `TAXGUARD_RATE_LIMIT_STORE` | `config/stagingEnvironmentValidator.ts` | yes | configuration |
| `TAXGUARD_RUNTIME` | `integrations/signatureAndFiling.ts` | no | configuration |
| `TAXGUARD_SECURITY_EVENT_FINGERPRINT_SECRET` | `config/stagingEnvironmentValidator.ts` | no | secret — hosted secret store only |
| `TAXGUARD_SESSION_SECRET` | `registrationLifecycle.ts` | no | secret — hosted secret store only |
| `TAXGUARD_SIGNATURE_PROVIDER_URL` | `routes/casesWorkflow.routes.ts` | yes | configuration |
| `TAXGUARD_STAFF_ACCESS_DEVELOPMENT_ENABLED` | `config/stagingEnvironmentValidator.ts` | no | development only — must be unset in staging/production |
| `TAXGUARD_STAGE_ONE_STORE` | `taxguard/practice/practiceStoreConfig.ts` | no | configuration |
| `TAXGUARD_SUPER_ADMIN_EMAIL` | `superAdminBootstrap.ts` | yes | configuration |
| `TAXGUARD_SUPER_ADMIN_NAME` | `superAdminBootstrap.ts` | yes | configuration |
| `TAXGUARD_SUPER_ADMIN_PASSWORD_HASH` | `routes/auth.routes.ts` | yes | secret — hosted secret store only |
| `TAXGUARD_SUPER_ADMIN_TENANT_ID` | `superAdminBootstrap.ts` | yes | configuration |
| `TAXGUARD_SUPER_ADMIN_TOTP_SECRET` | `superAdminBootstrap.ts` | yes | secret — hosted secret store only |
| `TAXGUARD_TENANT_ID` | `ai/governance/productionGovernance.ts` | yes | configuration |
| `TAXGUARD_TRUST_PROXY_HOPS` | `config/proxyTrust.ts` | no | configuration |
| `TAXGUARD_VALIDATION_ANON_KEY` | `providerValidationTarget.ts` | no | secret — hosted secret store only |
| `TAXGUARD_VALIDATION_CONFIRM` | `providerValidationTarget.ts` | no | configuration |
| `TAXGUARD_VALIDATION_PRODUCTION_PROJECT_REF` | `providerValidationTarget.ts` | no | configuration |
| `TAXGUARD_VALIDATION_PROJECT_REF` | `providerValidationTarget.ts` | no | configuration |
| `TAXGUARD_VALIDATION_SERVICE_ROLE_KEY` | `providerValidationTarget.ts` | no | secret — hosted secret store only |
| `TAXGUARD_VALIDATION_SUPABASE_URL` | `providerValidationTarget.ts` | no | configuration |
| `TWILIO_ACCOUNT_SID` | `config/stagingEnvironmentValidator.ts` | yes | configuration |
| `TWILIO_AUTH_TOKEN` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `VITEST` | `routes/localExperimentalAuth.routes.ts` | no | development only — must be unset in staging/production |
| `VITE_SUPABASE_ANON_KEY` | `config/stagingEnvironmentValidator.ts` | yes | secret — hosted secret store only |
| `VITE_SUPABASE_URL` | `app.ts` | yes | configuration |
