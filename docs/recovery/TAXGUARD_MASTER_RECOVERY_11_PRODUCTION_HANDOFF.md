# TAXGUARD MASTER RECOVERY 11.0 — PRODUCTION COMMISSIONING HANDOFF

**Target Production Environment:** Destria Tax Services LLC
**Supabase Production Project Ref:** `yialkjanoxqrlcsbykzc`
**Production API:** `https://api.destriataxservices.com/` (Railway)
**Production Website:** `https://destriataxservices.com/` (GitHub Pages)
**Recovery Branch:** `recovery/taxguard-master-11-full-commissioning`
**Recommended PR Title:** `TaxGuard Master Recovery 11.0 — Complete Enterprise Development, Authentication Recovery and Production Commissioning`

---

## 1. Pre-Commissioning Checklist & Backups

1. Take a point-in-time backup / snapshot of Supabase database `yialkjanoxqrlcsbykzc` before executing any SQL.
2. Confirm no duplicate `(tenant_id, owner_uid)` rows exist in `public.taxguard_clients` (the repair script also verifies this and aborts transactionally if duplicates exist).
3. Record current row counts of `taxguard_identities`, `taxguard_members`, `taxguard_clients`, `taxguard_users`, `taxguard_sessions`, and `taxguard_client_id_sequence`.

---

## 2. Exact SQL Execution Order

### Option A — Targeted P0 Production Defect Repair (Fastest Unblock for All 9 Confirmed Defects)

1. Run **`docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql`** (SHA-256: `f61fcf3ab7b091bbfc0a8bfb73a897d31f2ec1988476944447770c6652735c85`) as the Supabase database owner (`postgres`) in a single transaction.
   - Creates missing tables: `taxguard_registration_provisions`, `taxguard_identity_verifications`, `taxguard_onboarding_dossiers` (plus prerequisites `taxguard_staff_invitations`, `taxguard_client_onboarding`, `taxguard_onb_consent_versions`, and `taxguard_onb_client_owner`).
   - Adds missing non-destructive columns: `taxguard_sessions.aal`, `taxguard_members.{invited_by,approved_by,approved_at,status_reason,status_changed_by,status_changed_at,mfa_reenrollment_required}`, and `uq_taxguard_clients_tenant_owner`.
   - Installs all 4 missing canonical RPCs: `taxguard_provision_client_identity`, `taxguard_register_client_with_onboarding`, `taxguard_create_session`, `taxguard_revoke_session`.
   - Monotonically initializes/synchronizes `taxguard_client_id_sequence` (`id='primary'`) to `GREATEST(current_sequence, max_existing_numeric_client_id)` without ever decrementing or reissuing IDs.
   - Grants audited least-privilege `service_role` permissions (zero `DELETE` grants) and enforces `REVOKE ALL FROM PUBLIC, anon, authenticated`.
2. Reload PostgREST schema cache (`NOTIFY pgrst, 'reload schema';`).
3. Run read-only verification script **`docs/recovery/sql/taxguard_master_recovery_11_production_verification.sql`** (SHA-256: `acc42fe5a57782867b7fc65c5a9ebcb6bc3860b24628cd1b8ecae7fa21adba4b`) and confirm:
   - All 9 tables show `rls_enabled = true`, `sr_delete_must_be_false = false`, `anon_select_must_be_false = false`, `auth_select_must_be_false = false`.
   - All 4 canonical RPCs show `is_security_definer = true`, pinned `search_path = pg_catalog, public, pg_temp`, `sr_exec = true`, `anon_exec_must_be_false = false`, `auth_exec_must_be_false = false`.
   - `counter_is_safe = true` and `duplicate_client_owner_groups_must_be_zero = 0`.

### Option B — Full 127-File Canonical Migration Synchronization

For complete parity across all 18 stages, practice operations, vault, ledger, and AI governance tables, execute the ordered 127-file chain defined in `docs/development/migration-execution-manifest.json` (SHA-256: `cb41029a34039bb9e559796bc841182077fd2f27f29288cdd22f479e57f165f2`), ending with `docs/proposed-migrations/20261204120000_taxguard_service_role_identity_grants.sql` and `docs/sql/taxguard-audit-append-only.proposal.sql`. The targeted repair script is verified 100% idempotent both before and after Option B.

---

## 3. Non-Destructive Rollback Procedure

