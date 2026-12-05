# TAXGUARD MASTER RECOVERY 20.0 — SECURITY ACCEPTANCE REVIEW

- **Release:** TaxGuard Master Recovery 20.0
- **Branch:** `recovery/taxguard-master-20-production-registration`
- **Organization:** Destria Tax Services, LLC (`+1 803 200 1257`)
- **Classification:** `REAL_POSTGRESQL_VALIDATION_PENDING`

## 1. Protected Production Project Authority Guard

Both live production project `yialkjanoxqrlcsbykzc` and legacy protected project `cvrlhixxczerytiocxid` remain unconditionally blocked from development, staging, or automated test execution by `src/supabase/protectedDestination.ts` (using exact URL/hostname parsing via `classifyDestination`, `isDevelopmentSafeDestination`, `supabaseProjectRefOf`, and `mentionsProtectedProject`). Verified by `src/tests/protectedProjectAuthority.test.ts` (22/22 passed) and `src/tests/stagingEnvironmentValidator.test.ts` (44/44 passed).

## 2. Database Privilege & Row-Level Security Audit

Audited against `docs/recovery/sql/taxguard_master_recovery_20_registration_package.sql` and verified in PGlite via `public.taxguard_schema_readiness(...)`:

- **Row-Level Security:** Enabled on all 14 registration, identity, membership, client, sequence, session, onboarding, invitation, diagnostics, and audit tables.
- **Zero Client Data API Exposure:** `PUBLIC`, `anon`, and `authenticated` hold zero privileges on all identity, membership, client, sequence, session, invitation, onboarding, diagnostics, and audit tables, and zero `EXECUTE` on all 5 SECURITY DEFINER RPCs (`taxguard_provision_client_identity`, `taxguard_register_client_with_onboarding`, `taxguard_create_session`, `taxguard_revoke_session`, `taxguard_schema_readiness`).
- **Least-Privilege `service_role`:** Granted `SELECT, INSERT, UPDATE` only where required (`SELECT, INSERT` on `taxguard_members`, `INSERT` only on append-only `taxguard_audit_log`). Explicitly executes `REVOKE DELETE, TRUNCATE ... FROM service_role`. Preserves the live-applied `GRANT SELECT ON TABLE public.taxguard_tenants TO service_role`.
- **Immutable Audit & Attempt Transitions:** `taxguard_registration_attempts_guard_transition` (`BEFORE UPDATE`, `SECURITY DEFINER`, `SET search_path = pg_catalog, public, pg_temp`) blocks invalid state transitions, timestamp regression, correlation/tenant mutation, and any post-terminal (`COMPLETED` / `FAILED_TERMINAL`) modification even against `service_role`.

## 3. Anti-Enumeration & Error Sanitization

- `src/supabase/auth.ts`: `classifySupabaseAuthError()` maps `user_already_exists`, `email_exists`, and `user_repeated_signup` to a single neutral anti-enumeration response without revealing whether an email address is registered.
- `src/server/registrationLifecycle.ts`: All 14 `RegistrationFailureCategory` values separate internal root causes (SQLSTATE `42501`, `42883`, `42P01`, `23505`, provider codes) from public HTTP messages. Zero raw SQL, table names, column names, JWTs, service-role keys, or plaintext emails appear in public responses or diagnostic tables.
- Diagnostic identifiers (`email_hash`, `uid_hash`, `idempotency_key_hash`) use domain-separated keyed HMAC-SHA256 (`TAXGUARD_DIAGNOSTICS_HASH_KEY`).

## 4. Health & Diagnostics Information Boundary

- Public `GET /live` returns strictly `{ "status": "alive" }`.
- Public `GET /ready` returns strictly `200 { "status": "ready" }` or `503 { "status": "not_ready" }` (fails closed if any required table, RLS flag, `service_role` grant, or registration/session RPC fails `taxguard_schema_readiness`).
- `GET /diagnostics` and `/api/admin/registration-diagnostics` enforce authenticated active administrator + AAL2 MFA session verification (`requireOperationalAdministrator`) and expose state codes only (`readinessBreakdown` contains zero secrets, URLs, tenant IDs, or PII).

## 5. Preserved Governance & Release Invariants

- `OWNER_APPROVED_PROPOSALS = []` and `API_NOT_RELEASED` remain unchanged.
- AI Workforce A39 remains reserved; AI-16 remains blocked; no unapproved AI material actions are enabled.
- `supabase/migrations/*` historical core migrations remain byte-for-byte immutable.
- Zero `Paste_*` or prompt artifacts exist in `public/assets/aistudio/` (verified by `scripts/frontend/aistudio-asset-guard.mjs`).

## 6. Remaining Security Verification Pending Operator Execution

1. Execute `npm run test:db` as a non-root user against real PostgreSQL to validate concurrent multi-connection advisory-lock behavior (`pg_advisory_xact_lock`).
2. Provision a unique 32-byte random hex secret for `TAXGUARD_DIAGNOSTICS_HASH_KEY` in Railway production environment `61e1e46e-5d54-4e40-942b-e08c39d50615`.
3. Verify live `taxguard_master_recovery_20_verification.sql` output on `yialkjanoxqrlcsbykzc` confirms `anon_any = false`, `authenticated_any = false`, `sr_delete = false`, and `rls_enabled = true` on every table.
