# TAXGUARD MASTER RECOVERY 11.0 — SECURITY AUDIT & HARDENING REPORT

**Audit Scope:** Database Privileges, RLS, RPC Search-Path Pinning, Authentication/Session Boundaries, Account Reconciliation RBAC, Readiness Information Disclosure, Secret Hygiene, and Public Branding Integrity.

---

## 1. Security Controls Verified

### 1.1 Database Least-Privilege & Client-Role Lockdown (Isolated PG 15.20)
- **Zero `DELETE` Grants to `service_role`:** Audited both `docs/recovery/sql/taxguard_master_recovery_11_production_defect_repair.sql` and `docs/proposed-migrations/20261204120000_taxguard_service_role_identity_grants.sql`. All 6 tested `DELETE` probes under `SET ROLE service_role` failed closed with `SQLSTATE 42501`.
- **RPC-Only Table Protection:** `taxguard_client_onboarding` and `taxguard_onb_consent_versions` remain revoked from `service_role` (direct `SELECT` fails with `42501`), accessible exclusively through `SECURITY DEFINER` RPCs.
- **`anon` & `authenticated` Complete Lockdown:** All `26/26` probes under `SET ROLE anon` and `SET ROLE authenticated` across all 9 identity/registration/session tables and all 4 canonical RPCs failed closed with `42501`.
- **100% RLS & Search-Path Pinning:** Full 127-file migration chain verified `194/194` public tables have Row Level Security enabled and `0` `SECURITY DEFINER` functions lack a pinned `search_path` (`pg_catalog, public, pg_temp`).

### 1.2 Authentication, Session & Reconciliation Access Control
- **Server-Authoritative Identity:** Browser-supplied `role`, `tenantId`, `clientId`, `engagementId`, and `caseId` are never trusted; identity is resolved exclusively from verified Supabase JWT claims and durable database records.
- **Staff AAL2 MFA Enforcement:** `taxguard_create_session` and `requireOperationalAdministrator` enforce verified `aal2` MFA, active status, non-reenrollment flag, and fresh sign-in after status changes.
- **Administrator Account Reconciliation Hardening (`src/server/accountReconciliation.ts`):**
  - Strictly gated by `authenticateToken` + `requireOperationalAdministrator` (AAL2 admin only; client/staff receive `403`).
  - Cross-tenant requests are rejected (`403 TENANT_SCOPE_DENIED`).
  - Execution requires explicit `confirmExecution: true` and a validated 10–500 character reason.
  - Conflicting records (duplicate ownership, email mismatch, `client_id` mismatch, duplicate email across UIDs) are strictly classified `CONFLICT_MANUAL_REVIEW_REQUIRED` and skipped without mutation.
  - Preview and execution responses omit raw email addresses, credentials, TINs, and tokens.
  - All preview and execution operations record sanitized audit entries in `taxguard_audit_log`.

### 1.3 Readiness Endpoint Non-Disclosure & Fail-Closed Guarantee (Phase 18)
- `ProviderReadinessRegistry.checkDatabaseSchemaReadiness()` verifies all 6 core practice tables, all 9 identity/registration/session tables, and all 4 canonical RPCs.
- Missing tables, missing RPCs, or `42501` permission denials force `DATABASE_SCHEMA_INCOMPLETE` and HTTP `503 not_ready` on `/api/ready` and `/api/health/ready`.
- Public readiness responses never expose SQL statements, table names, credentials, or stack traces.

### 1.4 AI Workforce & External Provider Fail-Closed Posture
- `A39` remains reserved and non-executable (`AI_AGENT_RESERVED`).
- Uncommissioned external providers (malware scanner, e-signature, IRS MeF filing, QuickBooks, Xero, payment webhooks) remain truthfully blocked and fail closed.

### 1.5 Secret Scanning, White-Label & Branding Hygiene
- `scripts/staging/scan-secrets.mjs`: Checked against tracked workspace and release exports (zero committed secrets or `.env` files).
- `npm run security:white-label`: `93` frontend files scanned, `0` findings.
- `node scripts/verify-branding.mjs`: `48/48` checks PASS (canonical legal name `Destria Tax Services, LLC`, official phone `+1 803 200 1257`, official email `info@destriataxservices.com`, emblem integrity verified).
- `node scripts/production-dependency-smoke.mjs`: `0` npm audit vulnerabilities in production dependency tree.

---

## 2. Residual Operational Risks Requiring Live Verification

1. **Remote Supabase `yialkjanoxqrlcsbykzc` Drift:** Until the repair SQL is executed on live Supabase, the 9 confirmed remote P0 defects remain active in production.
2. **External Secret & Key Management:** Live `SUPABASE_SERVICE_ROLE_KEY`, `RESEND_API_KEY`, and Supabase SMTP credentials must be rotated/verified directly in Railway and Supabase dashboards outside Git.
3. **Production Malware Scanner & Filing Providers:** Remain intentionally uncommissioned and quarantined/fail-closed until external vendor transports are approved and installed.
