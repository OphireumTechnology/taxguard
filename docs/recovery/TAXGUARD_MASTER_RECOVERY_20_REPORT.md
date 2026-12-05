# TAXGUARD MASTER RECOVERY 20.0
## Complete Production Registration Recovery, Durable Identity Authority, Infrastructure Synchronization and Enterprise Commissioning Report

---

## 01. Executive Summary

TaxGuard Master Recovery 20.0 consolidates all repository workstreams (`origin/main` commit `29c3c9c6306998ac21ebe35f480612916521418e` and `origin/claude/master-17-protected-projects` commit `fb53c1ebb99b8de5d48b763c3d02b2e7ddda6600`, incorporating PR #103 and PR #104) onto isolated branch `recovery/taxguard-master-20-production-registration`, remedies every code-level registration classification, readiness probe, manifest staleness, and double-submit defect, and delivers a PGlite-verified, strictly additive, idempotent SQL commissioning package targeting Supabase production project `yialkjanoxqrlcsbykzc`.

Because live production credentials, non-root PostgreSQL (`npm run test:db`), and Playwright Chromium binaries are outside the AI Studio build sandbox, no live database mutation, Railway deployment, GitHub push, or live SMTP test was executed here. The authoritative release classification is **`REAL_POSTGRESQL_VALIDATION_PENDING`**.

---

## 02. Authoritative System & Target Infrastructure

| Asset | Authoritative Value |
|---|---|
| Legal Entity | Destria Tax Services, LLC |
| Official Telephone | `+1 803 200 1257` |
| Official Email | `info@destriataxservices.com` |
| Production Website | `https://destriataxservices.com/` |
| Production API | `https://api.destriataxservices.com/` |
| GitHub Repository | `https://github.com/OphireumTechnology/taxguard` |
| Authoritative Branch | `recovery/taxguard-master-20-production-registration` |
| Production Supabase Project | `yialkjanoxqrlcsbykzc` (legacy `cvrlhixxczerytiocxid` also protected) |
| Railway Project / Service / Env | `890e8916-6d5d-4894-9289-c73aaeeb404c` / `7669a0e4-4cdc-4a17-acbc-129d04ca1602` / `61e1e46e-5d54-4e40-942b-e08c39d50615` |

---

## 03. Confirmed Production Defects Baseline

1. **SQLSTATE `42501` (`permission denied for table taxguard_tenants`) & `IDENTITY_STORE_UNAVAILABLE`:** Core schema lacked explicit `service_role` table/sequence grants (only narrow `GRANT SELECT ON TABLE public.taxguard_tenants TO service_role` had been applied live).
2. **Missing Required Registration & Session RPCs (`0 / 4` found live):** `taxguard_provision_client_identity`, `taxguard_register_client_with_onboarding`, `taxguard_create_session`, and `taxguard_revoke_session` were absent from `yialkjanoxqrlcsbykzc` (`auth_users: 2`, `email_confirmed_users: 2`, `taxguard_identities: 0`, `taxguard_clients: 0`, `taxguard_memberships: 0`).
3. **Generic `REGISTRATION_FAILED` Error Masking:** Distinct auth, email delivery, schema, permission, and session errors lacked a centralized 14-category classification layer.
4. **Ambiguous `user_repeated_signup` HTTP 200 Behavior:** Existing-account retries returned HTTP 200 without creating new TaxGuard records or proving external SMTP delivery.
5. **Stale Railway Production Revision:** Live API deployed `c9353372e9f46c2a1b8f4865f800d6f9b3aa20e9` (`recovery/master-5.4-ci-restoration`) instead of current `main` (`29c3c9c6306998ac21ebe35f480612916521418e`).
6. **Missing Railway Environment Variable:** `TAXGUARD_DIAGNOSTICS_HASH_KEY` (32-byte random hex secret) not yet provisioned in production environment `61e1e46e-5d54-4e40-942b-e08c39d50615`.

---

## 04. Repository Reconciliation & Branch Audit

Live remote inspection via `git ls-remote`:

- `origin/main`: `29c3c9c6306998ac21ebe35f480612916521418e` (base for `recovery/taxguard-master-20-production-registration`).
- `origin/recovery/taxguard-master-18-unified-commissioning`: `bb1b0fac2883c54e4f05242f3448589b58116959`.
- `origin/recovery/master-14-postgres-foundation` (PR #103): `112db7e9675c1c5c87a5339dab1f8c9a52dc3ac8`.
- `origin/claude/master-17-registration` (PR #104): `c3218fd79df9c623efe881ee204e8511b7f8faa3`.
- `origin/claude/master-17-protected-projects`: `fb53c1ebb99b8de5d48b763c3d02b2e7ddda6600` (semantically integrated 25 validated files including `20261205130000_taxguard_schema_readiness_probe.sql`, `src/server/schemaReadiness.ts`, `src/server/routeCutover.ts`, `src/server/taxguard/durableEngagementRepository.ts`, exact-parsed `protectedDestination.ts`, and 7 new test suites).
- `origin/claude/master-18-filing`: **Does not exist remotely on GitHub.**

---

## 05. Mandatory Preservation Verification

Verified zero modifications to:
- Destria Tax Services, LLC branding, corporate logos, navy/gold design system, public website, navigation, animations, and Premium Pricing Experience 1.0.
- Official telephone number `+1 803 200 1257` and email `info@destriataxservices.com`.
- Historical `supabase/migrations/*` core migrations.
- Live narrow grant `GRANT SELECT ON TABLE public.taxguard_tenants TO service_role` (explicitly preserved in SQL package).
- AI Workforce A00–A60 boundaries (`A39` reserved, `AI-16` blocked, `OWNER_APPROVED_PROPOSALS = []`, `API_NOT_RELEASED`).

---

## 06. Registration Architecture & Source Audit

Audited the full registration and session chain:
- Frontend UI & double-submit guards: `src/components/auth/AuthPages.tsx`, `src/supabase/auth.ts`.
- API routes & session bridge: `src/server/routes/auth.routes.ts`, `src/server/productionApp.ts`.
- Atomic identity & reconciliation: `src/server/atomicClientIdentity.ts`, `src/server/supabase-db.ts`, `src/server/accountReconciliation.ts`.
- Diagnostics & lifecycle state machine: `src/server/registrationLifecycle.ts`.
- Schema readiness & health: `src/server/taxguard/providerReadiness.service.ts`, `src/server/schemaReadiness.ts`, `src/server/observability/health.ts`.

---

## 07. Centralized 14-Category Registration Error Classification

Implemented `RegistrationFailureCategory` (14 canonical categories) and `classifyRegistrationFailureCategory()` in `src/server/registrationLifecycle.ts`, paired with `classifySupabaseAuthError()` in `src/supabase/auth.ts`:
- `VALIDATION_FAILED`, `AUTH_PROVIDER_UNAVAILABLE`, `AUTH_CONFIGURATION_INVALID`, `AUTH_RATE_LIMITED`, `EMAIL_DELIVERY_UNAVAILABLE`, `EMAIL_CONFIRMATION_PENDING`, `IDENTITY_STORE_UNAVAILABLE`, `IDENTITY_PROVISIONING_FAILED`, `TENANT_CONFIGURATION_INVALID`, `CLIENT_PROVISIONING_FAILED`, `SESSION_ESTABLISHMENT_FAILED`, `DATABASE_SCHEMA_INCOMPLETE`, `REGISTRATION_TEMPORARILY_UNAVAILABLE`, `UNEXPECTED_REGISTRATION_ERROR`.
- Maps `user_repeated_signup` to a neutral anti-enumeration message without disclosing account existence.
- Verified zero leakage of raw SQL, SQLSTATE codes, table names, or secrets into client-facing messages.

---

## 08. Frontend Double-Submit & Replay Hardening

Updated `src/components/auth/AuthPages.tsx` without altering layout or branding:
- Added synchronous `submittingRef` single-flight lock at entry of `handleRegister`.
- Added bounded 15-second cross-tab `localStorage` lock (`tg_registration_inflight_v1`) with guaranteed `finally` cleanup.
- Added synchronous `resendingRef` guard on `handleResendVerification`.

---

## 09. Durable Client Identity & Permanent Client ID Allocation

Preserved and packaged `public.taxguard_provision_client_identity(text,text,text,text)` (`20261012060000`) and non-destructive `taxguard_client_id_sequence` initialization (`20261018020000`):
- Acquires global advisory locks (`email -> uid`) and `FOR UPDATE` row locks.
- Allocates monotonic permanent client IDs (`001`, `002`, ...) without ever resetting or decrementing existing values.
- Idempotent replay for the same `(tenant_id, uid, email)` returns `resumed: true` with the existing `clientId` without incrementing the counter.

---

## 10. Atomic Registration + Stage 01 Onboarding Provisioning

Packaged `public.taxguard_register_client_with_onboarding(text,text,text,text)` (`20261203000100`) together with its exact minimal prerequisites (`taxguard_client_onboarding`, `taxguard_onb_consent_versions`, and `public.taxguard_onb_client_owner` from `20261018030000`) so initial registration creates the Stage 01 `DRAFT` onboarding dossier atomically alongside identity, membership, and client records.

---

## 11. Smallest Additive Production Registration SQL Package

Created `docs/recovery/sql/taxguard_master_recovery_20_registration_package.sql` (SHA-256: `175e25982c8db528b68a8fe5c06c2fb9b2f09a8c9e83021fc5195939ad91bdc0`):
- Single transaction (`BEGIN; ... COMMIT;`), 12 dependency-ordered additive steps, zero `DROP TABLE`/`TRUNCATE`/`DELETE`, strictly idempotent.
- Tested directly on top of `20260928000000_taxguard_core_schema.sql` in real PGlite, including double-application verification confirming zero sequence reset and zero errors.

---

## 12. Migration Manifest & Review Mapping Synchronization

- Registered `docs/proposed-migrations/20261205130000_taxguard_schema_readiness_probe.sql` in `docs/development/migration-execution-order.json` immediately before `20261205180000_taxguard_registration_attempts_authority_hardening.sql`.
- Regenerated all 4 derived artifacts:
  - `docs/development/staging-migration-manifest.json` (`129` entries, `executionPlanSha256: 89eaf7c4c2ddf1ebed8000669ffc5b3a8c2b4622a9edd00f91d520ede361083b`)
  - `docs/development/migration-execution-manifest.json` & `.md`
  - `docs/development/production-migration-version-map.json`
  - `docs/development/staging-migration-review.json` (`packetId: 218bf9fc3c36967728ed01190700fc09207e900a5574df9038f080353a704f9e`)
- Resolved `REVIEW_MAPPING_STALE` completely (`node scripts/staging/migration-review-bundle.mjs` exits `0`).

---

## 13. Least-Privilege `service_role` & RLS Permission Remediation

- Granted exact per-object `SELECT, INSERT, UPDATE` (zero `DELETE`/`TRUNCATE`) to `service_role` on all registration, identity, session, onboarding, invitation, and diagnostics tables; `INSERT` only on `taxguard_audit_log`.
- Preserved live `GRANT SELECT ON TABLE public.taxguard_tenants TO service_role`.
- Enforced `REVOKE ALL ... FROM PUBLIC, anon, authenticated` on all 14 tables and 5 RPCs.

---

## 14. Durable Session Authority

Packaged `taxguard_sessions.aal` (`20261012000000`), `taxguard_members` lifecycle/MFA columns (`20261012010000`, `20261012040000`), `public.taxguard_create_session`, and `public.taxguard_revoke_session` (`20261012080000`). Verified client session creation (`aal1`), revocation, and staff AAL2 MFA enforcement.

---

## 15. Registration Lifecycle Diagnostics & Authority Hardening

Packaged `public.taxguard_registration_attempts` (`20261205120000`) plus 90-day retention (`retention_until`), unique partial idempotency index (`idx_tg_reg_attempts_tenant_idempotency_uniq`), and `BEFORE UPDATE` transition/immutability trigger `trg_tg_reg_attempts_guard_transition` (`20261205180000`). Verified in PGlite that post-terminal modifications raise `REGISTRATION_ATTEMPT_TERMINAL_IMMUTABLE`.

---

## 16. Protected Production Project Authority Unification

Unified `src/supabase/protectedDestination.ts` with exact URL/host parsing (`classifyDestination`, `isDevelopmentSafeDestination`, `supabaseProjectRefOf`, `mentionsProtectedProject`) while preserving backwards-compatible exports and blocking both `yialkjanoxqrlcsbykzc` and `cvrlhixxczerytiocxid`.

---

## 17. Email Verification & Anti-Enumeration Governance

- Neutral handling for `user_repeated_signup`, `user_already_exists`, and `email_exists`.
- Distinct classification for `EMAIL_DELIVERY_UNAVAILABLE` vs `EMAIL_CONFIRMATION_PENDING`.
- External SMTP/Resend delivery remains **`PENDING_OPERATOR_LIVE_VERIFICATION`** (not claimed as verified in sandbox).

---

## 18. Account Reconciliation & Partial-State Recovery

Preserved `src/server/accountReconciliation.ts` and idempotent provisioning resume semantics so the 2 confirmed `auth.users` currently lacking `taxguard_identities`/`taxguard_clients` rows on `yialkjanoxqrlcsbykzc` can safely complete durable provisioning upon sign-in after the SQL package is applied.

---

## 19. Read-Only Catalog Schema Probe & Separated Health Diagnostics

- Wired `public.taxguard_schema_readiness(text[],text[],text[])` as the primary readiness check in `ProviderReadinessRegistry.checkDatabaseSchemaReadiness()` with fail-closed fallback.
- Added Section 19 `readinessBreakdown` (`process_health`, `database_connectivity`, `database_schema_readiness`, `registration_readiness`, `session_readiness`, `email_configuration`, `production_release_status`) to admin-only `GET /diagnostics` while keeping public `/live` and `/ready` strictly minimal.

---

## 20. Read-Only Post-Commissioning Verification SQL

Created `docs/recovery/sql/taxguard_master_recovery_20_verification.sql` (SHA-256: `b271b76455036cab37e74e7f7887a2b8785a0d4266ee777e7ea085a4bcd42751`) to inspect all 5 RPCs, all 14 tables' RLS/privileges, `taxguard_schema_readiness(...)`, tenant/sequence counts, and transition trigger/indexes without writing any row.

---

## 21. Local Automated Test & Verification Evidence

| Verification Suite | Result | Details |
|---|---|---|
| `src/tests/masterRecovery20Registration.test.ts` | **PASS (7/7)** | 14 categories, SQLSTATE 42501/42883, `user_repeated_signup`, catalog probe, `readinessBreakdown`, real PGlite double-apply SQL package + 4 RPCs + trigger |
| `NODE_ENV=test npm run test:phase10-negative` | **PASS (11/11 files, 263/263 tests)** | Includes `aiGovernedGateway`, `proposalCompositionSecurity`, `securityEvents`, `malwareScanning`, `healthEndpoints`, `stagingEnvironmentValidator`, `migrationReadinessAudit` |
| `npm run test:identity` | **PASS** | Identity authority, session, and RBAC regression tests |
| Integrated Claude Unit Suites (5 files) | **PASS (78/78)** | `registrationErrorClassification` (12), `protectedProjectAuthority` (22), `schemaReadinessAndActivation` (35), `aiWorkforceSessionResolver` (5), `durableEngagementRepository` (4) |
| `masterDevelopment18Integration` + `masterRecovery16Registration` | **PASS (28/28)** | Lifecycle diagnostics, authority hardening, rollback verification |
| `scripts/frontend/aistudio-asset-guard.mjs` | **PASS** | 4 valid assets, 0 paste/prompt artifacts |
| `scripts/staging/migration-review-bundle.mjs` | **PASS** | 129 entries, zero `REVIEW_MAPPING_STALE` |

---

## 22. External & Non-Executable Sandbox Boundaries

Explicitly **NOT executed** in this sandbox:
1. `npm run test:db` (`embedded-postgres` refuses to initialize as UID 0 `root`).
2. Playwright Chromium E2E suite (browser binary not installed in sandbox).
3. Live Supabase `yialkjanoxqrlcsbykzc` backup, SQL application, or read-only verification.
4. Live Railway `TAXGUARD_DIAGNOSTICS_HASH_KEY` provisioning or deployment of service `7669a0e4-4cdc-4a17-acbc-129d04ca1602`.
5. Live GitHub remote push or GitHub Pages workflow dispatch.
6. Live SMTP/Resend external email delivery test.

---

## 23. Security Acceptance Summary

See `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_SECURITY_REVIEW.md`. All local security invariants pass: zero client Data API write exposure, zero `DELETE`/`TRUNCATE` for `service_role`, fail-closed readiness, AAL2 admin-only diagnostics, anti-enumeration auth errors, and dual protected production project guards.

---

## 24. Railway & GitHub Pages Synchronization Plan

See `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_DEPLOYMENT_EVIDENCE.json` and `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_OPERATOR_HANDOFF.md` for exact commands to provision `TAXGUARD_DIAGNOSTICS_HASH_KEY`, replace stale Railway commit `c9353372e9f46c2a1b8f4865f800d6f9b3aa20e9`, and dispatch `.github/workflows/deploy-pages.yml`.

---

## 25. Honest Completion Assessment (Separated Metrics)

### A. Registration Recovery Scope (Master Recovery 20.0)

| Registration Dimension | Status | Honest Completion |
|---|---|---|
| Registration Recovery Engineering (Code, SQL Package, Manifests, Unit + PGlite Tests) | Locally Verified | **100%** |
| Non-Root Multi-Connection PostgreSQL (`npm run test:db`) | Pending Non-Root Runner | **0%** |
| Playwright Browser Acceptance | Pending CI / Workstation | **0%** |
| Live Production Commissioning (Backup, SQL Apply, Railway/Pages Sync, Live SMTP) | Pending Operator | **0%** |

### B. Overall 8-Dimension Enterprise Platform Completion (Evidence-Calculated via `scripts/build-local-traceability.mjs`)

| Platform Dimension | Evidence-Calculated Completion | Numerator / Denominator |
|---|---|---|
| Source Implementation | **56.5%** | 130 / 230 canonical rows |
| Permanent Database Implementation | **10.9%** | 14 / 129 DAG migrations (core vs total proposed) |
| API Integration (Production-Answering Routes) | **23.3%** | 53 / 227 non-retired routes |
| Frontend Integration | **40.4%** | 19 / 47 tracked frontend/role/stage rows |
| Automated Validation (Local) | **26.1%** | 60 / 230 canonical rows |
| Browser Acceptance | **0.0%** | 0 / 230 (`NOT VERIFIED`) |
| Production Commissioning | **0.0%** | 0 / 1 (pending operator execution) |
| Professional & Regulatory Acceptance | **0.0%** | 0 / 1 (`OWNER_APPROVED_PROPOSALS = []`) |

Registration recovery readiness is **strictly separated** from overall enterprise platform completion and is never represented as 100% platform commissioning.

---

## 26. Mandatory Release Classification

**`REAL_POSTGRESQL_VALIDATION_PENDING`**

Local unit tests, negative security controls, migration manifest verification, and PGlite SQL execution all pass, while non-root multi-connection PostgreSQL validation (`npm run test:db`), Playwright E2E, and live production infrastructure commissioning remain pending operator execution.

---

## 27. Deliverables Index

1. `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_REPORT.md`
2. `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_DEFECT_REGISTER.json`
3. `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_MIGRATION_PLAN.json`
4. `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_ACCEPTANCE_MATRIX.json`
5. `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_DEPLOYMENT_EVIDENCE.json`
6. `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_SECURITY_REVIEW.md`
7. `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_OPERATOR_HANDOFF.md`
8. `docs/recovery/sql/taxguard_master_recovery_20_registration_package.sql`
9. `docs/recovery/sql/taxguard_master_recovery_20_verification.sql`
10. `taxguard-release-export/taxguard-master-recovery-20.0.bundle` & `HANDOFF_MANIFEST_20_0.json`

---

## 28. Rollback & Recovery Posture

Because `taxguard_master_recovery_20_registration_package.sql` is strictly additive and transactional:
- Pre-application failure rolls back automatically inside PostgreSQL (`BEGIN ... COMMIT`).
- Post-application rollback uses the pre-commissioning verified Supabase snapshot/dump or the individual non-destructive rollback scripts in `docs/proposed-migrations/rollback/` without dropping existing client identity or audit records.
- Application rollback reverts Railway deployment to the prior commit while keeping additive schema objects intact.

---

## 29. Sign-Off & Operator Next Actions

Follow `docs/recovery/TAXGUARD_MASTER_RECOVERY_20_OPERATOR_HANDOFF.md` Steps 1 through 7 in exact sequence: import & push bundle -> run non-root `npm run test:db` & Playwright -> take verified Supabase backup -> apply & verify SQL package -> set `TAXGUARD_DIAGNOSTICS_HASH_KEY` & deploy Railway -> deploy GitHub Pages -> run controlled live registration acceptance with a fresh email address.