If rollback is required after Option A:
1. Run **`docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.rollback.sql`** (SHA-256: `d5ff69a120cf40f4463c34ed5a27899884e5e656423128c3d70a8a5c642bacc1`).
2. Rollback removes only the 4 newly installed RPCs and the newly granted `service_role` table grants/policies while preserving 100% of tables, rows, client IDs, and `PUBLIC`/`anon`/`authenticated` revocations.
3. Because `/api/ready` now verifies all 9 tables and 4 RPCs, Railway will immediately report `503 not_ready` during rollback rather than accepting broken registrations.

---

## 4. Required Production Environment Variables (Names Only — Zero Secrets)

### Railway Backend (`api.destriataxservices.com`)
- `NODE_ENV` (`production`)
- `PORT` (`3000` or Railway-injected port)
- `TAXGUARD_TENANT_ID` (authoritative production tenant ID)
- `TAXGUARD_DEPLOYMENT_ENVIRONMENT` (`production`)
- `SUPABASE_URL` (`https://yialkjanoxqrlcsbykzc.supabase.co`)
- `SUPABASE_SERVICE_ROLE_KEY` (server-only secret; never expose to browser)
- `SUPABASE_ANON_KEY`
- `CORS_ALLOWED_ORIGINS` (`https://destriataxservices.com,https://www.destriataxservices.com`)
- `RESEND_API_KEY` (if server-side notification transport is enabled)
- `TAXGUARD_STAGE_ONE_STORE` (`durable` once Stage 01 durable schema is commissioned)

### GitHub Pages Frontend (`destriataxservices.com`)
- `VITE_API_BASE_URL` (`https://api.destriataxservices.com`)
- `VITE_SUPABASE_URL` (`https://yialkjanoxqrlcsbykzc.supabase.co`)
- `VITE_SUPABASE_ANON_KEY` (public anon key only)

---

## 5. GitHub, Railway, GitHub Pages & Resend Deployment Steps

1. **GitHub Synchronization:**
   - Import the clean bundle (`taxguard-release-export/taxguard-master-recovery-11.0.bundle`) or push branch `recovery/taxguard-master-11-full-commissioning` to `OphireumTechnology/taxguard`.
   - Open PR titled `TaxGuard Master Recovery 11.0 — Complete Enterprise Development, Authentication Recovery and Production Commissioning`.
   - Confirm CI workflow `taxguard-development-ci.yml` passes (including `git diff --check`, `integration-guard.mjs`, `scan-secrets.mjs`, branding, white-label, build, and tests), then merge into `main`.
2. **Railway Deployment (`api.destriataxservices.com`):**
   - Deploy merged `main` commit.
   - Verify `GET https://api.destriataxservices.com/api/health` returns `200`.
   - Verify `GET https://api.destriataxservices.com/api/ready` returns `503 not_ready` BEFORE SQL repair and `200 {"status":"ready"}` AFTER SQL repair.
3. **GitHub Pages Deployment (`destriataxservices.com`):**
   - Trigger Pages workflow from merged `main`.
   - Verify homepage, Services, Pricing (`$395`, `$795/mo`, `$2,495/mo`, 35 standalone items), Contact (`+1 803 200 1257`, `info@destriataxservices.com`), and Client/Staff Portal login routes load cleanly with zero console errors.
4. **Supabase Auth + Resend Email Configuration:**
   - Verify Supabase Auth Site URL = `https://destriataxservices.com` and Redirect URLs include `https://destriataxservices.com/**`.
   - Verify Resend domain DNS records (SPF, DKIM, DMARC) for `destriataxservices.com` are verified and Supabase Custom SMTP points to Resend.

---

## 6. Post-Commissioning Account Reconciliation & Live Acceptance

1. Sign in as an AAL2 operational administrator and run a read-only preview:
   `POST https://api.destriataxservices.com/api/auth/admin/reconcile-accounts/preview`
2. Review sanitized counts (`consistentCount`, `repairableCount`, `conflictCount`). Any `CONFLICT_MANUAL_REVIEW_REQUIRED` accounts must be audited manually before any remediation.
3. If non-conflicting repairable accounts exist, execute idempotent reconciliation:
   `POST https://api.destriataxservices.com/api/auth/admin/reconcile-accounts/execute` with `{"confirmExecution": true, "reason": "Master Recovery 11.0 post-repair account reconciliation"}`.
4. Complete live acceptance checks documented in `docs/recovery/TAXGUARD_MASTER_RECOVERY_11_AUTHENTICATION_ACCEPTANCE.md`:
   - New test client signup -> Resend verification email received -> email verified -> `/api/auth/supabase-session` returns permanent sequential `clientId` -> dashboard loads -> reload persists -> logout revokes durable session -> re-login resumes identical `clientId` without duplicates.
   - Staff/admin sign-in enforces AAL2 MFA; client accounts cannot access staff or admin routes (`403`).
