# TAXGUARD MASTER RECOVERY 20.0 — OPERATOR COMMISSIONING HANDOFF RUNBOOK

Execute the following steps **in exact order**. Do not skip the production database backup or the non-root PostgreSQL verification gate.

## Step 1 — Import & Push Authoritative Recovery Branch from Release Bundle

```bash
git fetch origin
git bundle verify taxguard-release-export/taxguard-master-recovery-20.0.bundle
git fetch taxguard-release-export/taxguard-master-recovery-20.0.bundle \
  recovery/taxguard-master-20-production-registration:recovery/taxguard-master-20-production-registration
git checkout recovery/taxguard-master-20-production-registration
git log -n 2 --stat
git push -u origin recovery/taxguard-master-20-production-registration
```

Open a PR targeting `main` (or merge after CI checks pass).

## Step 2 — Run Mandatory Non-Root Real PostgreSQL & Playwright Browser Gates

Because the AI Studio build sandbox executes as UID 0 (`root`) without Chromium binaries, run both gates on a non-root workstation or GitHub Actions runner:

```bash
npm ci
npm run test:db
NODE_ENV=test npm run test:phase10-negative
npm run test:identity
npx vitest run src/tests/masterRecovery20Registration.test.ts
npx playwright install chromium
npm run test:e2e
```

Do not proceed to production SQL execution if `npm run test:db` fails.

## Step 3 — Create & Verify Recoverable Supabase Production Backup

Target project: **`yialkjanoxqrlcsbykzc`** (`https://yialkjanoxqrlcsbykzc.supabase.co`).

1. Open Supabase Dashboard -> Project `yialkjanoxqrlcsbykzc` -> **Database -> Backups**.
2. Trigger a manual snapshot / verify PITR restore point timestamp, AND capture a local logical backup:
   ```bash
   pg_dump "$PROD_SUPABASE_DB_URL" --format=custom --no-owner --no-acl \
     --file="taxguard_prod_yialkjanoxqrlcsbykzc_pre_m20_$(date -u +%Y%m%dT%H%M%SZ).dump"
   ```
3. Confirm the backup file is non-empty and readable via `pg_restore --list`.

## Step 4 — Apply Smallest Additive Production Registration SQL Package

1. Verify checksum of `docs/recovery/sql/taxguard_master_recovery_20_registration_package.sql` matches `TAXGUARD_MASTER_RECOVERY_20_MIGRATION_PLAN.json`:
   ```bash
   sha256sum docs/recovery/sql/taxguard_master_recovery_20_registration_package.sql
   ```
2. Apply inside a single transaction (the file is wrapped in `BEGIN; ... COMMIT;`, strictly additive, and idempotent):
   ```bash
   psql "$PROD_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
     -f docs/recovery/sql/taxguard_master_recovery_20_registration_package.sql
   ```
3. Run the read-only post-commissioning verification script and archive its output:
   ```bash
   psql "$PROD_SUPABASE_DB_URL" -v ON_ERROR_STOP=1 \
     -f docs/recovery/sql/taxguard_master_recovery_20_verification.sql
   ```
4. Confirm ALL of the following in the verification output:
   - All 5 RPCs (`taxguard_provision_client_identity`, `taxguard_register_client_with_onboarding`, `taxguard_create_session`, `taxguard_revoke_session`, `taxguard_schema_readiness`) return `service_role_execute = t`, `anon_execute = f`, `authenticated_execute = f`.
   - All 14 registration/identity/session/diagnostics tables return `rls_enabled = t`, `sr_delete = f`, `anon_any = f`, `authenticated_any = f`.
   - `primary_client_id_sequence >= 0` and `active_tenants >= 1`.
   - `trg_tg_reg_attempts_guard_transition` is enabled and `idx_tg_reg_attempts_tenant_idempotency_uniq` exists.

## Step 5 — Provision Missing Railway Secret & Synchronize API Deployment

Target Railway identifiers:
- **Project:** `890e8916-6d5d-4894-9289-c73aaeeb404c`
- **Service:** `7669a0e4-4cdc-4a17-acbc-129d04ca1602`
- **Production Environment:** `61e1e46e-5d54-4e40-942b-e08c39d50615`

1. Generate a fresh 32-byte random hex secret:
   ```bash
   openssl rand -hex 32
   ```
2. Set `TAXGUARD_DIAGNOSTICS_HASH_KEY` in Railway production environment `61e1e46e-5d54-4e40-942b-e08c39d50615` (never commit this value to git).
3. Verify `SUPABASE_URL` points to `https://yialkjanoxqrlcsbykzc.supabase.co`, `SUPABASE_SERVICE_ROLE_KEY` is present, and `TAXGUARD_TENANT_ID` matches the active tenant row in `public.taxguard_tenants`.
4. Point Railway service `7669a0e4-4cdc-4a17-acbc-129d04ca1602` to the authoritative commit on `main` / `recovery/taxguard-master-20-production-registration` (replacing stale revision `c9353372e9f46c2a1b8f4865f800d6f9b3aa20e9`) and deploy.
5. Verify live endpoints:
   ```bash
   curl -fsS https://api.destriataxservices.com/live
   curl -fsS https://api.destriataxservices.com/ready
   curl -fsS https://api.destriataxservices.com/version
   ```
   Confirm `/ready` returns HTTP `200 {"status":"ready"}` and `/version` reports the new commit SHA.

## Step 6 — Synchronize Frontend (GitHub Pages) & Verify Supabase Auth / SMTP

1. Dispatch `.github/workflows/deploy-pages.yml` from the merged `main` commit (or verify automatic dispatch completed cleanly).
2. In Supabase Dashboard -> Authentication -> Providers / SMTP / URL Configuration:
   - Confirm Site URL is `https://destriataxservices.com` and Redirect URLs include `https://destriataxservices.com/**`.
   - Confirm custom SMTP (or Resend SMTP) is configured and delivering to non-team external mailboxes.

## Step 7 — Controlled Live Production Registration Acceptance Test

1. Open `https://destriataxservices.com/portal/register` with a **brand-new unique email address** (never reuse an existing email that triggers `user_repeated_signup`).
2. Submit registration once and verify:
   - No double-submission occurs; confirmation email arrives at the external mailbox.
   - Click verification link -> sign in at `/portal/login`.
   - Confirm durable rows are created in `taxguard_identities`, `taxguard_members`, `taxguard_clients` (with a permanent client ID such as `001`), `taxguard_client_onboarding` (`DRAFT`), and `taxguard_sessions`.
   - Reload browser and confirm session persists; sign out and confirm `taxguard_revoke_session` marks session revoked.
3. Verify admin-only `GET https://api.destriataxservices.com/diagnostics` (with an AAL2 admin session) reports `readinessBreakdown.registration_readiness === "READY"` and `readinessBreakdown.session_readiness === "READY"`.
4. Verify corporate branding, Premium Pricing Experience 1.0, and official telephone `+1 803 200 1257` remain intact on `https://destriataxservices.com/`.
